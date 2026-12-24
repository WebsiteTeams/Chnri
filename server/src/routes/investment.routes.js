// The member side of the Investment module: the signed-in person's own
// investor / provider / consultant profiles, the public disclaimer, and the
// return calculator. Opportunity routes join this router in Phase 2.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const { ROLES, MODELS, PROPERTY_CATEGORIES, KYC_KINDS, InvestmentDocument } = require('../models/Investment');
const docs = require('../services/investment/documents');
const core = require('../services/investment/core');
const engine = require('../services/investment/engine');
const { MoneyError } = require('../services/investment/money');
const { notify } = require('../services/notify');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, HttpError } = require('../utils/helpers');

const text = (max, min = 0) => z.string().trim().min(min).max(max);
const optText = (max) => text(max).optional();
const paiseField = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

// What each role may put on its application. Status, consent version and
// anything about approval come from the server, never from the body.
const DETAILS = {
  investor: z.object({
    investorType: z.enum(['individual', 'company', 'trust', 'other']),
    city: text(80, 2),
    occupation: optText(120),
  }).strict(),
  provider: z.object({
    organisation: text(160, 2),
    reraId: optText(60),
    about: optText(1500),
  }).strict(),
  consultant: z.object({
    firmName: optText(160),
    reraId: optText(60),
    experienceYears: z.number().int().min(0).max(70).optional(),
    about: optText(1500),
  }).strict(),
};

const preferences = z.object({
  models: z.array(z.enum(MODELS)).max(3),
  categories: z.array(z.enum(PROPERTY_CATEGORIES)).max(PROPERTY_CATEGORIES.length),
  cities: z.array(text(80, 1)).max(10),
  minAmountPaise: paiseField.optional(),
  maxAmountPaise: paiseField.optional(),
  maxDurationMonths: z.number().int().min(1).max(600).optional(),
}).strict().refine((p) => p.minAmountPaise === undefined || p.maxAmountPaise === undefined || p.minAmountPaise <= p.maxAmountPaise,
  { message: 'The smallest amount cannot be more than the largest' });

const roleParam = (req) => {
  const role = req.params.role;
  if (!ROLES.includes(role)) throw new HttpError(404, 'Unknown profile type');
  return role;
};
const parse = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) throw new HttpError(400, r.error.issues[0]?.message ? `${r.error.issues[0].path.join('.') || 'Request'}: ${r.error.issues[0].message}` : 'Invalid request');
  return r.data;
};

// The disclaimer and the gates, readable by anyone (it is shown before signing up).
router.get('/settings', asyncHandler(async (_req, res) => {
  const s = await core.getSettings();
  res.json({ data: { disclaimer: s.disclaimer, consentVersion: s.consentVersion, flags: { fixedReturnListings: !!s.flags?.fixedReturnListings, consultantCommissions: !!s.flags?.consultantCommissions } } });
}));

router.use(requireAuth, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/me', asyncHandler(async (req, res) => {
  const [profile, settings] = await Promise.all([core.profileFor(req.user._id), core.getSettings()]);
  res.json({ data: { ...core.shapeProfile(profile), eligibility: core.eligibility(req.user), consentVersion: settings.consentVersion } });
}));

// Apply for (or re-apply for) a role. Nothing is approved here: an admin decides.
router.post('/me/:role/apply', investmentLimit.apply, asyncHandler(async (req, res) => {
  const role = roleParam(req);
  const body = parse(z.object({ details: DETAILS[role], acceptDisclaimer: z.literal(true, { message: 'You must accept the investment disclaimer' }) }).strict(), req.body);
  const eligible = core.eligibility(req.user)[role];
  if (!eligible.ok) throw new HttpError(403, eligible.why);
  const settings = await core.getSettings();
  if (settings.flags?.newApplications === false) throw new HttpError(503, 'New investment applications are paused at the moment');

  const profile = await core.profileFor(req.user._id, { create: true });
  const current = profile.roles[role].status;
  if (!['none', 'rejected', 'changes_requested'].includes(current)) {
    throw new HttpError(409, current === 'approved' ? 'This profile is already approved' : current === 'suspended' ? 'This profile is suspended. Contact support.' : 'Your application is already under review');
  }
  profile.set(role, body.details);
  if (role === 'provider') profile.set('provider.providerType', req.user.role); // from the account, never the body
  profile.roles[role] = { status: 'pending', appliedAt: new Date(), consentVersion: settings.consentVersion, consentAt: new Date() };
  await profile.save();
  await core.audit(req.user, { action: `${role}_applied`, entityType: 'InvestmentProfile', entityId: profile._id, subject: req.user._id, from: current, to: 'pending' });

  // tell every admin there is something to review
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  await Promise.all(admins.map((a) => notify({ user_id: a._id, kind: 'investment', title: `New ${role} application`, body: `${req.user.name} applied for the ${role} role.`, link: `/dashboard/admin/investments?role=${role}` }).catch(() => {})));
  res.status(201).json({ data: core.shapeProfile(profile) });
}));

// An approved investor may tune what they are looking for without re-verification.
router.put('/me/investor/preferences', investmentLimit.apply, core.requireInvestmentRole('investor'), asyncHandler(async (req, res) => {
  const prefs = parse(preferences, req.body);
  const profile = req.investmentProfile;
  profile.set('investor.preferences', prefs);
  await profile.save();
  await core.audit(req.user, { action: 'investor_preferences_updated', entityType: 'InvestmentProfile', entityId: profile._id, subject: req.user._id });
  res.json({ data: core.shapeProfile(profile) });
}));

// Verification (KYC) papers: encrypted, opened only by their owner and RNI admins.
// A provider or consultant never receives an investor's KYC.
router.get('/me/kyc', asyncHandler(async (req, res) => {
  const rows = await InvestmentDocument.find({ owner: req.user._id, scope: 'kyc' }).sort({ createdAt: -1 }).lean();
  res.json({ data: rows.map((d) => docs.shape(d, { reviewer: true })) });
}));
router.post('/me/kyc', investmentLimit.upload, docs.uploadOne, asyncHandler(async (req, res) => {
  const { kind, label } = parse(z.object({ kind: z.enum(KYC_KINDS), label: z.string().trim().max(120).optional() }).strict(), req.body);
  if ((await InvestmentDocument.countDocuments({ owner: req.user._id, scope: 'kyc' })) >= docs.MAX_KYC_DOCS) throw new HttpError(409, 'You have uploaded the maximum number of verification documents');
  const d = await docs.create(req.file, { scope: 'kyc', owner: req.user._id, kind, label, visibility: 'private' });
  await core.audit(req.user, { action: 'kyc_uploaded', entityType: 'InvestmentDocument', entityId: d._id, subject: req.user._id, reason: kind });
  res.status(201).json({ data: docs.shape(d.toObject(), { reviewer: true }) });
}));
router.get('/me/kyc/:docId/file', asyncHandler(async (req, res) => {
  const d = await InvestmentDocument.findOne({ _id: req.params.docId.match(/^[0-9a-f]{24}$/i) ? req.params.docId : null, owner: req.user._id, scope: 'kyc' });
  if (!d) throw new HttpError(404, 'Document not found');
  await docs.open(req, res, d, req.user._id);
}));
router.delete('/me/kyc/:docId', asyncHandler(async (req, res) => {
  const d = await InvestmentDocument.findOne({ _id: req.params.docId.match(/^[0-9a-f]{24}$/i) ? req.params.docId : null, owner: req.user._id, scope: 'kyc' });
  if (!d) throw new HttpError(404, 'Document not found');
  if (d.status === 'verified') throw new HttpError(409, 'A verified document cannot be removed. Upload a newer copy.');
  await docs.remove(d);
  res.json({ message: 'Document removed' });
}));

// Illustrative calculation with the one backend engine. Stores nothing.
const calcBody = z.object({ model: z.enum(MODELS), inputs: z.record(z.string(), z.unknown()) }).strict();
router.post('/calculate', investmentLimit.calc, asyncHandler(async (req, res) => {
  const { model, inputs } = parse(calcBody, req.body);
  const settings = await core.getSettings();
  if (model === 'fixed_return' && !settings.flags?.fixedReturnListings) throw new HttpError(403, 'Fixed-return arrangements are not enabled on RNI');
  try {
    res.json({ data: { ...engine.calculate(model, inputs), illustrative: true, notice: 'An estimate from the figures entered. It is not a guaranteed or assured return.' } });
  } catch (e) {
    if (e instanceof MoneyError) throw new HttpError(400, e.message);
    throw e;
  }
}));

module.exports = router;
