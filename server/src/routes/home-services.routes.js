// Division B — Home Services: a business's own setup, public discovery, and the
// customer's cart. Bookings are made in service-bookings.routes.js.
const router = require('express').Router();
const { z } = require('zod');
const HomeServiceBusiness = require('../models/HomeServiceBusiness');
const HomeService = require('../models/HomeService');
const ServiceCart = require('../models/ServiceCart');
const ServiceCategory = require('../models/ServiceCategory');
const User = require('../models/User');
const provider = require('../services/serviceProvider');
const divisions = require('../services/servicesPlatform/divisions');
const home = require('../services/servicesPlatform/home');
const booking = require('../services/servicesPlatform/booking');
const reviews = require('../services/servicesPlatform/reviews');
const { uniqueSlug } = require('../services/servicesPlatform/slugs');
const { ensureDefaults } = require('../services/servicesPlatform/categories');
const { managesUserId } = require('../services/staffScope');
const { requireAuth, optionalAuth, requireRole } = require('../middleware/auth');
const { publicProfile, servicesLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, escapeRegex } = require('../utils/helpers');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');
const MAX_SERVICES = 50;
const slugOk = (s) => /^[a-z0-9-]{1,180}$/.test(String(s));

async function labelMap() {
  await ensureDefaults();
  const rows = await ServiceCategory.find({ division: 'home' }).select('key label').lean();
  return new Map(rows.map((c) => [c.key, c.label]));
}

async function assertKeys(keys = []) {
  if (!keys.length) return;
  await ensureDefaults();
  const known = new Set(await ServiceCategory.find({ division: 'home', active: true, key: { $in: keys } }).distinct('key'));
  const bad = keys.filter((k) => !known.has(k));
  if (bad.length) throw new HttpError(422, `Unknown category: ${bad.join(', ')}`);
}

/** One business per account, created on first use. Race-safe through the unique indexes. */
async function getOrCreateBusiness(user) {
  const existing = await HomeServiceBusiness.findOne({ user: user._id });
  if (existing) return existing;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const slug = await uniqueSlug(HomeServiceBusiness, `${user.companyName || user.name}${attempt ? ` ${Math.random().toString(36).slice(2, 6)}` : ''}`, 'business');
      return await HomeServiceBusiness.create({ user: user._id, slug, businessName: user.companyName || user.name });
    } catch (e) {
      if (e.code !== 11000) throw e;
      const mine = await HomeServiceBusiness.findOne({ user: user._id });
      if (mine) return mine;
    }
  }
  throw new Error('Could not create the business');
}

/** May the public book with this business? Division live, account in good standing, page published. */
async function bookable(business) {
  return business && business.status === 'published' && await divisions.isListed(business.user, 'home');
}

/* ------------------------------------------------------------ own business */

const mine = [requireAuth, requireRole('service')];

async function own(req) {
  const account = await provider.getOrCreateProfile(req.user._id);
  divisions.assertDivision(account, 'home');
  return { account, business: await getOrCreateBusiness(req.user) };
}

router.get('/me/business', mine, asyncHandler(async (req, res) => {
  const { account, business } = await own(req);
  const active = await HomeService.countDocuments({ business: business._id, status: 'active' });
  res.json({ data: { ...home.ownerBusinessShape(business), division_status: divisions.statusOf(account).home, publish_blockers: home.publishBlockers(business, active) } });
}));

router.put('/me/business', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = home.businessSchema.parse(req.body);
  const { business } = await own(req);
  if (d.category_keys) await assertKeys(d.category_keys);
  business.set(home.businessToModel(d));
  await business.save();
  res.json({ data: home.ownerBusinessShape(business) });
}));

router.put('/me/availability', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = home.availabilitySchema.parse(req.body);
  const { business } = await own(req);
  business.set(home.availabilityToModel(d));
  await business.save();
  res.json({ data: home.ownerBusinessShape(business) });
}));

router.post('/me/publish', mine, asyncHandler(async (req, res) => {
  const { account, business } = await own(req);
  if (!divisions.isActive(account, 'home')) throw new HttpError(403, 'Your home services account must be approved before your business can go live');
  if (!await divisions.isListed(req.user._id, 'home')) throw new HttpError(403, 'Your account cannot publish right now');
  const missing = home.publishBlockers(business, await HomeService.countDocuments({ business: business._id, status: 'active' }));
  if (missing.length) throw new HttpError(422, missing.join('. '));
  if (business.status !== 'published') { business.status = 'published'; business.publishedAt = business.publishedAt || new Date(); await business.save(); }
  res.json({ data: home.ownerBusinessShape(business) });
}));

router.post('/me/unpublish', mine, asyncHandler(async (req, res) => {
  const { business } = await own(req);
  if (business.status === 'published') { business.status = 'hidden'; await business.save(); }
  res.json({ data: home.ownerBusinessShape(business) });
}));

/* ---------------------------------------------------------------- services */

router.get('/me/services', mine, asyncHandler(async (req, res) => {
  const { business } = await own(req);
  const rows = await HomeService.find({ business: business._id }).sort({ createdAt: -1 }).lean();
  res.json({ data: rows.map((s) => home.serviceShape(s, { owner: true })) });
}));

router.post('/me/services', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = home.serviceCreateSchema.parse(req.body);
  const { business } = await own(req);
  if (await HomeService.countDocuments({ business: business._id }) >= MAX_SERVICES) throw new HttpError(422, `A business can list up to ${MAX_SERVICES} services`);
  await assertKeys([d.category_key]);
  const slug = await uniqueSlug(HomeService, `${d.title} ${business.slug}`, 'service');
  const created = await HomeService.create({ ...home.serviceToModel(d), business: business._id, user: req.user._id, slug });
  res.status(201).json({ data: home.serviceShape(created.toObject(), { owner: true }) });
}));

async function ownService(req) {
  const { business } = await own(req);
  const service = isId(req.params.id) ? await HomeService.findOne({ _id: req.params.id, business: business._id }) : null;
  if (!service) throw new HttpError(404, 'Service not found');
  return service;
}

router.put('/me/services/:id', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = home.serviceUpdateSchema.parse(req.body);
  const service = await ownService(req);
  if (d.category_key) await assertKeys([d.category_key]);
  service.set(home.serviceToModel(d));
  await service.save();
  res.json({ data: home.serviceShape(service.toObject(), { owner: true }) });
}));

router.delete('/me/services/:id', mine, asyncHandler(async (req, res) => {
  const service = await ownService(req);
  await service.deleteOne(); // bookings keep their own copy of the price and title
  res.json({ message: 'Service removed' });
}));

/* -------------------------------------------------------------------- cart */

/** The cart with today's prices, and anything in it that can no longer be booked. */
async function cartView(customerId) {
  const cart = await ServiceCart.findOne({ customer: customerId }).lean();
  if (!cart || !cart.items.length) return { business: null, items: [], totals: { subtotal: 0, fee: 0, total: 0 }, issues: [] };
  const [business, services] = await Promise.all([
    HomeServiceBusiness.findById(cart.business).lean(),
    HomeService.find({ _id: { $in: cart.items.map((i) => i.service) } }).lean(),
  ]);
  const byId = new Map(services.map((s) => [String(s._id), s]));
  const issues = [];
  if (!await bookable(business)) issues.push('This business is not taking bookings right now');
  const items = [];
  for (const i of cart.items) {
    const s = byId.get(String(i.service));
    if (!s || s.status !== 'active') { issues.push('A service in your cart is no longer available'); items.push({ service_id: String(i.service), unavailable: true }); continue; }
    try {
      const line = home.lineFor(s, i.qty);
      items.push({ service_id: String(s._id), title: s.title, pricing_model: line.pricingModel, unit_label: line.unitLabel, qty: line.qty, unit_price: line.unitPrice, line_total: line.lineTotal, image: s.images?.[0] || null });
    } catch (e) { issues.push(e.message); items.push({ service_id: String(s._id), title: s.title, qty: i.qty, invalid: true }); }
  }
  const subtotal = home.round2(items.filter((i) => i.line_total).reduce((n, i) => n + i.line_total, 0));
  return {
    business: business ? { id: String(business._id), slug: business.slug, name: business.businessName, logo: business.logo || null } : null,
    items, totals: { subtotal, fee: 0, total: subtotal }, issues,
  };
}

router.get('/cart', requireAuth, asyncHandler(async (req, res) => { res.json({ data: await cartView(req.user._id) }); }));

router.put('/cart/items', requireAuth, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = z.object({ service_id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid service'), qty: z.coerce.number().int().min(0).max(100).default(1), replace_cart: z.boolean().optional() }).parse(req.body);
  const service = await HomeService.findById(d.service_id).lean();
  const business = service && service.status === 'active' ? await HomeServiceBusiness.findById(service.business).lean() : null;
  if (!business || !await bookable(business)) throw new HttpError(404, 'Service not found');
  if (String(business.user) === String(req.user._id)) throw new HttpError(422, 'You cannot book your own business');

  let cart = await ServiceCart.findOne({ customer: req.user._id });
  if (cart && String(cart.business) !== String(business._id) && cart.items.length) {
    if (!d.replace_cart) throw new HttpError(409, 'Your cart has services from another business. Replace it to continue.');
    cart.items = [];
  }
  if (d.qty > 0) home.lineFor(service, d.qty); // refuses a quantity the service does not allow
  if (!cart) cart = new ServiceCart({ customer: req.user._id, business: business._id, items: [] });
  cart.business = business._id;
  const at = cart.items.findIndex((i) => String(i.service) === String(service._id));
  if (d.qty === 0) { if (at >= 0) cart.items.splice(at, 1); } else if (at >= 0) cart.items[at].qty = d.qty; else cart.items.push({ service: service._id, qty: d.qty });
  cart.updatedAt = new Date();
  try { await cart.save(); } catch (e) { if (e.code !== 11000) throw e; throw new HttpError(409, 'Your cart changed. Please try again.'); }
  res.json({ data: await cartView(req.user._id) });
}));

router.delete('/cart/items/:serviceId', requireAuth, asyncHandler(async (req, res) => {
  await ServiceCart.updateOne({ customer: req.user._id }, { $pull: { items: { service: isId(req.params.serviceId) ? req.params.serviceId : null } }, $set: { updatedAt: new Date() } });
  res.json({ data: await cartView(req.user._id) });
}));

router.delete('/cart', requireAuth, asyncHandler(async (req, res) => {
  await ServiceCart.deleteOne({ customer: req.user._id });
  res.json({ message: 'Cart cleared' });
}));

/* --------------------------------------------------------- public discovery */

/** Published businesses whose owners are in good standing, narrowed by place. */
async function listedBusinessFilter(q) {
  const and = [{ status: 'published', user: { $in: await divisions.listedOwnerIds('home') } }];
  const city = text(q.city);
  const pin = /^\d{6}$/.test(String(q.pincode || '')) ? String(q.pincode) : '';
  if (city || pin) {
    const match = {};
    if (city) match.city = { $regex: `^${escapeRegex(city)}$`, $options: 'i' };
    if (pin) match.$or = [{ pincodes: pin }, { pincodes: { $size: 0 } }];
    and.push({ serviceAreas: { $elemMatch: match } });
  }
  if (text(q.category)) and.push({ categoryKeys: text(q.category) });
  return { $and: and };
}

router.get('/businesses', publicProfile, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = await listedBusinessFilter(req.query);
  const q = text(req.query.q);
  if (q) {
    const match = { $regex: escapeRegex(q), $options: 'i' };
    const byService = await HomeService.find({ status: 'active', $or: [{ title: match }, { description: match }] }).distinct('business');
    filter.$and.push({ $or: [{ businessName: match }, { tagline: match }, { _id: { $in: byService } }] });
  }
  const sort = { rating: { 'rating.avg': -1, 'rating.count': -1, _id: -1 }, popular: { completedCount: -1, _id: -1 } }[req.query.sort] || { publishedAt: -1, _id: -1 };
  const [rows, total, labels] = await Promise.all([HomeServiceBusiness.find(filter).sort(sort).skip(offset).limit(limit).lean(), HomeServiceBusiness.countDocuments(filter), labelMap()]);
  const stats = await HomeService.aggregate([
    { $match: { business: { $in: rows.map((r) => r._id) }, status: 'active' } },
    { $group: { _id: '$business', from: { $min: '$pricing.amount' }, n: { $sum: 1 } } },
  ]);
  const byBusiness = new Map(stats.map((s) => [String(s._id), s]));
  res.json({
    data: rows.map((b) => card(b, labels, byBusiness.get(String(b._id)))), page, limit, total, pages: Math.ceil(total / limit),
  });
}));

const card = (b, labels, stat) => home.card(b, { labels, from: stat?.from ?? null, serviceCount: stat?.n || 0 });

router.get('/businesses/:slug', publicProfile, optionalAuth, asyncHandler(async (req, res) => {
  const business = slugOk(req.params.slug) ? await HomeServiceBusiness.findOne({ slug: req.params.slug }).lean() : null;
  if (!business) throw new HttpError(404, 'Business not found');
  const listed = await bookable(business);
  let preview = false;
  if (!listed) {
    const viewer = req.user;
    const allowed = ['1', 'true'].includes(req.query.preview) && viewer && (String(viewer._id) === String(business.user) || await managesUserId(viewer, business.user));
    if (!allowed) throw new HttpError(404, 'Business not found');
    preview = true;
    res.set('Cache-Control', 'private, no-store');
  }
  const [labels, services, user, firstPage] = await Promise.all([
    labelMap(),
    HomeService.find({ business: business._id, status: 'active' }).sort({ createdAt: 1 }).lean(),
    User.findById(business.user).select('phone').lean(),
    reviews.pageOf({ business: business._id }, { limit: 5 }),
  ]);
  const data = home.publicBusiness(business, { labels, services, user, reviews: { average: business.rating?.count ? business.rating.avg : null, count: business.rating?.count || 0, items: firstPage.items } });
  res.json({ data: preview ? { ...data, verified: false, preview: true, status: business.status } : data });
}));

router.get('/businesses/:slug/slots', publicProfile, asyncHandler(async (req, res) => {
  const business = slugOk(req.params.slug) ? await HomeServiceBusiness.findOne({ slug: req.params.slug }).lean() : null;
  if (!business || !await bookable(business)) throw new HttpError(404, 'Business not found');
  const date = text(req.query.date);
  if (!home.validDate(date)) throw new HttpError(422, 'Choose a valid date');
  res.json({ data: { date, accepting_bookings: business.availability?.acceptingBookings !== false, slots: await booking.availability(business, date) } });
}));

router.get('/services', publicProfile, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const businesses = await HomeServiceBusiness.find(await listedBusinessFilter({ city: req.query.city, pincode: req.query.pincode })).select('_id').lean();
  const and = [{ status: 'active', business: { $in: businesses.map((b) => b._id) } }];
  if (text(req.query.category)) and.push({ categoryKey: text(req.query.category) });
  if (['fixed', 'hourly', 'per_unit'].includes(req.query.model)) and.push({ 'pricing.model': req.query.model });
  const min = Number(req.query.price_min);
  const max = Number(req.query.price_max);
  if (Number.isFinite(min) && req.query.price_min !== '') and.push({ 'pricing.amount': { $gte: min } });
  if (Number.isFinite(max) && req.query.price_max !== '') and.push({ 'pricing.amount': { $lte: max } });
  const q = text(req.query.q);
  if (q) { const match = { $regex: escapeRegex(q), $options: 'i' }; and.push({ $or: [{ title: match }, { description: match }] }); }
  const filter = { $and: and };
  const sort = { price_asc: { 'pricing.amount': 1, _id: 1 }, price_desc: { 'pricing.amount': -1, _id: 1 } }[req.query.sort] || { createdAt: -1, _id: -1 };
  const [rows, total] = await Promise.all([
    HomeService.find(filter).populate('business', 'businessName slug logo rating serviceAreas').sort(sort).skip(offset).limit(limit).lean(),
    HomeService.countDocuments(filter),
  ]);
  res.json({
    data: rows.map((s) => ({
      ...home.serviceShape(s),
      business: { slug: s.business.slug, name: s.business.businessName, logo: s.business.logo || null, rating: home.ratingOf(s.business), cities: (s.business.serviceAreas || []).map((a) => a.city).slice(0, 3) },
    })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

router.get('/services/:slug', publicProfile, asyncHandler(async (req, res) => {
  const service = slugOk(req.params.slug) ? await HomeService.findOne({ slug: req.params.slug, status: 'active' }).lean() : null;
  const business = service ? await HomeServiceBusiness.findById(service.business).lean() : null;
  if (!business || !await bookable(business)) throw new HttpError(404, 'Service not found');
  res.json({
    data: {
      ...home.serviceShape(service),
      business: { slug: business.slug, name: business.businessName, logo: business.logo || null, rating: home.ratingOf(business), accepting_bookings: business.availability?.acceptingBookings !== false, service_areas: (business.serviceAreas || []).map((a) => a.city) },
    },
  });
}));

module.exports = router;
module.exports.bookable = bookable;
