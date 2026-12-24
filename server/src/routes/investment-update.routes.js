// Project updates: the provider's progress notes for the people who have invested.
// Mounted at /api/investments/updates. An update is visible to the provider, to RNI,
// and to investors with a signed, active or completed agreement on that opportunity.
const router = require('express').Router();
const { z } = require('zod');
const { InvestmentProjectUpdate, InvestmentOpportunity, InvestmentAgreement } = require('../models/Investment');
const core = require('../services/investment/core');
const { promises } = require('../services/investment/referral');
const { notify } = require('../services/notify');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const IN_FORCE = ['signed', 'active', 'completed'];
const OPEN_FOR_UPDATES = ['approved', 'published', 'paused', 'closed'];

const body = z.object({
  title: z.string().trim().min(3).max(140), body: z.string().trim().min(10).max(4000),
  milestone: z.string().trim().max(120).optional(), progressPercent: z.number().min(0).max(100).optional(),
}).strict();
const parse = (schema, b) => {
  const r = schema.safeParse(b);
  if (!r.success) { const i = r.error.issues[0]; throw new HttpError(400, `${i.path.join('.') || 'Request'}: ${i.message}`); }
  return r.data;
};
const noPromises = (d) => { if (promises(`${d.title} ${d.body} ${d.milestone || ''}`)) throw new HttpError(400, 'Updates must not promise or guarantee returns. Describe progress and facts only.'); };
const shape = (u) => ({ id: String(u._id), opportunityId: String(u.opportunity), title: u.title, body: u.body, milestone: u.milestone || null, progressPercent: u.progressPercent ?? null, postedAt: u.createdAt, editedAt: u.editedAt || null });

router.use(requireAuth, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// who may read: the owner, an admin, or an investor with an agreement in force on it. Anyone else gets "not found".
router.get('/opportunity/:oppId', asyncHandler(async (req, res) => {
  const opp = await InvestmentOpportunity.findById(id.parse(req.params.oppId)).select('provider title').lean();
  const staff = req.user.role === 'admin';
  const owner = opp && String(opp.provider) === String(req.user._id);
  const investor = opp && !staff && !owner && await InvestmentAgreement.exists({ opportunity: opp._id, investor: req.user._id, status: { $in: IN_FORCE } });
  if (!opp || !(staff || owner || investor)) throw new HttpError(404, 'Not found');
  const p = paginate(req.query);
  const filter = { opportunity: opp._id, status: 'published' };
  const [rows, total] = await Promise.all([InvestmentProjectUpdate.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).lean(), InvestmentProjectUpdate.countDocuments(filter)]);
  const latest = rows.find((u) => u.progressPercent != null);
  res.json({ data: rows.map(shape), page: p.page, limit: p.limit, total, pages: Math.max(1, Math.ceil(total / p.limit)), opportunity: { id: String(opp._id), title: opp.title }, progressPercent: latest?.progressPercent ?? null, canPost: !!owner });
}));

// the investor's feed across every investment they are in
router.get('/feed', asyncHandler(async (req, res) => {
  const opps = await InvestmentAgreement.distinct('opportunity', { investor: req.user._id, status: { $in: IN_FORCE } });
  if (!opps.length) return res.json({ data: [] });
  const rows = await InvestmentProjectUpdate.find({ opportunity: { $in: opps }, status: 'published' }).sort({ createdAt: -1 }).limit(20).populate('opportunity', 'title').lean();
  res.json({ data: rows.map((u) => ({ ...shape({ ...u, opportunity: u.opportunity._id }), opportunityTitle: u.opportunity.title })) });
}));

const mine = require('express').Router();
mine.use(core.requireInvestmentRole('provider'));
const ownOpp = async (req, oppId) => {
  const o = await InvestmentOpportunity.findOne({ _id: id.parse(oppId), provider: req.user._id }).select('title status').lean();
  if (!o) throw new HttpError(404, 'Opportunity not found');
  return o;
};

mine.post('/', investmentLimit.apply, asyncHandler(async (req, res) => {
  const { opportunityId, ...rest } = req.body || {};
  const d = parse(body, rest);
  const o = await ownOpp(req, opportunityId);
  if (!OPEN_FOR_UPDATES.includes(o.status)) throw new HttpError(409, 'Updates can be posted once the opportunity is approved');
  noPromises(d);
  const u = await InvestmentProjectUpdate.create({ ...d, opportunity: o._id, provider: req.user._id });
  await core.audit(req.user, { action: 'project_update_posted', entityType: 'InvestmentProjectUpdate', entityId: u._id });
  const investors = await InvestmentAgreement.distinct('investor', { opportunity: o._id, status: { $in: ['signed', 'active'] } });
  await Promise.all(investors.map((x) => notify({ user_id: x, kind: 'investment', title: `Project update: ${o.title}`, body: d.title, link: `/dashboard/investor/updates/${o._id}` }).catch(() => {})));
  res.status(201).json({ data: shape(u) });
}));

mine.put('/:uid', investmentLimit.apply, asyncHandler(async (req, res) => {
  const d = parse(body, req.body || {});
  noPromises(d);
  const u = await InvestmentProjectUpdate.findOneAndUpdate({ _id: id.parse(req.params.uid), provider: req.user._id, status: 'published' }, { $set: { ...d, editedAt: new Date() } }, { new: true });
  if (!u) throw new HttpError(404, 'Update not found');
  await core.audit(req.user, { action: 'project_update_edited', entityType: 'InvestmentProjectUpdate', entityId: u._id });
  res.json({ data: shape(u) });
}));

mine.delete('/:uid', investmentLimit.apply, asyncHandler(async (req, res) => {
  const u = await InvestmentProjectUpdate.findOneAndUpdate({ _id: id.parse(req.params.uid), provider: req.user._id, status: 'published' }, { $set: { status: 'removed', removedAt: new Date() } }, { new: true });
  if (!u) throw new HttpError(404, 'Update not found');
  await core.audit(req.user, { action: 'project_update_removed', entityType: 'InvestmentProjectUpdate', entityId: u._id });
  res.json({ message: 'Update removed' });
}));

router.use('/mine', (req, res, next) => mine(req, res, next));
module.exports = router;
