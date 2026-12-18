// /api/bank-auction-imports: bulk import of bank auction listings from an
// Excel or CSV file, for the accounts that may submit bank auctions. Every
// batch belongs to the account that uploaded it; anyone else is told it does
// not exist. Imported listings go through the same verification as any other:
// nothing in here approves or publishes.
const crypto = require('crypto');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const router = require('express').Router();
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const { BankAuctionImport, BankAuctionImportRow } = require('../models/BankAuctionImport');
const AuditLog = require('../models/AuditLog');
const { requireAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate } = require('../utils/helpers');
const subscription = require('../services/subscription');
const fields = require('../services/bankAuctionImport/fields');
const { createFromFile, replaceSources, applyMapping, correctRow, settle } = require('../services/bankAuctionImport/batch');
const { importUpload } = require('../services/importArchive/upload');
const { openArchive } = require('../services/importArchive/zip');
const originals = require('../services/importArchive/originals');
const { sendOriginal } = require('../services/importArchive/download');
const { run, claim, releaseStuck } = require('../services/bankAuctionImport/run');
const { buildTemplate, buildReport, NAMES } = require('../services/bankAuctionImport/template');
const { batchView, rowView, FILTERS, mappingView } = require('../services/bankAuctionImport/shape');
const { MAX_FILE_BYTES, MAX_ROWS } = require('../services/bankAuctionImport/file');
const { BankAuctionProperty } = require('../models/BankAuction');
const UploadLog = require('../models/UploadLog');
const store = require('../utils/fileStore');
const { detectType } = require('../utils/fileSignature');
const { remainingQuota } = require('./upload.routes');

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_WAITING = 10; // unconfirmed uploads kept per account

const perAccount = (max, message) => rateLimit({
  windowMs: 10 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => String(req.user._id), message: { message },
});
const uploadLimit = perAccount(Number(process.env.BANK_AUCTION_IMPORTS_PER_10_MIN) || 20, 'Too many uploads. Please try again in a few minutes.');
const actionLimit = perAccount(300, 'Too many requests. Please wait a moment.');

const submitter = [requireAuth, requireRole(...subscription.SUBMIT_ROLES), requireApproved];
const picture = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 5 } });
const pictureLimit = perAccount(600, 'Too many pictures at once. Please continue in a few minutes.');
const IMAGE_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const MAX_PHOTOS = 20; // the most a listing can hold

const audit = (user, action, reason) => AuditLog.create({ admin: user._id, targetUser: user._id, action, reason: String(reason).slice(0, 500) }).catch((e) => console.error('[bank-auction import] audit failed:', e.message));

function send(res, name, buffer, type) {
  res.setHeader('Content-Type', type);
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buffer);
}
const typeOf = (format) => (format === 'csv' ? 'text/csv; charset=utf-8' : XLSX_TYPE);
const formatOf = (req) => (req.query.format === 'csv' ? 'csv' : 'xlsx');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const load = asyncHandler(async (req, _res, next) => {
  const batch = isId(req.params.id) ? await BankAuctionImport.findOne({ _id: req.params.id, user: req.user._id, status: { $ne: 'cancelled' } }) : null;
  if (!batch) throw new HttpError(404, 'Import not found');
  req.batch = batch;
  next();
});

/** The batch plus what a plan allows, for the confirmation step. */
async function detail(batch, user) {
  const e = await subscription.entitlementOf(user).catch(() => ({ eligible: false }));
  const remaining = e.eligible ? e.remaining : 0;
  const willUse = batch.totals?.valid || 0;
  return batchView(batch, {
    ...mappingView(batch),
    quota: { eligible: !!e.eligible, reason: e.eligible ? null : e.reason || null, remaining, willUse, enough: !!e.eligible && willUse <= remaining },
  });
}

/* --------------------------------------------------------- templates, guide */

router.get('/template', ...submitter, (req, res) => {
  const format = formatOf(req);
  send(res, NAMES[format], buildTemplate(format), typeOf(format));
});

router.get('/guide', ...submitter, (_req, res) => {
  res.json({ data: { fields: fields.guide(), limits: { maxRows: MAX_ROWS, maxFileMb: MAX_FILE_BYTES / 1024 / 1024, formats: ['xlsx', 'csv'] } } });
});

/* ------------------------------------------------------------------ batches */

const checkSheetSize = (sheet) => {
  if (sheet.size > MAX_FILE_BYTES) throw new HttpError(413, 'The file is larger than 5 MB.');
};

/** The files of the ZIP at `zipPath`, checked and then thrown away: they are unpacked again to import. */
async function zipFiles(zipPath) {
  const archive = await openArchive(zipPath);
  await archive.dispose();
  return archive.files;
}

router.get('/', ...submitter, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const [rows, total] = await Promise.all([
    BankAuctionImport.find({ user: req.user._id, status: { $ne: 'cancelled' } }).select('-mapping -manifest -refs').sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
    BankAuctionImport.countDocuments({ user: req.user._id, status: { $ne: 'cancelled' } }),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ data: rows.map((b) => batchView(b)), page, limit, total, pages: Math.ceil(total / limit) });
}));

/** refuses an account without a plan before its upload is read */
const canSubmit = asyncHandler(async (req, _res, next) => { await subscription.assertCanSubmit(req.user); next(); });

router.post('/', ...submitter, uploadLimit, canSubmit, importUpload, asyncHandler(async (req, res) => {
  if (!req.sheet) throw new HttpError(400, 'Choose an Excel (.xlsx) or CSV file to upload');
  if (!req.archive) throw new HttpError(400, 'Choose the ZIP file with the pictures and documents');
  checkSheetSize(req.sheet);
  const fileName = req.sheet.name;
  const buffer = await fsp.readFile(req.sheet.path);
  const archive = await zipFiles(req.archive.path);
  await originals.purge(BankAuctionImport, req.user._id);
  const kept = { file: await originals.save(req.sheet.path, fileName), zip: await originals.save(req.archive.path, req.archive.name) };
  const batch = await createFromFile({ user: req.user, fileName, buffer, archive, originals: kept })
    .catch(async (e) => { await originals.remove(kept.file, kept.zip); throw e; });
  const stale = await BankAuctionImport.find({ user: req.user._id, status: { $in: ['uploaded', 'validated'] } }).sort({ createdAt: -1 }).skip(MAX_WAITING).select('_id originals').lean();
  if (stale.length) {
    for (const s of stale) await originals.remove(s.originals?.file, s.originals?.zip);
    await BankAuctionImportRow.deleteMany({ batch: { $in: stale.map((s) => s._id) } });
    await BankAuctionImport.deleteMany({ _id: { $in: stale.map((s) => s._id) } });
  }
  await audit(req.user, 'bank_auction_import_uploaded', `${batch.reference}: ${fileName}`);
  const fresh = await BankAuctionImport.findById(batch._id);
  res.status(201).json({ data: await detail(fresh, req.user) });
}));

router.get('/:id', ...submitter, load, asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await detail(req.batch, req.user) });
}));

/** Replaces the sheet, the ZIP or both of an import not yet started, and checks again. */
router.put('/:id/sources', ...submitter, uploadLimit, load, importUpload, asyncHandler(async (req, res) => {
  const b = req.batch;
  if (!['uploaded', 'validated'].includes(b.status) || !b.originals) throw new HttpError(409, 'Files can only be replaced before the import starts');
  if (!req.sheet && !req.archive) throw new HttpError(400, 'Choose the file to replace');
  if (req.sheet) checkSheetSize(req.sheet);
  const sheet = req.sheet && { fileName: req.sheet.name, buffer: await fsp.readFile(req.sheet.path) };
  const archive = req.archive && await zipFiles(req.archive.path);
  const before = b.toObject().originals;
  const added = {
    ...(req.sheet ? { file: await originals.save(req.sheet.path, req.sheet.name) } : {}),
    ...(req.archive ? { zip: await originals.save(req.archive.path, req.archive.name) } : {}),
  };
  await replaceSources(b, { sheet, archive, originals: { ...before, ...added } })
    .catch(async (e) => { await originals.remove(added.file, added.zip); throw e; });
  await originals.remove(added.file && before.file, added.zip && before.zip);
  await audit(req.user, 'bank_auction_import_files_replaced', b.reference);
  res.json({ data: await detail(await BankAuctionImport.findById(b._id), req.user) });
}));

/** The uploaded sheet or ZIP again, for the account that uploaded it. */
router.get('/:id/originals/:kind', ...submitter, load, asyncHandler(async (req, res) => {
  await sendOriginal(req, res, req.batch, 'bank_auction_import_original_downloaded');
}));

router.get('/:id/rows', ...submitter, load, asyncHandler(async (req, res) => {
  const filter = String(req.query.filter || 'all');
  if (!FILTERS[filter]) throw new HttpError(400, 'Unknown filter');
  const { page, limit, offset } = paginate({ ...req.query, limit: Math.min(Number(req.query.limit) || 50, 100) });
  const where = { batch: req.batch._id, ...FILTERS[filter] };
  const [rows, total] = await Promise.all([
    BankAuctionImportRow.find(where).sort({ row: 1 }).skip(offset).limit(limit).lean(),
    BankAuctionImportRow.countDocuments(where),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({ data: rows.map(rowView), page, limit, total, pages: Math.ceil(total / limit) });
}));

router.put('/:id/mapping', ...submitter, actionLimit, load, asyncHandler(async (req, res) => {
  const b = req.batch;
  if (!['uploaded', 'validated'].includes(b.status)) throw new HttpError(409, 'The columns can only be changed before the import starts.');
  const { mapping } = z.object({ mapping: z.record(z.union([z.number(), z.string(), z.null()])) }).parse(req.body || {});
  const result = await applyMapping(b, mapping);
  if (result.missing.length) {
    return res.status(422).json({ message: `Match these required columns first: ${result.missing.map((m) => m.header).join(', ')}`, missing: result.missing });
  }
  return res.json({ data: await detail(await BankAuctionImport.findById(b._id), req.user) });
}));

router.put('/:id/rows/:row', ...submitter, actionLimit, load, asyncHandler(async (req, res) => {
  const b = req.batch;
  if (!['validated', 'partial', 'failed'].includes(b.status)) throw new HttpError(409, 'Rows can only be corrected before the import starts, or after it stopped.');
  const n = Number(req.params.row);
  const target = Number.isInteger(n) ? await BankAuctionImportRow.findOne({ batch: b._id, row: n }).select('status').lean() : null;
  if (!target) throw new HttpError(404, 'Row not found');
  if (['imported', 'importing'].includes(target.status)) throw new HttpError(409, 'That row was already imported.');
  const { values } = z.object({ values: z.record(z.string().max(6000)) }).parse(req.body || {});
  const row = await correctRow(b, n, values);
  const totals = (await BankAuctionImport.findById(b._id).lean()).totals;
  res.json({ data: { row: rowView(row), totals } });
}));

router.get('/:id/report', ...submitter, load, asyncHandler(async (req, res) => {
  const type = String(req.query.type || 'failed');
  const where = { failed: { status: { $in: ['invalid', 'failed'] } }, duplicates: { status: 'duplicate' }, all: {} }[type];
  if (!where) throw new HttpError(400, 'Unknown report');
  const rows = await BankAuctionImportRow.find({ batch: req.batch._id, ...where }).sort({ row: 1 }).lean();
  const format = formatOf(req);
  send(res, `${req.batch.reference}-${type}.${format}`, buildReport(rows.map((r) => ({ ...r, problems: r.problems })), format), typeOf(format));
}));

/* ---------------------------------------------------- pictures, after import */

/** The picture files the sheet named, per imported listing, and which are already attached. */
router.get('/:id/images', ...submitter, load, asyncHandler(async (req, res) => {
  const listings = await BankAuctionProperty.find({ 'importMeta.batch': req.batch._id, 'importMeta.imageFiles.0': { $exists: true } })
    .select('property.title importMeta.row importMeta.imageFiles importMeta.imageFilesDone property.images verificationStatus').sort({ 'importMeta.row': 1 }).lean();
  const items = listings.flatMap((l) => {
    const done = new Set((l.importMeta.imageFilesDone || []).map((n) => n.toLowerCase()));
    return l.importMeta.imageFiles.map((name) => ({ row: l.importMeta.row, listingId: String(l._id), title: l.property?.title || null, fileName: name, attached: done.has(name.toLowerCase()), open: ['PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED'].includes(l.verificationStatus) }));
  });
  res.set('Cache-Control', 'no-store');
  res.json({ data: items, awaiting: items.filter((i) => !i.attached && i.open).length });
}));

/** One picture for one row: the file name must be one the sheet named for that row. */
router.post('/:id/images', ...submitter, pictureLimit, load, picture.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a picture to upload');
  const { row } = z.object({ row: z.coerce.number().int().positive() }).parse(req.body || {});
  const name = String(req.file.originalname || '').trim();
  const listing = await BankAuctionProperty.findOne({ 'importMeta.batch': req.batch._id, 'importMeta.row': row, submittedBy: req.user._id });
  if (!listing) throw new HttpError(404, 'That row has no imported listing');
  const wanted = (listing.importMeta.imageFiles || []).find((n) => n.toLowerCase() === name.toLowerCase());
  if (!wanted) throw new HttpError(404, 'The sheet does not name that file for this listing');
  if (!['PENDING', 'UNDER_REVIEW', 'CORRECTION_REQUIRED'].includes(listing.verificationStatus)) throw new HttpError(409, 'This listing can no longer take pictures here. Edit it from your listings.');
  const type = detectType(req.file.buffer);
  if (!IMAGE_EXT[type]) throw new HttpError(400, `"${name}" is not a JPG, PNG or WEBP picture`);
  if ((listing.property?.images || []).length >= MAX_PHOTOS) throw new HttpError(409, 'This listing already has the maximum number of pictures');
  if ((await remainingQuota(req.user._id)) < 1) throw new HttpError(429, 'You have reached the upload limit for now. Add the remaining pictures later from this page.');

  // claimed first, so the same picture cannot be attached twice
  const claim = await BankAuctionProperty.updateOne({ _id: listing._id, 'importMeta.imageFilesDone': { $ne: wanted } }, { $push: { 'importMeta.imageFilesDone': wanted } });
  if (!claim.modifiedCount) throw new HttpError(409, 'This picture is already attached');
  const stored = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${IMAGE_EXT[type]}`;
  try {
    await store.put(store.PUBLIC_IMAGES, stored, req.file.buffer, type);
    await BankAuctionProperty.updateOne({ _id: listing._id }, { $push: { 'property.images': `${req.protocol}://${req.get('host')}/uploads/${stored}` } });
    await UploadLog.create({ user: req.user._id, files: 1, bytes: req.file.size });
  } catch (e) {
    await store.remove(store.PUBLIC_IMAGES, stored).catch(() => {});
    await BankAuctionProperty.updateOne({ _id: listing._id }, { $pull: { 'importMeta.imageFilesDone': wanted } });
    throw e;
  }
  res.status(201).json({ data: { row, fileName: wanted, attached: true } });
}));

router.post('/:id/confirm', ...submitter, actionLimit, load, asyncHandler(async (req, res) => {
  z.object({
    confirm: z.literal(true, { message: 'Confirm the import to continue' }),
    declared: z.literal(true, { message: 'Confirm that you are authorised to submit these auction listings' }),
  }).parse(req.body || {});
  const b = req.batch;
  if (b.status === 'completed') throw new HttpError(409, 'This import has already been completed');
  if (['uploaded', 'cancelled'].includes(b.status)) throw new HttpError(409, 'Match the required columns before importing');
  await subscription.assertCanSubmit(req.user);

  // what will be imported now: a first run imports the valid rows, a retry the valid ones plus those that failed
  await releaseStuck(b);
  await settle(b._id);
  const todo = await BankAuctionImportRow.countDocuments({ batch: b._id, status: { $in: ['valid', 'failed'] } });
  if (!todo) throw new HttpError(409, 'There is nothing valid left to import in this file');
  const e = await subscription.entitlementOf(req.user);
  if (todo > e.remaining) {
    throw Object.assign(new HttpError(403, `This import needs ${todo} Bank Auction listing${todo === 1 ? '' : 's'} but your plan has ${e.remaining} left. Remove some rows or add quota, then try again.`), { code: 'QUOTA_EXCEEDED' });
  }

  const claimed = await claim(b, todo); // only one request can start a batch, so a double click imports once
  if (!claimed) throw new HttpError(409, 'This import is already running');
  const retry = b.attempts > 0;
  await audit(req.user, retry ? 'bank_auction_import_retried' : 'bank_auction_import_confirmed', `${b.reference}: ${todo} rows`);
  res.status(202).json({ data: await detail(claimed, req.user) });

  // after the reply: the page follows the progress saved in the batch
  const base = `${req.protocol}://${req.get('host')}`;
  setImmediate(() => run(b._id, req.user, base).catch(async (err) => {
    console.error(`[bank-auction import ${b.reference}] stopped:`, err.message);
    await BankAuctionImport.updateOne({ _id: b._id }, { $set: { status: 'failed', completedAt: new Date() } }).catch(() => {});
  }));
}));

router.delete('/:id', ...submitter, load, asyncHandler(async (req, res) => {
  const done = await BankAuctionImport.updateOne({ _id: req.batch._id, status: { $in: ['uploaded', 'validated'] } }, { $set: { status: 'cancelled' } });
  if (!done.matchedCount) throw new HttpError(409, 'Only an import that has not been started can be discarded');
  await BankAuctionImportRow.deleteMany({ batch: req.batch._id });
  const kept = req.batch.toObject().originals;
  await originals.remove(kept?.file, kept?.zip);
  await BankAuctionImport.updateOne({ _id: req.batch._id }, { $unset: { 'originals.file.fileKey': 1, 'originals.zip.fileKey': 1 } });
  await audit(req.user, 'bank_auction_import_discarded', req.batch.reference);
  res.json({ message: 'Import discarded' });
}));

module.exports = router;
