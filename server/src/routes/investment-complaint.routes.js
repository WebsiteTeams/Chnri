// Complaints about a listing, a payment or a person in the investment module.
// Mounted at /api/investments/complaints. The reporter sees their own complaints and RNI's
// response; the person complained about is not told, and RNI decides what happens.
const router = require('express').Router();
const crypto = require('crypto');
const { z } = require('zod');
const User = require('../models/User');
const { InvestmentComplaint, InvestmentOpportunity, InvestmentAgreement, COMPLAINT_CATEGORIES } = require('../models/Investment');
const core = require('../services/investment/core');
const { notify } = require('../services/notify');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError } = require('../utils/helpers');

const objId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
const input = z.object({
  category: z.enum(COMPLAINT_CATEGORIES), details: z.string().trim().min(20, 'Please describe what happened (at least 20 characters)').max(2000),
  opportunityId: objId.optional(), agreementId: objId.optional(),
}).strict().refine((b) => b.opportunityId || b.agreementId, { message: 'Say which listing or agreement this is about', path: ['opportunityId'] });

router.use(requireAuth, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const shape = (c) => ({ id: String(c._id), complaintNo: c.complaintNo, category: c.category, details: c.details, status: c.status, response: c.adminNote || null, createdAt: c.createdAt, decidedAt: c.decidedAt || null,
  opportunity: c.opportunity?.title ? { id: String(c.opportunity._id), title: c.opportunity.title } : null, agreementNo: c.agreement?.agreementNo || null });

router.post('/', investmentLimit.apply, asyncHandler(async (req, res) => {
  const r = input.safeParse(req.body || {});
  if (!r.success) throw new HttpError(400, r.error.issues[0].message);
  const b = r.data;
  const profile = await core.profileFor(req.user._id);
  const roles = ['investor', 'provider', 'consultant'].filter((k) => profile?.roles?.[k]?.status === 'approved');
  if (!roles.length) throw new HttpError(403, 'Only approved investment members can file a complaint');
  let agreement = null; let opportunity = null; let against = null; let reporterRole;
  if (b.agreementId) {
    agreement = await InvestmentAgreement.findOne({ _id: b.agreementId, $or: [{ investor: req.user._id }, { provider: req.user._id }] });
    if (!agreement) throw new HttpError(404, 'Agreement not found');
    opportunity = agreement.opportunity;
    const isInvestor = String(agreement.investor) === String(req.user._id);
    reporterRole = isInvestor ? 'investor' : 'provider'; against = isInvestor ? agreement.provider : agreement.investor;
  } else {
    const o = await InvestmentOpportunity.findById(b.opportunityId).select('provider status').lean();
    // only a listing the reporter could see: a published one, or their own
    if (!o || (o.status !== 'published' && String(o.provider) !== String(req.user._id))) throw new HttpError(404, 'Listing not found');
    opportunity = o._id; reporterRole = String(o.provider) === String(req.user._id) ? 'provider' : roles.includes('investor') ? 'investor' : 'consultant';
    if (reporterRole !== 'provider') against = o.provider;
  }
  if (!roles.includes(reporterRole)) throw new HttpError(403, `Your ${reporterRole} access is not approved`);
  if ((await InvestmentComplaint.countDocuments({ reporter: req.user._id, status: { $in: ['open', 'in_review'] } })) >= 10) throw new HttpError(429, 'You already have several complaints open. Please wait for RNI to respond.');
  const c = await InvestmentComplaint.create({ complaintNo: `CMP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`, reporter: req.user._id, reporterRole, opportunity, agreement: agreement?._id, against, category: b.category, details: b.details });
  await core.audit(req.user, { action: 'complaint_filed', entityType: 'InvestmentComplaint', entityId: c._id, subject: against || undefined, reason: b.category });
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  await Promise.all(admins.map((a) => notify({ user_id: a._id, kind: 'investment', title: `New investment complaint ${c.complaintNo}`, body: b.category.replace(/_/g, ' '), link: '/dashboard/admin/investments' }).catch(() => {})));
  res.status(201).json({ data: shape(c), message: 'Thank you. RNI will review this and respond here.' });
}));

router.get('/mine', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    InvestmentComplaint.find({ reporter: req.user._id }).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate('opportunity', 'title').populate('agreement', 'agreementNo').lean(),
    InvestmentComplaint.countDocuments({ reporter: req.user._id }),
  ]);
  res.json({ data: rows.map(shape), page: p.page, limit: p.limit, total, pages: Math.max(1, Math.ceil(total / p.limit)) });
}));

module.exports = router;
