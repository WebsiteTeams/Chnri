// Admin review of FAIRA memberships. Admin accounts only (not employees):
// approving or rejecting a membership is a decision for an authorised admin.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, paginate, HttpError, escapeRegex } = require('../utils/helpers');
const { sendDocument } = require('../utils/fileCrypto');
const { writeAudit, recordRefusal } = require('../services/audit');
const faira = require('../services/faira');

router.use(requireAuth, (req, res, next) => {
  res.once('finish', () => { if (res.statusCode === 403) recordRefusal(req, 'FAIRA review is for admins'); });
  next();
}, requireRole('admin'));

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const idOf = (req) => { if (!OBJECT_ID.test(req.params.userId)) throw new HttpError(404, 'Not found'); return req.params.userId; };
const MEMBER = { role: { $in: faira.ROLES } };

router.get('/summary', asyncHandler(async (_req, res) => {
  const rows = await User.aggregate([
    { $match: { ...MEMBER, 'fairaMembership.isMember': true } },
    { $group: { _id: '$fairaMembership.status', n: { $sum: 1 } } },
  ]);
  const n = Object.fromEntries(rows.map((r) => [r._id, r.n]));
  const total = rows.reduce((s, r) => s + r.n, 0);
  res.json({ data: {
    total, pending: n.pending || 0, verified: n.verified || 0, rejected: n.rejected || 0,
    expired: n.expired || 0, correction_required: n.correction_required || 0,
  } });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { ...MEMBER, 'fairaMembership.isMember': true };
  if (req.query.status) {
    if (!faira.STATUSES.includes(req.query.status)) return res.json({ data: [], page, limit, total: 0, pages: 0 });
    filter['fairaMembership.status'] = req.query.status;
  }
  if (req.query.role && faira.ROLES.includes(req.query.role)) filter.role = req.query.role;
  if (req.query.q) {
    const q = { $regex: escapeRegex(String(req.query.q).slice(0, 80)), $options: 'i' };
    filter.$or = [{ name: q }, { 'fairaMembership.membershipId': q }];
  }
  const [rows, total] = await Promise.all([
    User.find(filter).select('name role fairaMembership').sort({ 'fairaMembership.submittedAt': -1 }).skip(offset).limit(limit).lean(),
    User.countDocuments(filter),
  ]);
  res.json({
    data: rows.map((u) => ({
      user_id: String(u._id), name: u.name, role: u.role,
      membership_id: u.fairaMembership.membershipId,
      designation: faira.designationLabel(u.fairaMembership) || null,
      board_affiliation: faira.boardLabel(u.fairaMembership) || null,
      state: u.fairaMembership.state || null,
      submitted_at: u.fairaMembership.submittedAt || null,
      status: u.fairaMembership.status,
    })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

async function load(req) {
  const user = await User.findOne({ _id: idOf(req), ...MEMBER }).select('+fairaMembership').lean();
  if (!user || !user.fairaMembership?.isMember) throw new HttpError(404, 'No FAIRA membership found for this account');
  return user;
}

router.get('/:userId', asyncHandler(async (req, res) => {
  const user = await load(req);
  const history = await AuditLog.find({ targetUser: user._id, action: /^faira_/ })
    .sort({ createdAt: -1 }).limit(50).populate('admin', 'name role').lean();
  res.json({ data: {
    user: {
      id: String(user._id), name: user.name, email: user.email, phone: user.phone, role: user.role,
      company_name: user.companyName || null, city: user.city || null, approval_status: user.approvalStatus,
      is_verified: user.isVerified, joined_at: user.createdAt,
    },
    faira: faira.shapePrivate(user.fairaMembership),
    history: history.map((h) => ({
      action: h.action, from: h.previousStatus || null, to: h.newStatus || null, reason: h.reason || null,
      by: h.admin ? { name: h.admin.name, role: h.admin.role } : null, at: h.createdAt,
    })),
  } });
}));

router.get('/:userId/files/:kind', asyncHandler(async (req, res) => {
  const kind = faira.FILE_KINDS[req.params.kind];
  if (!kind) throw new HttpError(404, 'Not found');
  const user = await load(req);
  const file = user.fairaMembership[kind.field];
  if (!file?.fileKey) throw new HttpError(404, 'Not found');
  await writeAudit(req, { targetUser: user._id, action: 'faira_view_document', reason: kind.label });
  await sendDocument(res, file);
}));

/**
 * One status change, applied only if the membership is still in a status it may
 * move from (so two admins acting at once cannot both win).
 */
async function transition(req, res, { from, to, set = {}, unset = {}, action, reason, tellTitle, tellBody, releaseId = false }) {
  const userId = idOf(req);
  const $set = { 'fairaMembership.status': to, 'fairaMembership.reviewedAt': new Date(), ...set };
  const $unset = { ...unset };
  if (releaseId) $unset['fairaMembership.membershipKey'] = '';
  const user = await User.findOneAndUpdate(
    { _id: userId, ...MEMBER, 'fairaMembership.status': { $in: from } },
    { $set, ...(Object.keys($unset).length ? { $unset } : {}) },
    { new: true },
  ).select('name fairaMembership');
  if (!user) {
    const exists = await User.exists({ _id: userId, ...MEMBER, 'fairaMembership.isMember': true });
    if (!exists) throw new HttpError(404, 'No FAIRA membership found for this account');
    throw new HttpError(409, `That membership can only be changed from: ${from.join(' / ')}. Reload — it may have been handled already.`);
  }
  await writeAudit(req, { targetUser: user._id, action, previousStatus: undefined, newStatus: to, reason });
  await faira.tell(user._id, tellTitle, tellBody);
  res.json({ data: faira.shapePrivate(user.fairaMembership) });
}

router.post('/:userId/approve', asyncHandler(async (req, res) => {
  await transition(req, res, {
    from: ['pending'], to: 'verified', action: 'faira_approve',
    set: { 'fairaMembership.verifiedBy': req.user._id, 'fairaMembership.verifiedAt': new Date() },
    unset: { 'fairaMembership.rejectionReason': '', 'fairaMembership.correctionInstructions': '' },
    tellTitle: 'FAIRA membership verified', tellBody: 'Your FAIRA Verified Member badge is now on your public profile.',
  });
}));

router.post('/:userId/reject', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Give the member a reason (at least 5 characters)').max(500) }).parse(req.body);
  await transition(req, res, {
    from: ['pending', 'correction_required'], to: 'rejected', action: 'faira_reject', reason, releaseId: true,
    set: { 'fairaMembership.rejectionReason': reason },
    unset: { 'fairaMembership.correctionInstructions': '', 'fairaMembership.verifiedAt': '', 'fairaMembership.verifiedBy': '' },
    tellTitle: 'FAIRA membership not verified', tellBody: `Reason: ${reason}. You can correct your details and submit again.`,
  });
}));

router.post('/:userId/request-correction', asyncHandler(async (req, res) => {
  const { instructions } = z.object({ instructions: z.string().trim().min(5, 'Say what needs to change (at least 5 characters)').max(500) }).parse(req.body);
  await transition(req, res, {
    from: ['pending'], to: 'correction_required', action: 'faira_request_correction', reason: instructions,
    set: { 'fairaMembership.correctionInstructions': instructions },
    unset: { 'fairaMembership.rejectionReason': '' },
    tellTitle: 'FAIRA membership: correction needed', tellBody: instructions,
  });
}));

router.post('/:userId/expire', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body || {});
  await transition(req, res, {
    from: ['verified'], to: 'expired', action: 'faira_expire', reason, releaseId: true,
    unset: { 'fairaMembership.verifiedAt': '', 'fairaMembership.verifiedBy': '' },
    tellTitle: 'FAIRA membership expired', tellBody: 'Your FAIRA Verified badge has been removed. Submit your current membership details to be verified again.',
  });
}));

module.exports = router;
