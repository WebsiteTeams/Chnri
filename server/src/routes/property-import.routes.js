// Bulk property import. Everything here belongs to the signed-in account that
// uploaded the workbook; another account is told a batch does not exist.
const crypto = require('crypto');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const router = require('express').Router();
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const Property = require('../models/Property');
const PropertyImage = require('../models/PropertyImage');
const PropertyDocument = require('../models/PropertyDocument');
const PropertyUnit = require('../models/PropertyUnit');
const PropertyImport = require('../models/PropertyImport');
const UploadLog = require('../models/UploadLog');
const { requireAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');
const { sealText, saveDocument } = require('../utils/fileCrypto');
const { assertSignature, detectType } = require('../utils/fileSignature');
const { readWorkbook } = require('../utils/xlsx');
const store = require('../utils/fileStore');
const { importUpload } = require('../services/importArchive/upload');
const { openArchive } = require('../services/importArchive/zip');
const originals = require('../services/importArchive/originals');
const { sendOriginal } = require('../services/importArchive/download');
const { writeAudit } = require('../services/audit');
const { historyPush } = require('../services/propertyLifecycle');
const review = require('../services/propertyVerification');
const { analyse } = require('../services/bulkImport/parse');
const { buildTemplate, buildErrorReport, TEMPLATE_NAME } = require('../services/bulkImport/template');
const { run, STALE_AFTER } = require('../services/bulkImport/run');
const { remainingQuota } = require('./upload.routes');

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_WAITING = 10; // unconfirmed uploads kept per account
const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif' };

const perAccount = (max, message) => rateLimit({
  windowMs: 10 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => String(req.user._id), message: { message },
});
const analyseLimit = perAccount(30, 'Too many uploads. Please try again in a few minutes.');
const fileLimit = perAccount(600, 'Too many files at once. Please continue in a few minutes.');

// the same accounts that may post a listing by hand
const lister = [requireAuth, requireRole('owner', 'agent', 'builder', 'admin'), requireApproved];

const attachment = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 5 } });

const sendWorkbook = (res, name, buffer) => {
  res.setHeader('Content-Type', XLSX_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
};

const shapeFile = (f) => ({
  id: String(f._id), kind: f.kind, key: f.key, property: String(f.property), unit_number: f.unitNumber || null,
  label: f.label, file_name: f.fileName, reference: f.reference || null, status: f.status,
});

const stalled = (b) => b.status === 'processing' && Date.now() - new Date(b.heartbeatAt || b.confirmedAt || 0).getTime() > STALE_AFTER;

function summary(b) {
  const results = b.results || [];
  const of = (status) => results.filter((r) => r.status === status);
  return {
    id: String(b._id), reference: b.reference, file_name: b.fileName, status: b.status, stalled: stalled(b),
    file_size: b.originals?.file?.size ?? null, zip_name: b.originals?.zip?.name || null, zip_size: b.originals?.zip?.size ?? null,
    originals_kept: !!b.originals?.zip?.fileKey,
    zip: b.zip ? Object.fromEntries(['total_files', 'valid_media', 'valid_documents', 'invalid_files', 'duplicate_filenames', 'missing_references', 'unreferenced_files'].map((k) => [k, b.zip[k]])) : null,
    validation: !b.totals?.errors ? 'passed' : b.totals.valid_properties ? 'passed_with_errors' : 'failed',
    created_at: b.createdAt, confirmed_at: b.confirmedAt || null, completed_at: b.completedAt || null,
    totals: b.totals,
    progress: { done: b.processed, of: b.toProcess },
    imported_properties: of('imported').length,
    imported_units: of('imported').reduce((n, r) => n + r.units, 0),
    failed_properties: of('failed').length,
    skipped_properties: of('skipped').length,
    files_awaiting: (b.files || []).filter((f) => f.status === 'awaiting').length,
    can_retry: ['partial', 'failed'].includes(b.status) || stalled(b),
  };
}

const detail = (b) => ({
  ...summary(b),
  preview: b.preview,
  issues: b.issues,
  zip: b.zip || null,
  results: (b.results || []).map((r) => ({
    key: r.key, row: r.row, title: r.title, status: r.status, units: r.units, message: r.message || null,
    property: r.property ? String(r.property) : null,
  })),
  files: (b.files || []).map(shapeFile),
});

const load = asyncHandler(async (req, _res, next) => {
  const batch = await PropertyImport.findOne({ _id: req.params.id, user: req.user._id }).lean();
  if (!batch) throw new HttpError(404, 'Import not found');
  req.batch = batch;
  next();
});

const reload = async (id) => detail(await PropertyImport.findById(id).lean());

router.get('/template', lister, (_req, res) => sendWorkbook(res, TEMPLATE_NAME, buildTemplate()));

const asSheet = (name) => {
  if (!/\.xlsx$/i.test(name)) throw new HttpError(400, 'Only .xlsx workbooks can be imported');
};

/** Checks a workbook against a ZIP, both paths on disk. */
async function check(sheet, zip, userId) {
  const workbook = readWorkbook(await fs.readFile(sheet));
  const archive = await openArchive(zip);
  try {
    return await analyse(workbook, userId, archive.files);
  } finally {
    await archive.dispose();
  }
}

const found = (result) => ({
  totals: result.totals, preview: result.preview, issues: result.issues, zip: result.zip,
  payload: result.payload.length ? sealText(JSON.stringify(result.payload)) : null,
});

/** A workbook that is not the template is answered with its problems, and null. */
const structureOr = (res) => (e) => {
  if (e.issues && e.status === 422) { res.status(422).json({ message: e.message, issues: e.issues }); return null; }
  throw e;
};

router.post('/analyze', lister, analyseLimit, importUpload, asyncHandler(async (req, res) => {
  if (!req.sheet) throw new HttpError(400, 'Choose an Excel file to upload');
  asSheet(req.sheet.name);
  if (!req.archive) throw new HttpError(400, 'Choose the ZIP file with the pictures and documents');

  const result = await check(req.sheet.path, req.archive.path, req.user._id).catch(structureOr(res));
  if (!result) return undefined;

  await originals.purge(PropertyImport, req.user._id);
  const file = await originals.save(req.sheet.path, req.sheet.name);
  const zip = await originals.save(req.archive.path, req.archive.name);
  const batch = await PropertyImport.create({
    user: req.user._id,
    reference: `IMP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    fileName: req.sheet.name,
    fileHash: file.sha256,
    originals: { file, zip },
    ...found(result),
  }).catch(async (e) => { await originals.remove(file, zip); throw e; });
  const old = await PropertyImport.find({ user: req.user._id, status: 'validated' }).sort({ createdAt: -1 }).skip(MAX_WAITING).select('originals').lean();
  if (old.length) {
    for (const o of old) await originals.remove(o.originals?.file, o.originals?.zip);
    await PropertyImport.deleteMany({ _id: { $in: old.map((o) => o._id) } });
  }

  return res.status(201).json({ data: await reload(batch._id) });
}));

/** Replaces the workbook, the ZIP or both of an import not yet started, and checks again. */
router.put('/:id/sources', lister, analyseLimit, load, importUpload, asyncHandler(async (req, res) => {
  const b = req.batch;
  if (b.status !== 'validated' || !b.originals) throw new HttpError(409, 'Files can only be replaced before the import starts');
  if (!req.sheet && !req.archive) throw new HttpError(400, 'Choose the file to replace');
  if (req.sheet) asSheet(req.sheet.name);

  // the one not replaced is read back from what was stored
  const temps = [];
  const kept = async (record) => {
    const temp = path.join(os.tmpdir(), `rni-keep-${crypto.randomBytes(12).toString('hex')}`);
    temps.push(temp);
    await originals.restore(record, temp);
    return temp;
  };
  try {
    const sheetPath = req.sheet?.path || await kept(b.originals.file);
    const zipPath = req.archive?.path || await kept(b.originals.zip);
    const result = await check(sheetPath, zipPath, req.user._id).catch(structureOr(res));
    if (!result) return undefined;

    const file = req.sheet ? await originals.save(req.sheet.path, req.sheet.name) : b.originals.file;
    const zip = req.archive ? await originals.save(req.archive.path, req.archive.name) : b.originals.zip;
    const done = await PropertyImport.updateOne({ _id: b._id, status: 'validated' }, {
      $set: { ...found(result), originals: { file, zip }, fileName: file.name, fileHash: file.sha256 },
    });
    if (!done.matchedCount) {
      await originals.remove(req.sheet && file, req.archive && zip);
      throw new HttpError(409, 'Files can only be replaced before the import starts');
    }
    await originals.remove(req.sheet && b.originals.file, req.archive && b.originals.zip);
    return res.json({ data: await reload(b._id) });
  } finally {
    for (const t of temps) await fs.rm(t, { force: true });
  }
}));

/** The uploaded workbook or ZIP again, for the account that uploaded it. */
router.get('/:id/originals/:kind', lister, load, asyncHandler(async (req, res) => {
  await sendOriginal(req, res, req.batch, 'property_import_original_downloaded');
}));

router.get('/', lister, asyncHandler(async (req, res) => {
  const rows = await PropertyImport.find({ user: req.user._id }).select('-payload -preview -issues').sort({ createdAt: -1 }).limit(50).lean();
  res.set('Cache-Control', 'no-store');
  res.json({ data: rows.map(summary) });
}));

router.get('/:id', lister, load, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: detail(req.batch) });
});

router.get('/:id/errors', lister, load, (req, res) => {
  const failed = req.batch.results.filter((r) => r.status === 'failed')
    .map((r) => ({ sheet: 'Properties', row: r.row, field: 'Import', level: 'error', message: r.message }));
  sendWorkbook(res, `${req.batch.reference}-errors.xlsx`, buildErrorReport([...failed, ...req.batch.issues]));
});

router.post('/:id/confirm', lister, load, asyncHandler(async (req, res) => {
  z.object({
    confirm: z.literal(true, { message: 'Confirm the import to continue' }),
    declared: z.literal(true, { message: 'Confirm that you own these properties or are authorised to list them' }),
  }).parse(req.body);
  const b = req.batch;
  if (!b.payload) {
    throw new HttpError(409, b.status === 'completed' ? 'This import has already been completed' : 'There is nothing valid to import in this file');
  }
  const retry = b.status !== 'validated';
  const valid = b.preview.filter((p) => p.status === 'valid');
  const done = b.results.filter((r) => r.status === 'imported').length;

  // only one request can claim the batch, so a double click imports once
  const claimed = await PropertyImport.findOneAndUpdate(
    {
      _id: b._id,
      $or: [{ status: { $in: ['validated', 'partial', 'failed'] } }, { status: 'processing', heartbeatAt: { $lt: new Date(Date.now() - STALE_AFTER) } }],
    },
    {
      $set: {
        status: 'processing', heartbeatAt: new Date(), confirmedAt: b.confirmedAt || new Date(),
        processed: 0, toProcess: valid.length - done,
        ...(retry ? {} : {
          results: b.preview.filter((p) => p.status !== 'valid').map((p) => ({
            key: p.key, row: p.row, title: p.title, status: 'skipped', property: p.existing?.id,
            message: p.status === 'duplicate' ? 'You already have this listing; left unchanged.' : 'Held back because of errors in the file.',
          })),
        }),
      },
      $inc: { attempts: 1 },
    },
    { new: true }
  );
  if (!claimed) throw new HttpError(409, 'This import is already running or finished');

  await writeAudit(req, {
    targetUser: req.user._id, action: retry ? 'property_import_retried' : 'property_import_confirmed',
    reason: `${b.reference}: ${valid.length - done} properties`,
  });
  res.status(202).json({ data: detail(claimed.toObject()) });

  // after the reply: the page follows the progress saved in the batch
  const base = `${req.protocol}://${req.get('host')}`;
  setImmediate(() => run(b._id, req.user, base).catch(async (e) => {
    console.error(`[import ${b.reference}] stopped:`, e.message);
    await PropertyImport.updateOne({ _id: b._id }, { $set: { status: 'failed', completedAt: new Date() } }).catch(() => {});
  }));
}));

router.delete('/:id', lister, load, asyncHandler(async (req, res) => {
  const done = await PropertyImport.updateOne({ _id: req.batch._id, status: 'validated' }, { $set: { status: 'cancelled' }, $unset: { payload: 1 } });
  if (!done.matchedCount) throw new HttpError(409, 'Only an import that has not been started can be discarded');
  await originals.remove(req.batch.originals?.file, req.batch.originals?.zip);
  await PropertyImport.updateOne({ _id: req.batch._id }, { $unset: { 'originals.file.fileKey': 1, 'originals.zip.fileKey': 1 } });
  res.json({ message: 'Import discarded' });
}));

/* ------------------------------------------------------- files after import */

async function attachImage(req, property, item) {
  const type = detectType(req.file.buffer);
  if (!IMAGE_EXT[type]) throw new HttpError(400, 'That file is not a JPG, PNG, WEBP, AVIF or GIF picture');
  if (req.file.size > 5 * 1024 * 1024) throw new HttpError(413, 'Pictures can be at most 5 MB');
  if ((await remainingQuota(req.user._id)) < 1) throw new HttpError(429, 'You have reached the upload limit for now. The remaining pictures can be added later.');

  let unit = null;
  if (item.unit) {
    unit = await PropertyUnit.findOne({ _id: item.unit, property: property._id }).select('images').lean();
    if (!unit) throw new HttpError(409, 'That unit no longer exists');
    if (unit.images.length >= 20) throw new HttpError(409, 'That unit already has the maximum number of pictures');
  } else if ((await PropertyImage.countDocuments({ property: property._id })) >= 30) {
    throw new HttpError(409, 'This listing already has the maximum number of pictures');
  }

  const name = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${IMAGE_EXT[type]}`;
  await store.put(store.PUBLIC_IMAGES, name, req.file.buffer, type);
  const url = `${req.protocol}://${req.get('host')}/uploads/${name}`;
  try {
    if (unit) {
      await PropertyUnit.updateOne({ _id: unit._id }, { $push: { images: { url, caption: item.caption, category: item.category } } });
    } else {
      const order = await PropertyImage.countDocuments({ property: property._id });
      await PropertyImage.create({ property: property._id, url, category: item.category, caption: item.caption, sortOrder: order });
      if (item.cover || !property.coverImage) await Property.updateOne({ _id: property._id }, { $set: { coverImage: url } });
      await review.photosChanged(req.user, property);
    }
    await UploadLog.create({ user: req.user._id, files: 1, bytes: req.file.size });
  } catch (e) {
    await store.remove(store.PUBLIC_IMAGES, name).catch(() => {});
    throw e;
  }
}

async function attachDocument(req, property, item) {
  const mimeType = assertSignature(req.file.buffer, req.file.mimetype);
  if ((await PropertyDocument.countDocuments({ property: property._id })) >= 40) {
    throw new HttpError(409, 'This listing already holds the maximum number of documents');
  }
  const sealed = await saveDocument(req.file.buffer);
  try {
    await PropertyDocument.create({
      property: property._id, type: item.category, ...sealed, originalName: req.file.originalname.slice(0, 200), mimeType,
      sizeBytes: req.file.size, uploadedBy: req.user._id,
    });
  } catch (e) {
    await store.remove(store.PRIVATE_DOCUMENTS, sealed.fileKey).catch(() => {});
    throw e;
  }
  await Property.updateOne({ _id: property._id }, { $push: historyPush(req.user, 'document_uploaded', { note: review.DOC_LABEL[item.category] }) });
}

router.post('/:id/files/:fileId', lister, fileLimit, load, attachment.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a file to upload');
  const item = req.batch.files.find((f) => String(f._id) === req.params.fileId);
  if (!item) throw new HttpError(404, 'That file is not part of this import');
  const property = await Property.findOne({ _id: item.property, user: req.user._id }).lean();
  if (!property) throw new HttpError(404, 'That property no longer exists');

  const mark = (from, to) => PropertyImport.updateOne(
    { _id: req.batch._id, files: { $elemMatch: { _id: item._id, status: from } } },
    { $set: { 'files.$.status': to, 'files.$.attachedAt': to === 'attached' ? new Date() : null } }
  );
  // claimed first, so the same file cannot be attached twice
  if (!(await mark('awaiting', 'attached')).modifiedCount) throw new HttpError(409, 'This file has already been attached');
  try {
    await (item.kind === 'image' ? attachImage : attachDocument)(req, property, item);
  } catch (e) {
    await mark('attached', 'awaiting');
    throw e;
  }
  res.status(201).json({ data: { id: String(item._id), status: 'attached' } });
}));

module.exports = router;
