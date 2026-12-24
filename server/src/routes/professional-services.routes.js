// Division A — Professional Services: portfolio-style public profiles and the
// provider's own editing of them. Enquiries are a separate route
// (service-enquiries.routes.js); nothing here books or charges anything.
const router = require('express').Router();
const ProfessionalProfile = require('../models/ProfessionalProfile');
const ProfessionalProject = require('../models/ProfessionalProject');
const ServiceCategory = require('../models/ServiceCategory');
const ServiceOffering = require('../models/ServiceOffering');
const ServiceReview = require('../models/ServiceReview');
const Lead = require('../models/Lead');
const { z } = require('zod');
const reviewsSvc = require('../services/servicesPlatform/reviews');
const ServiceProviderProfile = require('../models/ServiceProviderProfile');
const User = require('../models/User');
const provider = require('../services/serviceProvider');
const listing = require('../services/serviceListing');
const divisions = require('../services/servicesPlatform/divisions');
const pro = require('../services/servicesPlatform/professional');
const { ensureDefaults } = require('../services/servicesPlatform/categories');
const { managesUserId } = require('../services/staffScope');
const { requireAuth, optionalAuth, requireRole } = require('../middleware/auth');
const { publicProfile, servicesLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, escapeRegex } = require('../utils/helpers');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');
const MAX_PROJECTS = 50;

async function labelMap() {
  await ensureDefaults();
  const rows = await ServiceCategory.find({ division: 'professional' }).select('key label').lean();
  return new Map(rows.map((c) => [c.key, c.label]));
}

/* ------------------------------------------------------------------ public */

router.get('/', publicProfile, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const and = [{ status: 'published', user: { $in: await divisions.listedOwnerIds('professional') } }];
  const q = text(req.query.q);
  if (q) {
    const match = { $regex: escapeRegex(q), $options: 'i' };
    and.push({ $or: [{ displayName: match }, { headline: match }, { designation: match }, { expertise: match }, { 'services.title': match }] });
  }
  if (text(req.query.category)) and.push({ categoryKeys: text(req.query.category) });
  if (text(req.query.city)) and.push({ 'serviceLocations.city': { $regex: `^${escapeRegex(text(req.query.city))}$`, $options: 'i' } });
  if (['call', 'video', 'visit', 'chat'].includes(req.query.mode)) and.push({ 'consultation.modes': req.query.mode });
  const filter = { $and: and };
  const sort = { experience: { experienceYears: -1, _id: -1 }, name: { displayName: 1, _id: 1 } }[req.query.sort] || { publishedAt: -1, _id: -1 };

  const [rows, total, labels] = await Promise.all([
    ProfessionalProfile.find(filter).sort(sort).skip(offset).limit(limit).lean(),
    ProfessionalProfile.countDocuments(filter),
    labelMap(),
  ]);
  const counts = await ProfessionalProject.aggregate([
    { $match: { profile: { $in: rows.map((r) => r._id) }, status: 'published' } },
    { $group: { _id: '$profile', n: { $sum: 1 } } },
  ]);
  const byProfile = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ data: rows.map((p) => pro.card(p, { labels, projectCount: byProfile.get(String(p._id)) || 0 })), page, limit, total, pages: Math.ceil(total / limit) });
}));

/* -------------------------------------------------------------- own account */

const mine = [requireAuth, requireRole('service')];

/** The signed-in provider's portfolio, once they are registered for this division. */
async function ownPortfolio(req) {
  const profile = await provider.getOrCreateProfile(req.user._id);
  divisions.assertDivision(profile, 'professional');
  return { account: profile, portfolio: await pro.getOrCreate(req.user) };
}

async function assertCategoryKeys(keys = []) {
  if (!keys.length) return;
  await ensureDefaults();
  const known = new Set(await ServiceCategory.find({ division: 'professional', active: true, key: { $in: keys } }).distinct('key'));
  const bad = keys.filter((k) => !known.has(k));
  if (bad.length) throw new HttpError(422, `Unknown category: ${bad.join(', ')}`);
}

router.get('/me/profile', mine, asyncHandler(async (req, res) => {
  const { account, portfolio } = await ownPortfolio(req);
  res.json({ data: { ...pro.ownerShape(portfolio), division_status: divisions.statusOf(account).professional, publish_blockers: pro.publishBlockers(portfolio) } });
}));

router.put('/me/profile', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = pro.profileSchema.parse(req.body);
  const { portfolio } = await ownPortfolio(req);
  if (d.category_keys) await assertCategoryKeys(d.category_keys);
  portfolio.set(pro.toModel(d));
  await portfolio.save();
  res.json({ data: { ...pro.ownerShape(portfolio), publish_blockers: pro.publishBlockers(portfolio) } });
}));

router.post('/me/publish', mine, asyncHandler(async (req, res) => {
  const { account, portfolio } = await ownPortfolio(req);
  if (!divisions.isActive(account, 'professional')) throw new HttpError(403, 'Your professional verification must be approved before your portfolio can go live');
  if (!provider.canPublish(req.user)) throw new HttpError(403, 'Your account needs approval before you can publish');
  const missing = pro.publishBlockers(portfolio);
  if (missing.length) throw new HttpError(422, missing.join('. '));
  if (portfolio.status !== 'published') {
    portfolio.status = 'published';
    portfolio.publishedAt = portfolio.publishedAt || new Date();
    await portfolio.save();
  }
  res.json({ data: pro.ownerShape(portfolio) });
}));

router.post('/me/unpublish', mine, asyncHandler(async (req, res) => {
  const { portfolio } = await ownPortfolio(req);
  if (portfolio.status === 'published') { portfolio.status = 'hidden'; await portfolio.save(); }
  res.json({ data: pro.ownerShape(portfolio) });
}));

/* ---------------------------------------------------------------- projects */

router.get('/me/projects', mine, asyncHandler(async (req, res) => {
  const { portfolio } = await ownPortfolio(req);
  const rows = await ProfessionalProject.find({ profile: portfolio._id }).sort({ order: 1, createdAt: -1 }).lean();
  res.json({ data: rows.map((p) => pro.projectShape(p, { owner: true })) });
}));

router.post('/me/projects', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = pro.projectSchema.parse(req.body);
  const { portfolio } = await ownPortfolio(req);
  if (await ProfessionalProject.countDocuments({ profile: portfolio._id }) >= MAX_PROJECTS) throw new HttpError(422, `A portfolio can hold up to ${MAX_PROJECTS} projects`);
  if (d.category_key) await assertCategoryKeys([d.category_key]);
  const created = await ProfessionalProject.create({ ...pro.projectToModel(d), profile: portfolio._id, user: req.user._id });
  res.status(201).json({ data: pro.projectShape(created.toObject(), { owner: true }) });
}));

async function ownProject(req) {
  const { portfolio } = await ownPortfolio(req);
  const project = isId(req.params.id) ? await ProfessionalProject.findOne({ _id: req.params.id, profile: portfolio._id }) : null;
  if (!project) throw new HttpError(404, 'Project not found');
  return project;
}

router.put('/me/projects/:id', mine, servicesLimit.edit, asyncHandler(async (req, res) => {
  const d = pro.projectUpdateSchema.parse(req.body);
  const project = await ownProject(req);
  if (d.category_key) await assertCategoryKeys([d.category_key]);
  project.set(pro.projectToModel(d));
  await project.save();
  res.json({ data: pro.projectShape(project.toObject(), { owner: true }) });
}));

router.delete('/me/projects/:id', mine, asyncHandler(async (req, res) => {
  const project = await ownProject(req);
  await project.deleteOne();
  res.json({ message: 'Project removed' });
}));

/* ------------------------------------------------------------------ review */

// A customer reviews a professional once an enquiry with them has become work (a booked lead).
router.post('/:slug/reviews', requireAuth, servicesLimit.review, asyncHandler(async (req, res) => {
  const d = z.object({ rating: z.coerce.number().int().min(1).max(5), title: z.string().trim().max(100).optional(), comment: z.string().trim().max(1500).optional() }).parse(req.body);
  const portfolio = /^[a-z0-9-]{1,160}$/.test(req.params.slug) ? await ProfessionalProfile.findOne({ slug: req.params.slug, status: 'published' }).lean() : null;
  if (!portfolio || !await divisions.isListed(portfolio.user, 'professional')) throw new HttpError(404, 'Professional not found');
  if (String(portfolio.user) === String(req.user._id)) throw new HttpError(422, 'You cannot review yourself');
  const done = await ServiceReview.find({ customer: req.user._id, professional: portfolio._id }).distinct('lead');
  const lead = await Lead.findOne({ sender: req.user._id, professional: portfolio._id, status: { $in: ['booked', 'closed'] }, _id: { $nin: done } }).select('_id').lean();
  if (!lead) throw new HttpError(409, 'You can review a professional after an enquiry with them has led to work');
  let review;
  try {
    review = await ServiceReview.create({ division: 'professional', lead: lead._id, customer: req.user._id, provider: portfolio.user, professional: portfolio._id, rating: d.rating, title: d.title, comment: d.comment });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'You have already reviewed this');
    throw e;
  }
  await reviewsSvc.recalculate({ professional: portfolio._id });
  res.status(201).json({ data: reviewsSvc.publicShape(review.toObject(), req.user.name) });
}));

/* ------------------------------------------------------------ public detail */

router.get('/:slug', publicProfile, optionalAuth, asyncHandler(async (req, res) => {
  const portfolio = /^[a-z0-9-]{1,160}$/.test(req.params.slug) ? await ProfessionalProfile.findOne({ slug: req.params.slug }).lean() : null;
  if (!portfolio) throw new HttpError(404, 'Professional not found');

  const listed = portfolio.status === 'published' && await divisions.isListed(portfolio.user, 'professional');
  let preview = false;
  if (!listed) {
    // anything else is only ever a preview, for its owner or the staff who manage them
    const viewer = req.user;
    const allowed = ['1', 'true'].includes(req.query.preview) && viewer
      && (String(viewer._id) === String(portfolio.user) || await managesUserId(viewer, portfolio.user));
    if (!allowed) throw new HttpError(404, 'Professional not found');
    preview = true;
    res.set('Cache-Control', 'private, no-store');
  }

  const [user, account, projects, labels, listings, firstReviews] = await Promise.all([
    User.findById(portfolio.user).select('name phone').lean(),
    ServiceProviderProfile.findOne({ user: portfolio.user }).select('category identityStatus qualificationStatus').lean(),
    ProfessionalProject.find({ profile: portfolio._id, status: 'published' }).sort({ order: 1, createdAt: -1 }).limit(MAX_PROJECTS).lean(),
    labelMap(),
    provider.publicListingFilter({ user: portfolio.user }).then((f) => ServiceOffering.find(f).populate({ path: 'user', select: listing.OWNER_FIELDS }).sort({ createdAt: -1 }).limit(6).lean()).then(listing.cards),
    reviewsSvc.pageOf({ professional: portfolio._id }, { limit: 5 }),
  ]);
  const data = pro.publicShape(portfolio, { user, profile: account, labels, projects, verified: listed, listings: listings.map((l) => ({ ...l, provider_phone: undefined })) });
  data.reviews = { average: portfolio.rating?.count ? portfolio.rating.avg : null, count: portfolio.rating?.count || 0, items: firstReviews.items };
  res.json({ data: preview ? { ...data, preview: true, status: portfolio.status } : data });
}));

module.exports = router;
