// Consultant referrals. A consultant names an investor by email and an opportunity;
// the investor sees it and decides. Mounted at /api/investments/referrals.
//   /mine      the consultant's side
//   /incoming  the investor's side
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const { InvestmentReferral, InvestmentOpportunity, InvestmentEnquiry } = require('../models/Investment');
const core = require('../services/investment/core');
const R = require('../services/investment/referral');
const { notify } = require('../services/notify');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
const tell = (user_id, title, body, link) => notify({ user_id, kind: 'investment', title, body, link }).catch(() => {});
const OPP = { path: 'opportunity', select: 'title slug status' };

/* =========================================================== consultant */
const mine = require('express').Router();
mine.use(requireAuth, core.requireInvestmentRole('consultant'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const createBody = z.object({
  email: z.string().trim().toLowerCase().email().max(160),
  opportunityId: id,
  note: z.string().trim().max(500).optional(),
}).strict();

mine.post('/', investmentLimit.referral, asyncHandler(async (req, res) => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, `${parsed.error.issues[0].path.join('.') || 'Request'}: ${parsed.error.issues[0].message}`);
  const b = parsed.data;
  if (R.promises(b.note)) throw new HttpError(400, 'Do not promise or guarantee returns. Describe the opportunity as the listing does.');
  const o = await InvestmentOpportunity.findOne({ _id: b.opportunityId, status: 'published', adminHold: false }).select('provider title').lean();
  if (!o) throw new HttpError(404, 'Opportunity not found');
  if (b.email === req.user.email) throw new HttpError(400, 'You cannot refer yourself');

  // The answer is the same whether or not the person exists, so a referral cannot be used to find out who invests.
  const person = await User.findOne({ email: b.email, status: 'active' }).select('_id role approvalStatus').lean();
  let investor = null;
  if (person && !['admin', 'employee', 'telecaller'].includes(person.role) && String(person._id) !== String(o.provider)) {
    const prof = await core.profileFor(person._id);
    if (prof?.roles?.investor?.status === 'approved') investor = person._id;
  }
  try {
    const r = await InvestmentReferral.create({ consultant: req.user._id, opportunity: o._id, invitedEmail: b.email, investor, note: b.note, history: [{ event: 'referred', by: req.user._id, byRole: 'consultant', at: new Date() }] });
    await core.audit(req.user, { action: 'referral_created', entityType: 'InvestmentReferral', entityId: r._id, subject: investor || undefined });
    if (investor) await tell(investor, 'An investment opportunity was referred to you', `${req.user.name} suggested "${o.title}". Nothing is shared until you accept.`, '/dashboard/investor');
  } catch (e) { if (e.code !== 11000) throw e; }
  res.status(202).json({ message: 'Referral recorded. If this person has an approved investor profile on RNI, they will be asked whether they want to accept it. Nothing is shared with anyone until they do.' });
}));

mine.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { consultant: req.user._id };
  const [rows, total] = await Promise.all([
    InvestmentReferral.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate(OPP).populate('investor', 'name').lean(),
    InvestmentReferral.countDocuments(filter),
  ]);
  const enq = await InvestmentEnquiry.find({ _id: { $in: rows.map((r) => r.enquiry).filter(Boolean) } }).select('status').lean();
  const byId = new Map(enq.map((e) => [String(e._id), e.status]));
  let data = rows.map((r) => R.shapeForConsultant(r, r.enquiry && byId.get(String(r.enquiry))));
  if (req.query.status) { if (!R.REFERRAL_STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status'); data = data.filter((r) => r.status === req.query.status); }
  res.json(paged(data, req.query.status ? data.length : total, p));
}));

/* ============================================================ investor */
const incoming = require('express').Router();
incoming.use(requireAuth, core.requireInvestmentRole('investor'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
incoming.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { investor: req.user._id };
  const [rows, total] = await Promise.all([
    InvestmentReferral.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate(OPP).populate('consultant', 'name').lean(),
    InvestmentReferral.countDocuments(filter),
  ]);
  res.json(paged(rows.map(R.shapeForInvestor), total, p));
}));
const decide = (to) => asyncHandler(async (req, res) => {
  if (to === 'accepted' && req.body?.understood !== true) throw new HttpError(400, 'Confirm that you agree to this referral');
  const settings = await core.getSettings();
  const now = new Date();
  const set = to === 'accepted' ? { status: 'accepted', consentAt: now, consentVersion: settings.consentVersion } : { status: 'declined', open: false };
  const r = await InvestmentReferral.findOneAndUpdate({ _id: id.parse(req.params.id), investor: req.user._id, status: 'pending' }, { $set: set, $push: { history: { event: to === 'accepted' ? 'accepted' : 'declined', by: req.user._id, byRole: 'investor', at: now } } }, { new: true }).populate(OPP).populate('consultant', 'name');
  if (!r) throw new HttpError(404, 'Referral not found, or you have already answered it');
  await core.audit(req.user, { action: `referral_${to}`, entityType: 'InvestmentReferral', entityId: r._id, subject: r.consultant._id, to });
  await tell(r.consultant._id, `Your referral was ${to === 'accepted' ? 'accepted' : 'declined'}`, r.opportunity?.title, '/dashboard/investment-consultant');
  res.json({ data: R.shapeForInvestor(r) });
});
incoming.post('/:id/accept', investmentLimit.apply, decide('accepted'));
incoming.post('/:id/decline', investmentLimit.apply, decide('declined'));

router.use('/mine', (req, res, next) => mine(req, res, next));
router.use('/incoming', (req, res, next) => incoming(req, res, next));
module.exports = router;
