// /api/public/bank-auctions: what visitors see. Everything here is limited to
// listings that are APPROVED and PUBLISHED, and every answer is built from the
// allow-lists in services/bankAuction/view.js. Pending, rejected, correction,
// unpublished and suspended listings answer 404, as if they did not exist.
const router = require('express').Router();
const { primaryClientOrigin } = require('../config/origins');
const { BankAuctionProperty, AuctionDocument, POSSESSION, CATEGORIES } = require('../models/BankAuction');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { sendDocument } = require('../utils/fileCrypto');
const view = require('../services/bankAuction/view');
const { ensureFresh } = require('../services/bankAuction/lifecycle');

const PUBLIC = { verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED' };
const ACTIVE = ['UPCOMING', 'LIVE'];
const SORTS = {
  newest: { publishedAt: -1, _id: -1 },
  'auction-date': { 'auction.startAt': 1, _id: 1 },
  'price-low': { 'financial.reservePrice': 1, _id: 1 },
  'price-high': { 'financial.reservePrice': -1, _id: 1 },
};
const clip = (v, n = 80) => String(v ?? '').trim().slice(0, n);
const list = (v) => clip(v, 400).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 20);
const num = (v) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
const when = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? new Date(`${v}T00:00:00.000Z`) : null);

/** The database filter for a query string. Every value is checked; none is passed through as a Mongo operator. */
function filterFrom(q) {
  const f = { ...PUBLIC };
  const status = clip(q.status, 20).toUpperCase();
  if (!status || status === 'ACTIVE') f.auctionStatus = { $in: ACTIVE };
  else if (['UPCOMING', 'LIVE', 'COMPLETED', 'EXPIRED', 'CANCELLED'].includes(status)) f.auctionStatus = status;
  else if (status !== 'ALL') throw new HttpError(400, 'Unknown auction status');
  if (clip(q.bank)) f['bank.name'] = { $in: list(q.bank).map((b) => new RegExp(`^${escapeRegex(b)}$`, 'i')) };
  for (const [param, path] of [['state', 'property.state'], ['district', 'property.district'], ['city', 'property.city']]) {
    if (clip(q[param])) f[path] = new RegExp(`^${escapeRegex(clip(q[param]))}$`, 'i');
  }
  const category = clip(q.category, 20).toUpperCase();
  if (category) { if (!CATEGORIES.includes(category)) throw new HttpError(400, 'Unknown property category'); f['property.category'] = category; }
  if (clip(q.type)) f['property.type'] = new RegExp(`^${escapeRegex(clip(q.type, 60))}$`, 'i');
  const possession = clip(q.possession, 20).toUpperCase();
  if (possession) { if (!POSSESSION.includes(possession)) throw new HttpError(400, 'Unknown possession status'); f['legal.possessionStatus'] = possession; }
  const min = num(q.minPrice); const max = num(q.maxPrice);
  if (min !== null || max !== null) f['financial.reservePrice'] = { ...(min !== null ? { $gte: min } : {}), ...(max !== null ? { $lte: max } : {}) };
  const from = when(q.from); const to = when(q.to);
  if (from || to) f['auction.startDate'] = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  const text = clip(q.q, 80);
  if (text) {
    const re = new RegExp(escapeRegex(text), 'i');
    f.$or = [{ 'property.title': re }, { 'auction.referenceNumber': re }, { 'bank.name': re }, { 'property.city': re }, { 'property.locality': re }, { 'property.district': re }];
  }
  return f;
}

router.get('/', asyncHandler(async (req, res) => {
  await ensureFresh();
  const { page, limit, offset } = paginate(req.query);
  const filter = filterFrom(req.query);
  const sort = SORTS[clip(req.query.sort, 20)] || SORTS['auction-date'];
  const [rows, total] = await Promise.all([
    BankAuctionProperty.find(filter).sort(sort).skip(offset).limit(limit).lean(),
    BankAuctionProperty.countDocuments(filter),
  ]);
  res.json({ data: rows.map(view.publicCard), page, limit, total, pages: Math.ceil(total / limit) });
}));

router.get('/statistics', asyncHandler(async (_req, res) => {
  await ensureFresh();
  const [total, upcoming, live, banks, locations] = await Promise.all([
    BankAuctionProperty.countDocuments(PUBLIC),
    BankAuctionProperty.countDocuments({ ...PUBLIC, auctionStatus: 'UPCOMING' }),
    BankAuctionProperty.countDocuments({ ...PUBLIC, auctionStatus: 'LIVE' }),
    BankAuctionProperty.distinct('bank.name', PUBLIC),
    BankAuctionProperty.distinct('property.city', PUBLIC),
  ]);
  res.json({ data: { total, upcoming, live, banks: banks.filter(Boolean).length, locations: locations.filter(Boolean).length } });
}));

/** The values the filter panel offers, taken from what is actually published. */
router.get('/filters', asyncHandler(async (req, res) => {
  await ensureFresh();
  const base = { ...PUBLIC, auctionStatus: { $in: ['UPCOMING', 'LIVE', 'COMPLETED'] } };
  const counted = async (path, extra = {}) => (await BankAuctionProperty.aggregate([
    { $match: { ...base, ...extra, [path]: { $nin: [null, ''] } } }, { $group: { _id: `$${path}`, count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 200 },
  ])).map((r) => ({ value: r._id, count: r.count }));
  const state = clip(req.query.state); const district = clip(req.query.district);
  const [banks, states, districts, cities, categories, types, price] = await Promise.all([
    counted('bank.name'), counted('property.state'),
    state ? counted('property.district', { 'property.state': new RegExp(`^${escapeRegex(state)}$`, 'i') }) : counted('property.district'),
    counted('property.city', { ...(state ? { 'property.state': new RegExp(`^${escapeRegex(state)}$`, 'i') } : {}), ...(district ? { 'property.district': new RegExp(`^${escapeRegex(district)}$`, 'i') } : {}) }),
    counted('property.category'), counted('property.type'),
    BankAuctionProperty.aggregate([{ $match: base }, { $group: { _id: null, min: { $min: '$financial.reservePrice' }, max: { $max: '$financial.reservePrice' } } }]),
  ]);
  res.json({ data: { banks, states, districts, cities, categories, types, possession: POSSESSION.map((v) => ({ value: v })), price: { min: price[0]?.min ?? null, max: price[0]?.max ?? null } } });
}));

/** Addresses for search engines. */
router.get('/sitemap.xml', asyncHandler(async (req, res) => {
  const origin = primaryClientOrigin();
  const rows = await BankAuctionProperty.find({ ...PUBLIC, auctionStatus: { $in: ['UPCOMING', 'LIVE', 'COMPLETED'] } }).select('slug updatedAt').sort({ updatedAt: -1 }).limit(5000).lean();
  const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
  const urls = [`${origin}/bank-auction-properties`, ...rows.map((r) => `${origin}/bank-auction-properties/${r.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u, i) => `  <url><loc>${esc(u)}</loc>${i && rows[i - 1] ? `<lastmod>${rows[i - 1].updatedAt.toISOString()}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
}));

router.get('/:slug', asyncHandler(async (req, res) => {
  await ensureFresh();
  const l = await BankAuctionProperty.findOne({ ...PUBLIC, slug: clip(req.params.slug, 220) }).lean();
  if (!l) throw new HttpError(404, 'This auction property is not available');
  BankAuctionProperty.updateOne({ _id: l._id }, { $inc: { views: 1 } }, { timestamps: false }).catch(() => {});
  const docs = await AuctionDocument.find({ listing: l._id, current: true, publicApproved: true }).lean();
  res.json({ data: view.publicDetail(l, docs), serverTime: new Date().toISOString() });
}));

/** An official notice an administrator chose to show. Nothing else in the document store is reachable from here. */
router.get('/:slug/documents/:docId', asyncHandler(async (req, res) => {
  const l = await BankAuctionProperty.findOne({ ...PUBLIC, slug: clip(req.params.slug, 220) }).select('_id').lean();
  const ok = l && /^[0-9a-fA-F]{24}$/.test(req.params.docId);
  const doc = ok ? await AuctionDocument.findOne({ _id: req.params.docId, listing: l._id, current: true, publicApproved: true, kind: { $in: ['AUCTION_NOTICE', 'SALE_NOTICE'] } }).lean() : null;
  if (!doc) throw new HttpError(404, 'Document not found');
  await sendDocument(res, doc);
}));

module.exports = router;
