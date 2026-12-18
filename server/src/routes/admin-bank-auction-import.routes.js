// /api/admin/bank-auctions/imports: administrators see every bulk import, its
// rows and the original data submitted. Read only: decisions on the imported
// listings are made on the listings themselves, through the usual review.
const router = require('express').Router();
const { BankAuctionImport, BankAuctionImportRow } = require('../models/BankAuctionImport');
const { BankAuctionProperty } = require('../models/BankAuction');
const { requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { batchView, rowView, FILTERS } = require('../services/bankAuctionImport/shape');
const { buildReport } = require('../services/bankAuctionImport/template');
const { sendOriginal } = require('../services/importArchive/download');

router.use(requireRole('admin'));
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const who = (u) => (u && typeof u === 'object' && u.name ? { id: String(u._id), name: u.name, email: u.email, role: u.role } : { id: u ? String(u) : null });

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { status: { $ne: 'cancelled' } };
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) filter.$or = [{ fileName: new RegExp(escapeRegex(q), 'i') }, { reference: new RegExp(escapeRegex(q), 'i') }];
  const [rows, total] = await Promise.all([
    BankAuctionImport.find(filter).populate('user', 'name email role').select('-mapping -manifest -refs').sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
    BankAuctionImport.countDocuments(filter),
  ]);
  res.json({ data: rows.map((b) => batchView(b, { uploadedBy: who(b.user) })), page, limit, total, pages: Math.ceil(total / limit) });
}));

async function loadBatch(id) {
  const b = isId(id) ? await BankAuctionImport.findById(id).populate('user', 'name email role').lean() : null;
  if (!b) throw new HttpError(404, 'Import not found');
  return b;
}

router.get('/:id', asyncHandler(async (req, res) => {
  const b = await loadBatch(req.params.id);
  const [byStatus] = await Promise.all([
    BankAuctionProperty.aggregate([{ $match: { 'importMeta.batch': b._id } }, { $group: { _id: '$verificationStatus', n: { $sum: 1 } } }]),
  ]);
  res.json({ data: batchView(b, { uploadedBy: who(b.user), headers: b.headers, verification: Object.fromEntries(byStatus.map((s) => [s._id, s.n])) }) });
}));

router.get('/:id/originals/:kind', asyncHandler(async (req, res) => {
  await sendOriginal(req, res, await loadBatch(req.params.id), 'bank_auction_import_original_downloaded_by_admin');
}));

router.get('/:id/rows', asyncHandler(async (req, res) => {
  const b = await loadBatch(req.params.id);
  const filter = String(req.query.filter || 'all');
  if (!FILTERS[filter]) throw new HttpError(400, 'Unknown filter');
  const { page, limit, offset } = paginate({ ...req.query, limit: Math.min(Number(req.query.limit) || 50, 100) });
  const where = { batch: b._id, ...FILTERS[filter] };
  const [rows, total] = await Promise.all([
    BankAuctionImportRow.find(where).sort({ row: 1 }).skip(offset).limit(limit).lean(),
    BankAuctionImportRow.countDocuments(where),
  ]);
  const listings = await BankAuctionProperty.find({ _id: { $in: rows.map((r) => r.listing).filter(Boolean) } }).select('verificationStatus publicationStatus').lean();
  const state = new Map(listings.map((l) => [String(l._id), { verificationStatus: l.verificationStatus, publicationStatus: l.publicationStatus }]));
  res.json({
    data: rows.map((r) => ({ ...rowView(r), original: Object.fromEntries((b.headers || []).map((h, i) => [h || `Column ${i + 1}`, r.original?.[i] ?? ''])), listing: r.listing ? { id: String(r.listing), ...state.get(String(r.listing)) } : null })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

router.get('/:id/report', asyncHandler(async (req, res) => {
  const b = await loadBatch(req.params.id);
  const rows = await BankAuctionImportRow.find({ batch: b._id }).sort({ row: 1 }).lean();
  const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
  res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${b.reference}-report.${format}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buildReport(rows, format));
}));

module.exports = router;
