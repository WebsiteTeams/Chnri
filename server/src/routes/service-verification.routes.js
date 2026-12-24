// Per-division verification. The professional division keeps its existing
// review (/api/service-provider and /api/admin/service-applications); this
// adds the home division's, which needs identity only. Documents are uploaded
// and decided through those same existing routes.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const Notification = require('../models/Notification');
const ServiceProviderProfile = require('../models/ServiceProviderProfile');
const provider = require('../services/serviceProvider');
const divisions = require('../services/servicesPlatform/divisions');
const { managedUserIds, assertCanManageId, reviewersFor } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, paginate, HttpError, escapeRegex } = require('../utils/helpers');

router.use(requireAuth);

/* ---------------------------------------------------------------- provider */

/** What stands between this provider and a home submission. */
async function homeBlockers(profile) {
  const out = [];
  if (!profile.legalEntityName) out.push('Add your legal or business name');
  const docs = await provider.documentsOf(profile.user);
  const identity = provider.currentIn(docs, 'identity', profile.category).filter((d) => d.type !== 'other');
  if (!identity.length) out.push('Upload your identity documents');
  else if (profile.identityStatus === 'rejected' || identity.some((d) => d.status === 'rejected')) out.push('Upload a replacement for the rejected identity document');
  return { blockers: out, docs, identity };
}

router.get('/status', requireRole('service'), asyncHandler(async (req, res) => {
  const profile = await provider.getOrCreateProfile(req.user._id);
  const has = divisions.divisionsOf(profile);
  const { blockers, identity } = await homeBlockers(profile);
  res.json({
    data: {
      divisions: has,
      division_status: divisions.statusOf(profile),
      identity_status: profile.identityStatus,
      qualification_status: profile.qualificationStatus,
      home: has.includes('home') ? {
        status: divisions.statusOf(profile).home,
        reason: profile.homeReason || null,
        identity_documents_accepted: provider.IDENTITY_DOCS_BY_ENTITY[profile.entityType] || provider.IDENTITY_DOCS_BY_ENTITY.individual,
        identity_documents_uploaded: identity.map((d) => d.type),
        blockers,
        can_submit: ['draft', 'rejected'].includes(divisions.statusOf(profile).home) && !blockers.length,
      } : null,
    },
  });
}));

router.post('/divisions/home/submit', requireRole('service'), asyncHandler(async (req, res) => {
  const profile = await provider.getOrCreateProfile(req.user._id);
  divisions.assertDivision(profile, 'home');
  const status = divisions.statusOf(profile).home;
  if (!['draft', 'rejected'].includes(status)) throw new HttpError(409, status === 'submitted' ? 'Already submitted for review' : `Your home services account is ${status}`);
  const { blockers } = await homeBlockers(profile);
  if (blockers.length) throw new HttpError(422, blockers.join('. '));

  const set = { homeStatus: 'submitted', homeSubmittedAt: new Date() };
  if (profile.identityStatus !== 'verified') set.identityStatus = 'under_review';
  // conditional, so a double submit cannot notify twice
  const saved = await ServiceProviderProfile.findOneAndUpdate(
    { _id: profile._id, homeStatus: { $in: ['none', 'draft', 'rejected'] } }, { $set: set, $unset: { homeReason: 1 } }, { new: true });
  if (!saved) throw new HttpError(409, 'Already submitted for review');

  const reviewers = await reviewersFor(req.user);
  await Notification.insertMany(reviewers.map((r) => ({
    user: r._id, kind: 'system', title: `Home services application: ${req.user.name}`.slice(0, 200), body: 'A provider has applied for the home services division.',
    link: `/dashboard/admin/service-providers/${req.user._id}`,
  })));
  res.json({ message: 'Submitted for review', data: { division_status: divisions.statusOf(saved) } });
}));

/* -------------------------------------------------------------------- staff */

const staff = (req) => { if (!['admin', 'employee'].includes(req.user.role)) throw new HttpError(403, 'Not allowed'); };
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');

router.get('/queue', asyncHandler(async (req, res) => {
  staff(req);
  const { page, limit, offset } = paginate(req.query);
  const scope = await managedUserIds(req.user, 'service');
  const division = divisions.DIVISIONS.includes(req.query.division) ? req.query.division : 'home';
  const and = [{ user: { $in: scope } }];
  const status = text(req.query.status);
  if (division === 'home') {
    and.push({ divisions: 'home' });
    if (status) and.push({ homeStatus: status });
  } else {
    and.push({ $or: [{ divisions: 'professional' }, { divisions: { $exists: false } }, { divisions: { $size: 0 } }] });
    if (status) and.push({ lifecycleStatus: status });
  }
  const q = text(req.query.q);
  if (q) {
    const match = { $regex: escapeRegex(q), $options: 'i' };
    and.push({ user: { $in: await User.find({ _id: { $in: scope }, $or: [{ name: match }, { email: match }, { phone: match }] }).distinct('_id') } });
  }
  const filter = { $and: and };
  const [rows, total] = await Promise.all([
    ServiceProviderProfile.find(filter).populate('user', 'name email phone status approvalStatus').sort({ updatedAt: -1 }).skip(offset).limit(limit).lean(),
    ServiceProviderProfile.countDocuments(filter),
  ]);
  res.json({
    data: rows.filter((p) => p.user).map((p) => ({
      user_id: String(p.user._id), name: p.user.name, email: p.user.email, phone: p.user.phone, user_status: p.user.status,
      divisions: divisions.divisionsOf(p), division_status: divisions.statusOf(p), identity_status: p.identityStatus,
      reason: p.homeReason || null, submitted_at: division === 'home' ? p.homeSubmittedAt || null : p.submittedAt || null,
    })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

/** Authorizes by the provider's id, then loads the profile that must be in the home division. */
async function homeApplication(req) {
  staff(req);
  const target = await assertCanManageId(req.user, req.params.userId, 'role');
  if (target.role !== 'service') throw new HttpError(404, 'Provider not found');
  const profile = await ServiceProviderProfile.findOne({ user: req.params.userId });
  if (!profile || !divisions.divisionsOf(profile).includes('home')) throw new HttpError(404, 'This provider has not applied for home services');
  return profile;
}

const reason = z.object({ reason: z.string().trim().min(3, 'Add a reason').max(500) });

/** Moves the home status only from the states given — two reviewers cannot both act. */
async function moveHome(profile, from, to, extra = {}) {
  const saved = await ServiceProviderProfile.findOneAndUpdate({ _id: profile._id, homeStatus: { $in: from } }, { $set: { homeStatus: to, ...extra } }, { new: true });
  if (!saved) throw new HttpError(409, 'Its status has just changed. Reload and try again.');
  return saved;
}

router.post('/:userId/divisions/home/approve', asyncHandler(async (req, res) => {
  const profile = await homeApplication(req);
  if (profile.homeStatus !== 'submitted') throw new HttpError(409, 'Only a submitted application can be approved');
  if (profile.identityStatus !== 'verified') throw new HttpError(422, 'Identity must be verified first');
  const user = await User.findById(profile.user).select('status approvalStatus').lean();
  if (user.approvalStatus === 'rejected') throw new HttpError(409, 'This account was rejected. Reopen its application first.');

  await moveHome(profile, ['submitted'], 'active', { homeActivatedAt: new Date() });
  await ServiceProviderProfile.updateOne({ _id: profile._id }, { $unset: { homeReason: 1 } });
  // a home-only provider has no professional approval to wait for
  if (!divisions.divisionsOf(profile).includes('professional') && user.approvalStatus === 'pending') {
    await User.updateOne({ _id: profile.user, approvalStatus: 'pending' }, { approvalStatus: 'approved', approvedBy: req.user._id, approvedAt: new Date(), approvalNote: null });
  }
  await writeAudit(req, { targetUser: profile.user, action: 'service_home_approve', previousStatus: 'submitted', newStatus: 'active' });
  await provider.tell(profile.user, 'Your home services account is approved', 'You can now set up your business and take bookings.');
  res.json({ message: 'Home services approved' });
}));

router.post('/:userId/divisions/home/reject', asyncHandler(async (req, res) => {
  const { reason: why } = reason.parse(req.body);
  const profile = await homeApplication(req);
  if (profile.homeStatus !== 'submitted') throw new HttpError(409, 'Only a submitted application can be rejected');
  await moveHome(profile, ['submitted'], 'rejected', { homeReason: why });
  await writeAudit(req, { targetUser: profile.user, action: 'service_home_reject', previousStatus: 'submitted', newStatus: 'rejected', reason: why });
  await provider.tell(profile.user, 'Your home services application was not approved', why);
  res.json({ message: 'Home services application rejected' });
}));

router.post('/:userId/divisions/home/suspend', asyncHandler(async (req, res) => {
  const { reason: why } = reason.parse(req.body);
  const profile = await homeApplication(req);
  if (profile.homeStatus !== 'active') throw new HttpError(409, 'Only an active home services account can be suspended');
  await moveHome(profile, ['active'], 'suspended', { homeReason: why });
  await writeAudit(req, { targetUser: profile.user, action: 'service_home_suspend', previousStatus: 'active', newStatus: 'suspended', reason: why });
  await provider.tell(profile.user, 'Your home services account is suspended', why);
  res.json({ message: 'Home services suspended' });
}));

router.post('/:userId/divisions/home/reactivate', asyncHandler(async (req, res) => {
  const profile = await homeApplication(req);
  if (profile.homeStatus !== 'suspended') throw new HttpError(409, 'Only a suspended account can be reactivated');
  await moveHome(profile, ['suspended'], 'active');
  await ServiceProviderProfile.updateOne({ _id: profile._id }, { $unset: { homeReason: 1 } });
  await writeAudit(req, { targetUser: profile.user, action: 'service_home_reactivate', previousStatus: 'suspended', newStatus: 'active' });
  await provider.tell(profile.user, 'Your home services account is active again');
  res.json({ message: 'Home services reactivated' });
}));

module.exports = router;
