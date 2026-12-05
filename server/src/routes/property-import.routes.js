// Bulk property import. Everything here belongs to the signed-in account that
// uploaded the workbook; another account is told a batch does not exist.
const crypto = require('crypto');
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
const { readWorkbook, LIMITS } = require('../utils/xlsx');
const store = require('../utils/fileStore');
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

const workbookUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.fileBytes, files: 1, fields: 5 } });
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

router.post('/analyze', lister, analyseLimit, workbookUpload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose an Excel file to upload');
  const fileName = req.file.originalname.replace(/[^\p{L}\p{N}._ ()-]/gu, '_').slice(-200);
  if (!/\.xlsx$/i.test(fileName)) throw new HttpError(400, 'Only .xlsx workbooks can be imported');

  let result;
  try {
    result = await analyse(readWorkbook(req.file.buffer), req.user._id);
  } catch (e) {
    if (e.issues && e.status === 422) return res.status(422).json({ message: e.message, issues: e.issues });
    throw e;
  }

  const batch = await PropertyImport.create({
    user: req.user._id,
    reference: `IMP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    fileName,
    fileHash: crypto.createHash('sha256').update(req.file.buffer).digest('hex'),
    totals: result.totals, preview: result.preview, issues: result.issues,
    payload: result.payload.length ? sealText(JSON.stringify(result.payload)) : undefined,
  });
  const old = await PropertyImport.find({ user: req.user._id, status: 'validated' }).sort({ createdAt: -1 }).skip(MAX_WAITING).select('_id').lean();
  if (old.length) await PropertyImport.deleteMany({ _id: { $in: old.map((o) => o._id) } });

  return res.status(201).json({ data: await reload(batch._id) });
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
    confirm: z.literal(true, { errorMap: () => ({ message: 'Confirm the import to continue' }) }),
    declared: z.literal(true, { errorMap: () => ({ message: 'Confirm that you own these properties or are authorised to list them' }) }),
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
  setImmediate(() => run(b._id, req.user).catch(async (e) => {
    console.error(`[import ${b.reference}] stopped:`, e.message);
    await PropertyImport.updateOne({ _id: b._id }, { $set: { status: 'failed', completedAt: new Date() } }).catch(() => {});
  }));
}));

router.delete('/:id', lister, load, asyncHandler(async (req, res) => {
  const done = await PropertyImport.updateOne({ _id: req.batch._id, status: 'validated' }, { $set: { status: 'cancelled' }, $unset: { payload: 1 } });
  if (!done.matchedCount) throw new HttpError(409, 'Only an import that has not been started can be discarded');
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
