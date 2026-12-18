// Batches and their rows: creating one from a file, mapping columns, checking
// every row on the server, catching duplicates, and the numbers a person sees.
const crypto = require('crypto');
const { BankAuctionImport, BankAuctionImportRow } = require('../../models/BankAuctionImport');
const { BankAuctionProperty } = require('../../models/BankAuction');
const fields = require('./fields');
const { readFile } = require('./file');

const newReference = () => `BAI-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

/** A listing that already stands for this auction: submitted, and not rejected. */
const standing = (keys) => BankAuctionProperty.find({
  dedupeKey: { $in: keys }, submittedAt: { $exists: true }, verificationStatus: { $ne: 'REJECTED' },
}).select('dedupeKey property.title importMeta.batch importMeta.row').lean();

/**
 * Re-decides valid / invalid / duplicate for every row that has not been
 * imported. A row's own problems win; then a listing already on the site; then
 * an earlier row of the same file (the first one stays valid).
 */
async function settle(batchId) {
  const rows = await BankAuctionImportRow.find({ batch: batchId }).sort({ row: 1 });
  const keys = [...new Set(rows.filter((r) => !r.problems.length && r.dedupeKey).map((r) => r.dedupeKey))];
  const onSite = new Map();
  for (const l of keys.length ? await standing(keys) : []) {
    // a listing this very batch made for this very row (a run that stopped before noting it) is not a rival
    const ownRow = l.importMeta?.batch && String(l.importMeta.batch) === String(batchId) ? l.importMeta.row : null;
    const mine = ownRow !== null && rows.some((r) => r.row === ownRow && r.dedupeKey === l.dedupeKey && r.status !== 'imported');
    if (!mine) onSite.set(l.dedupeKey, l);
  }
  const seen = new Map();
  const ops = [];
  for (const r of rows) {
    if (r.status === 'imported' || r.status === 'importing') { if (r.dedupeKey) seen.set(r.dedupeKey, r.row); continue; }
    let status; let duplicate = null;
    if (r.problems.length) status = 'invalid';
    else if (r.dedupeKey && onSite.has(r.dedupeKey)) {
      status = 'duplicate'; duplicate = { kind: 'existing', listing: onSite.get(r.dedupeKey)._id, title: onSite.get(r.dedupeKey).property?.title };
    } else if (r.dedupeKey && seen.has(r.dedupeKey)) { status = 'duplicate'; duplicate = { kind: 'file', row: seen.get(r.dedupeKey) }; }
    else { status = 'valid'; if (r.dedupeKey) seen.set(r.dedupeKey, r.row); }
    if (r.status === 'failed' && status === 'valid') status = 'failed'; // an import failure stays visible until the retry
    if (status !== r.status || JSON.stringify(duplicate) !== JSON.stringify(r.duplicate || null)) {
      ops.push({ updateOne: { filter: { _id: r._id }, update: duplicate ? { $set: { status, duplicate } } : { $set: { status }, $unset: { duplicate: 1 } } } });
    }
  }
  if (ops.length) await BankAuctionImportRow.bulkWrite(ops, { ordered: false });
  return totalsOf(batchId);
}

/** Row counts by status. */
async function totalsOf(batchId) {
  const grouped = await BankAuctionImportRow.aggregate([{ $match: { batch: batchId } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const n = Object.fromEntries(grouped.map((g) => [g._id, g.n]));
  const totals = {
    rows: grouped.reduce((s, g) => s + g.n, 0), valid: (n.valid || 0) + (n.importing || 0), invalid: n.invalid || 0, duplicate: n.duplicate || 0,
    imported: n.imported || 0, failed: n.failed || 0,
  };
  await BankAuctionImport.updateOne({ _id: batchId }, { $set: { totals } });
  return totals;
}

/** Checks the values of one row and writes the verdict (errors, dedupe key); `settle` then decides the status. */
function verdict(values) {
  const v = fields.evaluate(values);
  return { problems: v.errors, dedupeKey: v.dedupeKey };
}

/** Stores a parsed file as a new batch with its rows, mapped by column name. */
async function createFromFile({ user, fileName, buffer }) {
  const file = readFile(buffer, fileName);
  const mapping = fields.autoMap(file.headers);
  const batch = await BankAuctionImport.create({
    user: user._id, reference: newReference(), fileName, fileType: file.type,
    fileHash: crypto.createHash('sha256').update(buffer).digest('hex'),
    headers: file.headers, mapping, status: 'uploaded',
  });
  await BankAuctionImportRow.insertMany(file.rows.map((r) => {
    const values = fields.valuesFromCells(r.cells, mapping);
    return { batch: batch._id, user: user._id, row: r.number, original: r.cells, values, status: 'invalid', ...verdict(values) };
  }), { ordered: true });
  await settle(batch._id);
  // headings that already match every required column go straight to the preview
  if (!fields.missingRequired(mapping).length) await BankAuctionImport.updateOne({ _id: batch._id }, { $set: { status: 'validated' } });
  return batch;
}

/** Applies a column mapping to every row that has not been imported. Corrections typed earlier are replaced. */
async function applyMapping(batch, rawMapping) {
  const mapping = fields.cleanMapping(rawMapping, batch.headers.length);
  const missing = fields.missingRequired(mapping);
  const rows = await BankAuctionImportRow.find({ batch: batch._id, status: { $nin: ['imported', 'importing'] } }).select('original');
  if (rows.length) {
    await BankAuctionImportRow.bulkWrite(rows.map((r) => {
      const values = fields.valuesFromCells(r.original, mapping);
      return { updateOne: { filter: { _id: r._id }, update: { $set: { values, ...verdict(values), message: undefined } } } };
    }), { ordered: false });
  }
  await BankAuctionImport.updateOne({ _id: batch._id }, { $set: { mapping, status: missing.length ? 'uploaded' : 'validated' } });
  const totals = await settle(batch._id);
  return { mapping, missing, totals };
}

/** Saves a person's correction to one row and re-checks the file for duplicates. */
async function correctRow(batch, rowNumber, patch) {
  const row = await BankAuctionImportRow.findOne({ batch: batch._id, row: rowNumber });
  if (!row) return null;
  const values = { ...(row.values || {}) };
  for (const [k, v] of Object.entries(patch)) if (fields.FIELD[k]) values[k] = fields.clean(v).slice(0, 6000);
  Object.assign(row, { values, ...verdict(values) });
  row.message = undefined;
  if (row.status === 'failed') row.status = 'invalid';
  row.markModified('values');
  await row.save();
  await settle(batch._id);
  return BankAuctionImportRow.findById(row._id).lean();
}

module.exports = { createFromFile, applyMapping, correctRow, settle, totalsOf, newReference };
