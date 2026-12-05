const router = require('express').Router();
const ServiceOffering = require('../models/ServiceOffering');
const User = require('../models/User');
const Lead = require('../models/Lead');
const provider = require('../services/serviceProvider');
const listing = require('../services/serviceListing');
const { managesUserId } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { requireAuth, optionalAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, makeSlug, paginate, HttpError, escapeRegex } = require('../utils/helpers');

const OWNER = { path: 'user', select: listing.OWNER_FIELDS };
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const keyFilter = (key) => (isId(key) ? { _id: key } : { slug: key });
const text = (v) => (typeof v === 'string' ? v.slice(0, 100) : '');

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const wanted = {};
  if (text(req.query.category)) wanted.category = text(req.query.category);
  if (text(req.query.city)) wanted.city = text(req.query.city);
  if (req.query.provider) {
    if (!isId(req.query.provider)) return res.json({ data: [], page, limit, total: 0, pages: 0 });
    wanted.user = req.query.provider;
  }
  if (text(req.query.q)) {
    const match = { $regex: escapeRegex(text(req.query.q)), $options: 'i' };
    wanted.$or = [{ title: match }, { category: match }, { description: match }, { tagline: match }, { providerName: match }];
  }
  const filter = await provider.publicListingFilter(wanted);

  const [items, total] = await Promise.all([
    ServiceOffering.find(filter).populate(OWNER).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    ServiceOffering.countDocuments(filter),
  ]);
  res.json({ data: await listing.cards(items), page, limit, total, pages: Math.ceil(total / limit) });
}));

router.get('/meta/categories', asyncHandler(async (_req, res) => {
  const owners = await provider.hiddenOwnerIds();
  const data = await ServiceOffering.aggregate([
    { $match: { status: 'active', user: { $nin: owners } } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
  ]);
  res.json({ data: data.map((d) => ({ category: d._id, count: d.count })) });
}));

/* ------------------------------------------------------------ own listings */

const mine = [requireAuth, requireRole('service', 'admin')];

router.get('/mine/options', mine, asyncHandler(async (req, res) => {
  const canPublish = provider.canPublish(req.user);
  res.json({
    data: {
      categories: (await provider.categoriesFor(req.user)).categories,
      can_publish: canPublish,
      reason: canPublish ? null : 'Your account needs approval before you can publish a service.',
    },
  });
}));

router.get('/mine/list', mine, asyncHandler(async (req, res) => {
  const items = await ServiceOffering.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  const leadCounts = await Lead.aggregate([
    { $match: { service: { $in: items.map((s) => s._id) }, receiver: req.user._id } },
    { $group: { _id: '$service', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(leadCounts.map((c) => [String(c._id), c.count]));
  res.json({ data: items.map((s) => ({ ...listing.ownerShape(s), lead_count: countMap[String(s._id)] || 0 })) });
}));

/** Loads a listing the signed-in person may change. */
async function owned(req) {
  const existing = isId(req.params.id) ? await ServiceOffering.findById(req.params.id).lean() : null;
  if (!existing) throw new HttpError(404, 'Service not found');
  if (String(existing.user) !== String(req.user._id) && req.user.role !== 'admin') throw new HttpError(403, 'Not allowed');
  return existing;
}

router.get('/mine/:id', mine, asyncHandler(async (req, res) => {
  res.json({ data: listing.ownerShape(await owned(req)) });
}));

/* ------------------------------------------------------------------ public */

async function findForViewer(key, viewer, preview) {
  const service = await ServiceOffering.findOne(keyFilter(key)).populate(OWNER).lean();
  if (!service?.user) return null;
  if (service.status === 'active' && provider.canPublish(service.user)) return { service, isPublic: true };
  // anything else is only ever a preview, for its owner or the staff who manage them
  if (!preview || !viewer) return null;
  const own = String(service.user._id) === String(viewer._id);
  return own || await managesUserId(viewer, service.user._id) ? { service, isPublic: false } : null;
}

async function relatedTo(service) {
  const filter = await provider.publicListingFilter({ user: service.user._id, _id: { $ne: service._id } });
  return ServiceOffering.find(filter).populate(OWNER).sort({ createdAt: -1 }).limit(6).lean();
}

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clientOrigin = () => (process.env.CLIENT_URL || 'https://nri-nine.vercel.app').split(',')[0].trim().replace(/\/$/, '');

// Link-preview crawlers do not run the app, so they get the listing's own tags.
// Everyone else is sent straight to the microsite.
router.get('/share/:idOrSlug', asyncHandler(async (req, res) => {
  const found = await findForViewer(req.params.idOrSlug, null, false);
  if (!found) return res.redirect(302, `${clientOrigin()}/services`);
  const s = found.service;
  const target = `${clientOrigin()}/service/${s.slug}`;
  if (!/facebookexternalhit|whatsapp|twitterbot|linkedinbot|telegrambot|slackbot|discordbot|pinterest|embedly|redditbot|applebot|googlebot|bingbot/i.test(req.get('user-agent') || '')) {
    return res.redirect(302, target);
  }
  const name = s.providerName || s.user.companyName || s.user.name;
  const title = `${s.title} · ${name}`;
  const description = String(s.tagline || s.description || `${s.category}${s.city ? ` in ${s.city}` : ''}`).replace(/\s+/g, ' ').slice(0, 200);
  const image = s.coverImage ? new URL(s.coverImage, `${req.protocol}://${req.get('host')}`).href : null;
  const meta = [
    ['property', 'og:type', 'website'], ['property', 'og:title', title], ['property', 'og:description', description],
    ['property', 'og:url', target], ['name', 'description', description],
    ...(image ? [['property', 'og:image', image], ['name', 'twitter:card', 'summary_large_image']] : []),
  ].map(([kind, key, value]) => `<meta ${kind}="${key}" content="${escapeHtml(value)}">`).join('');
  res.set('Content-Type', 'text/html; charset=utf-8');
  return res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${meta}<link rel="canonical" href="${escapeHtml(target)}"></head><body><h1>${escapeHtml(s.title)}</h1><p>${escapeHtml(description)}</p><p><a href="${escapeHtml(target)}">Open ${escapeHtml(name)}</a></p></body></html>`);
}));

router.get('/:idOrSlug', optionalAuth, asyncHandler(async (req, res) => {
  const found = await findForViewer(req.params.idOrSlug, req.user, ['true', '1'].includes(req.query.preview));
  if (!found) throw new HttpError(404, 'Service not found');
  if (!found.isPublic) res.set('Cache-Control', 'private, no-store');
  const data = await listing.microsite(found.service, await relatedTo(found.service));
  res.json({ data: found.isPublic ? data : { ...data, preview: true, status: found.service.status } });
}));

/* ----------------------------------------------------------------- changes */

router.post('/', mine, requireApproved, asyncHandler(async (req, res) => {
  const d = listing.createSchema.parse(req.body);
  await provider.assertCategory(req.user, d.category);
  const slug = await makeSlug('service_offerings', d.title);
  const service = await ServiceOffering.create({ ...listing.toModel(d), status: d.status || 'active', user: req.user._id, slug });
  res.status(201).json({ data: listing.ownerShape(service.toObject()) });
}));

router.put('/:id', mine, asyncHandler(async (req, res) => {
  const existing = await owned(req);
  const d = listing.updateSchema.parse(req.body);
  const owner = String(existing.user) === String(req.user._id) ? req.user : await User.findById(existing.user).select('role status approvalStatus').lean();
  const activating = d.status === 'active' && existing.status !== 'active';
  if (d.status === 'active' && !provider.canPublish(owner)) {
    throw new HttpError(403, 'Your account needs approval before a service can go live');
  }
  const category = d.category ?? existing.category;
  if (owner && (activating || category !== existing.category)) await provider.assertCategory(owner, category);

  const update = listing.toModel(d);
  const set = Object.fromEntries(Object.entries(update).filter(([, v]) => v !== null));
  const unset = Object.fromEntries(Object.entries(update).filter(([, v]) => v === null).map(([k]) => [k, 1]));
  if (Object.keys(update).length) {
    await ServiceOffering.updateOne({ _id: existing._id }, { ...(Object.keys(set).length ? { $set: set } : {}), ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { runValidators: true });
  }
  if (String(existing.user) !== String(req.user._id)) {
    await writeAudit(req, { targetUser: existing.user, action: 'service_edit', previousStatus: existing.status, newStatus: d.status || existing.status });
  }
  res.json({ data: listing.ownerShape(await ServiceOffering.findById(existing._id).lean()) });
}));

router.delete('/:id', mine, asyncHandler(async (req, res) => {
  const existing = await owned(req);
  await ServiceOffering.deleteOne({ _id: existing._id });
  if (String(existing.user) !== String(req.user._id)) await writeAudit(req, { targetUser: existing.user, action: 'service_delete', reason: existing.title });
  res.json({ message: 'Service removed' });
}));

module.exports = router;
