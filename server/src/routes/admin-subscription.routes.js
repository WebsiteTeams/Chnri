// /api/admin/subscriptions: plans and who holds them. Administrators only.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const { SubscriptionPlan, UserSubscription } = require('../models/Subscription');
const { requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate } = require('../utils/helpers');
const { writeAudit } = require('../services/audit');
const subscription = require('../services/subscription');

router.use(requireRole('admin'));
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

/* ------------------------------------------------------------ subscriptions */

const planBody = z.object({
  name: z.string().trim().min(2).max(80), description: z.string().trim().max(500).optional(), active: z.boolean().default(true),
  bankAuctionListings: z.boolean().default(true), bankAuctionQuota: z.coerce.number().int().min(0).max(100000).default(0),
  videoStudio: z.boolean().default(false), videoQuota: z.coerce.number().int().min(0).max(100000).default(0),
  periodDays: z.coerce.number().int().min(1).max(3650).default(365), price: z.coerce.number().min(0).optional(),
});
const planView = (p) => ({ id: String(p._id), name: p.name, slug: p.slug, description: p.description || '', active: p.active, bankAuctionListings: !!p.features?.bankAuctionListings, bankAuctionQuota: p.bankAuctionQuota, videoStudio: !!p.features?.videoStudio, videoQuota: p.videoQuota || 0, periodDays: p.periodDays, price: p.price ?? null });

router.get('/plans', asyncHandler(async (_req, res) => {
  res.json({ data: (await SubscriptionPlan.find({}).sort({ createdAt: 1 }).lean()).map(planView) });
}));

router.post('/plans', asyncHandler(async (req, res) => {
  const d = planBody.parse(req.body || {});
  const slugify = require('slugify');
  const plan = await SubscriptionPlan.create({
    name: d.name, slug: slugify(d.name, { lower: true, strict: true }), description: d.description, active: d.active,
    features: { bankAuctionListings: d.bankAuctionListings, videoStudio: d.videoStudio }, bankAuctionQuota: d.bankAuctionQuota, videoQuota: d.videoQuota, periodDays: d.periodDays, price: d.price, createdBy: req.user._id,
  }).catch((e) => { throw e.code === 11000 ? new HttpError(409, 'A plan with that name already exists') : e; });
  await writeAudit(req, { action: 'subscription_plan_create', reason: plan.name });
  res.status(201).json({ data: planView(plan) });
}));

router.put('/plans/:planId', asyncHandler(async (req, res) => {
  const d = planBody.partial().parse(req.body || {});
  const plan = isId(req.params.planId) ? await SubscriptionPlan.findById(req.params.planId) : null;
  if (!plan) throw new HttpError(404, 'Plan not found');
  if (d.name !== undefined) plan.name = d.name;
  if (d.description !== undefined) plan.description = d.description;
  if (d.active !== undefined) plan.active = d.active;
  if (d.bankAuctionListings !== undefined) plan.set('features.bankAuctionListings', d.bankAuctionListings);
  if (d.bankAuctionQuota !== undefined) plan.bankAuctionQuota = d.bankAuctionQuota;
  if (d.videoStudio !== undefined) plan.set('features.videoStudio', d.videoStudio);
  if (d.videoQuota !== undefined) plan.videoQuota = d.videoQuota;
  if (d.periodDays !== undefined) plan.periodDays = d.periodDays;
  if (d.price !== undefined) plan.price = d.price;
  await plan.save(); // people who already hold the plan keep the terms they were given
  await writeAudit(req, { action: 'subscription_plan_update', reason: plan.name });
  res.json({ data: planView(plan) });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const rows = await UserSubscription.find({}).populate('user', 'name email role').populate('plan', 'name').sort({ createdAt: -1 }).skip(offset).limit(limit).lean();
  res.json({
    data: rows.map((s) => ({
      id: String(s._id), user: s.user ? { id: String(s.user._id), name: s.user.name, email: s.user.email, role: s.user.role } : null, plan: s.plan?.name || null, status: s.status,
      startsAt: s.startsAt, endsAt: s.endsAt, quota: s.bankAuctionQuota, used: s.bankAuctionUsed, remaining: Math.max(0, s.bankAuctionQuota - s.bankAuctionUsed), videoQuota: s.videoQuota || 0, videoUsed: s.videoUsed || 0, note: s.note || null,
      active: s.status === 'ACTIVE' && new Date(s.endsAt) > new Date(),
    })),
    total: await UserSubscription.countDocuments({}), page, limit,
  });
}));

router.post('/', asyncHandler(async (req, res) => {
  const d = z.object({ userId: z.string(), planId: z.string(), endsAt: z.string().optional(), note: z.string().trim().max(300).optional() }).parse(req.body || {});
  if (!isId(d.userId) || !isId(d.planId)) throw new HttpError(422, 'Choose a person and a plan');
  const [user, plan] = await Promise.all([User.findById(d.userId).select('name role status').lean(), SubscriptionPlan.findById(d.planId)]);
  if (!user) throw new HttpError(404, 'User not found');
  if (!subscription.SUBMIT_ROLES.includes(user.role)) throw new HttpError(422, 'Only owner, agent, builder and service accounts can hold this plan.');
  if (!plan || !plan.active) throw new HttpError(404, 'Plan not found or not active');
  const sub = await subscription.grantPlan({ userId: user._id, plan, grantedBy: req.user._id, endsAt: d.endsAt ? new Date(d.endsAt) : undefined, note: d.note });
  await writeAudit(req, { targetUser: user._id, action: 'subscription_grant', newStatus: plan.name });
  res.status(201).json({ data: { id: String(sub._id), endsAt: sub.endsAt, quota: sub.bankAuctionQuota } });
}));

router.post('/:id/revoke', asyncHandler(async (req, res) => {
  const sub = isId(req.params.id) ? await UserSubscription.findById(req.params.id) : null;
  if (!sub) throw new HttpError(404, 'Subscription not found');
  Object.assign(sub, { status: 'REVOKED', revokedAt: new Date(), revokedBy: req.user._id });
  await sub.save(); // listings already submitted keep their place; no new ones can be submitted
  await writeAudit(req, { targetUser: sub.user, action: 'subscription_revoke' });
  res.json({ message: 'Revoked' });
}));

module.exports = router;
