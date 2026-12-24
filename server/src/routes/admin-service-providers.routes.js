// Staff review of service providers: the queue, who is reviewing what, the
// identity and qualification decisions, and the final result. Mounted inside
// admin.routes.js, so a signed-in admin or employee is already required.
// An employee only ever reaches the providers assigned to them.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const ServiceProviderProfile = require('../models/ServiceProviderProfile');
const ServiceProviderDocument = require('../models/ServiceProviderDocument');
const provider = require('../services/serviceProvider');
const divisions = require('../services/servicesPlatform/divisions');
const { getRule, qualificationRequired, RULES } = require('../config/serviceCategoryRules');
const { managedUserIds, assertCanManageId, canManage, reviewersFor } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { asyncHandler, nn, paginate, HttpError, escapeRegex } = require('../utils/helpers');
const { sendDocument, maskValue } = require('../utils/fileCrypto');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const OPEN = ['submitted', 'under_review', 'resubmission_required', 'active'];

/** The tabs of the review queue, as filters on the profile. */
const VIEWS = {
  all: {},
  draft: { lifecycleStatus: 'draft' },
  submitted: { lifecycleStatus: 'submitted', assignedReviewer: null },
  assigned: { lifecycleStatus: 'submitted', assignedReviewer: { $ne: null } },
  under_review: { lifecycleStatus: 'under_review' },
  resubmission_required: { lifecycleStatus: 'resubmission_required' },
  approved: { lifecycleStatus: 'active' },
  rejected: { lifecycleStatus: 'rejected' },
};

const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 100) : '');

router.get('/service-applications', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  // only the applications of users assigned to this staff member
  const scope = await managedUserIds(req.user, 'service');
  const and = [{ user: { $in: scope } }];

  const q = text(req.query.q);
  if (q) {
    const match = { $regex: escapeRegex(q), $options: 'i' };
    const users = await User.find({ _id: { $in: scope }, $or: [{ name: match }, { email: match }, { phone: match }] }).distinct('_id');
    and.push({ $or: [{ user: { $in: users } }, { legalEntityName: match }, { tradeName: match }] });
  }
  if (RULES[text(req.query.category)]) and.push({ category: text(req.query.category) });
  if (req.query.reviewer === 'me') and.push({ assignedReviewer: req.user._id });
  if (req.query.reviewer === 'none') and.push({ assignedReviewer: null });
  if (req.query.priority === 'high') and.push({ priority: 'high' });
  if (req.query.priority === 'normal') and.push({ priority: { $ne: 'high' } });

  const view = VIEWS[req.query.view] || (text(req.query.status) ? { lifecycleStatus: text(req.query.status) } : {});
  const filter = { $and: [...and, view] };

  const [rows, total, counts] = await Promise.all([
    ServiceProviderProfile.find(filter).populate('user', 'name email phone status approvalStatus createdAt').populate('assignedReviewer', 'name')
      .sort({ updatedAt: -1 }).skip(offset).limit(limit).lean(),
    ServiceProviderProfile.countDocuments(filter),
    Promise.all(Object.entries(VIEWS).map(async ([key, f]) => [key, await ServiceProviderProfile.countDocuments({ $and: [...and, f] })])),
  ]);

  res.json({
    data: rows.filter((p) => p.user).map((p) => ({
      id: String(p._id),
      userId: String(p.user._id),
      name: p.user.name,
      email: p.user.email,
      phone: p.user.phone,
      userStatus: p.user.status,
      approvalStatus: p.user.approvalStatus,
      category: p.category,
      categoryLabel: getRule(p.category)?.label || p.category,
      entityType: p.entityType,
      legalEntityName: p.legalEntityName,
      lifecycleStatus: p.lifecycleStatus,
      identityStatus: p.identityStatus,
      qualificationStatus: p.qualificationStatus,
      qualificationRequirement: provider.requirementOf(p.category),
      qualificationApplicable: provider.qualificationApplies(p.category),
      reviewer: p.assignedReviewer ? { id: String(p.assignedReviewer._id), name: p.assignedReviewer.name } : null,
      priority: p.priority || 'normal',
      submittedAt: p.submittedAt,
      createdAt: p.createdAt,
    })),
    meta: { page, limit, total },
    counts: Object.fromEntries(counts),
  });
}));

/* ------------------------------------------------------------- one provider */

/** Authorizes by the provider's id, then loads the application. */
async function application(req) {
  const target = await assertCanManageId(req.user, req.params.id, 'role');
  if (target.role !== 'service') throw new HttpError(404, 'Application not found');
  const profile = await ServiceProviderProfile.findOne({ user: req.params.id });
  if (!profile) throw new HttpError(404, 'Service provider application not found');
  return profile;
}

function shapeDocument(doc, category) {
  const obj = { ...doc };
  obj.id = String(obj._id);
  delete obj._id; delete obj.__v; delete obj.fileKey; delete obj.iv; delete obj.authTag;
  obj.idNumber = maskValue(obj.idNumber); // full value only via /service-documents/:id/reveal
  obj.reviewedBy = doc.reviewedBy?.name || null;
  obj.track = provider.trackOf(doc.type, category);
  return obj;
}

/** What still stands between this application and approval. */
function blockers(profile) {
  const out = [];
  if (!profile.category) out.push('The provider has not chosen a category');
  if (!OPEN.includes(profile.lifecycleStatus)) out.push(profile.lifecycleStatus === 'rejected' ? 'The application is rejected' : 'The application has not been submitted');
  if (profile.identityStatus !== 'verified') out.push('Identity must be verified');
  if (qualificationRequired(profile.category) && profile.qualificationStatus !== 'verified') out.push(`${getRule(profile.category).label}: qualification must be verified`);
  return out;
}

router.get('/service-applications/:id', asyncHandler(async (req, res) => {
  const profile = await application(req);
  const [user, documents, history] = await Promise.all([
    User.findById(req.params.id).select('name email phone status approvalStatus isVerified createdAt').lean(),
    provider.documentsOf(req.params.id),
    AuditLog.find({ targetUser: req.params.id }).populate('admin', 'name').sort({ createdAt: -1 }).limit(80).lean(),
  ]);
  await User.populate(documents, { path: 'reviewedBy', select: 'name' });
  const reviewer = profile.assignedReviewer ? await User.findById(profile.assignedReviewer).select('name').lean() : null;
  const mine = reviewer && String(reviewer._id) === String(req.user._id);
  const lockedBy = reviewer && !mine && req.user.role !== 'admin' ? reviewer.name : null;

  res.json({
    data: {
      profile: { ...profile.toObject(), id: String(profile._id), assignedReviewer: undefined },
      categoryRule: getRule(profile.category),
      user: { ...user, id: String(user._id), verified: provider.isVerified(user, profile) },
      documents: documents.map((d) => shapeDocument(d, profile.category)),
      review: {
        reviewer: reviewer ? { id: String(reviewer._id), name: reviewer.name } : null,
        mine: !!mine,
        assignedAt: profile.assignedAt || null,
        priority: profile.priority || 'normal',
        lockedBy,
        qualificationRequirement: provider.requirementOf(profile.category),
        blockers: blockers(profile),
        missingRequired: provider.missingRequired(documents, profile.category),
      },
      history: history.map((h) => ({
        id: String(h._id), action: h.action, previousStatus: h.previousStatus, newStatus: h.newStatus,
        reason: h.reason, adminName: h.admin?.name, createdAt: h.createdAt,
      })),
    },
  });
}));

/* -------------------------------------------------------------- assignment */

const adminOnly = (req) => { if (req.user.role !== 'admin') throw new HttpError(403, 'Only an administrator can do this'); };

router.get('/service-applications/:id/reviewers', asyncHandler(async (req, res) => {
  adminOnly(req);
  await application(req);
  const target = await User.findById(req.params.id).select('role').lean();
  const ids = await reviewersFor(target);
  const staff = await User.find({ _id: { $in: ids } }).select('name role').sort({ name: 1 }).lean();
  res.json({ data: staff.map((s) => ({ id: String(s._id), name: s.name, role: s.role })) });
}));

router.put('/service-applications/:id/assign', asyncHandler(async (req, res) => {
  adminOnly(req);
  const d = z.object({ reviewer_id: z.string().max(24).nullable().optional(), priority: z.enum(['normal', 'high']).optional() }).parse(req.body);
  const profile = await application(req);
  const target = await User.findById(req.params.id).select('role name').lean();

  if (d.priority && d.priority !== (profile.priority || 'normal')) {
    await writeAudit(req, { targetUser: target._id, action: 'service_priority', previousStatus: profile.priority || 'normal', newStatus: d.priority });
    profile.priority = d.priority;
  }
  if (d.reviewer_id !== undefined) {
    let reviewer = null;
    if (d.reviewer_id) {
      reviewer = isId(d.reviewer_id) ? await User.findById(d.reviewer_id).select('name role status managedPortals assignedUsers').lean() : null;
      if (!reviewer || reviewer.status !== 'active' || !canManage(reviewer, target)) throw new HttpError(422, 'That person is not in charge of this provider');
    }
    const before = profile.assignedReviewer ? await User.findById(profile.assignedReviewer).select('name').lean() : null;
    profile.assignedReviewer = reviewer?._id;
    profile.assignedAt = reviewer ? new Date() : undefined;
    await writeAudit(req, { targetUser: target._id, action: reviewer ? 'service_assigned' : 'service_unassigned', previousStatus: before?.name, newStatus: reviewer?.name });
    if (reviewer && String(reviewer._id) !== String(req.user._id)) {
      await Notification.create({ user: reviewer._id, kind: 'system', title: `Review assigned: ${target.name}`.slice(0, 200), link: `/dashboard/admin/service-providers/${target._id}` });
    }
  }
  await profile.save();
  res.json({ message: 'Assignment saved' });
}));

/** Makes the signed-in staff member the reviewer unless someone else is. The
 *  update is conditional, so two people cannot both take an application. An
 *  administrator may act without taking it over. */
async function ensureReviewer(req, profile) {
  const current = profile.assignedReviewer;
  if (current && String(current) !== String(req.user._id)) {
    if (req.user.role === 'admin') return;
    const other = await User.findById(current).select('name').lean();
    throw new HttpError(409, `${other?.name || 'Another reviewer'} is reviewing this application`);
  }
  if (current) return;
  const now = new Date();
  const claimed = await ServiceProviderProfile.updateOne({ _id: profile._id, assignedReviewer: null }, { assignedReviewer: req.user._id, assignedAt: now });
  if (!claimed.modifiedCount) throw new HttpError(409, 'Someone else has just taken this application');
  profile.assignedReviewer = req.user._id;
  profile.assignedAt = now;
  await writeAudit(req, { targetUser: profile.user, action: 'service_claimed', newStatus: req.user.name });
}

function assertOpen(profile) {
  // a home-only provider's application is the home division's, not the professional one
  const homeOpen = ['submitted', 'active'].includes(profile.homeStatus) && divisions.divisionsOf(profile).includes('home');
  if (profile.lifecycleStatus === 'draft' && !homeOpen) throw new HttpError(409, 'The provider has not submitted this application yet');
  if (profile.lifecycleStatus === 'rejected') throw new HttpError(409, 'This application is rejected. Reopen it first.');
}

const startReview = (profile) => { if (profile.lifecycleStatus === 'submitted') profile.lifecycleStatus = 'under_review'; };

router.post('/service-applications/:id/claim', asyncHandler(async (req, res) => {
  const profile = await application(req);
  assertOpen(profile);
  if (profile.assignedReviewer && String(profile.assignedReviewer) !== String(req.user._id)) {
    throw new HttpError(409, 'This application already has a reviewer');
  }
  await ensureReviewer(req, profile);
  res.json({ message: 'The application is yours to review' });
}));

router.post('/service-applications/:id/release', asyncHandler(async (req, res) => {
  const profile = await application(req);
  if (!profile.assignedReviewer) return res.json({ message: 'No reviewer to release' });
  if (String(profile.assignedReviewer) !== String(req.user._id)) adminOnly(req);
  await ServiceProviderProfile.updateOne({ _id: profile._id }, { $unset: { assignedReviewer: 1, assignedAt: 1 } });
  await writeAudit(req, { targetUser: profile.user, action: 'service_unassigned', previousStatus: req.user.name });
  return res.json({ message: 'Released' });
}));

router.post('/service-applications/:id/start', asyncHandler(async (req, res) => {
  const profile = await application(req);
  if (profile.lifecycleStatus !== 'submitted') throw new HttpError(409, 'Only a submitted application can be started');
  await ensureReviewer(req, profile);
  startReview(profile);
  await profile.save();
  await writeAudit(req, { targetUser: profile.user, action: 'service_review_started', previousStatus: 'submitted', newStatus: 'under_review' });
  res.json({ message: 'Review started' });
}));

/* --------------------------------------------------------------- decisions */

const LABEL = { identity: 'Identity', qualification: 'Qualification' };
const decisionBody = z.object({ decision: z.enum(['verified', 'rejected', 'under_review']), reason: z.string().trim().max(500).optional() });

function assertTrackApplies(profile, track) {
  if (track === 'qualification' && !provider.qualificationApplies(profile.category)) {
    throw new HttpError(409, `${getRule(profile.category)?.label || 'This category'} has no qualification to review`);
  }
}

const stampOn = (req, status, note) => ({ status, reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: nn(note) });

async function announce(profile, track, decision, reason, withdrawn) {
  const word = { verified: 'verified', rejected: 'rejected', under_review: 'is under review' }[decision];
  const effect = withdrawn ? ' Your approval is paused until this is resolved.' : '';
  await provider.tell(profile.user, `${LABEL[track]} verification ${word}`, `${reason || ''}${effect}`.trim() || undefined);
}

async function reviewTrack(req, res, track) {
  const { decision, reason } = decisionBody.parse(req.body);
  const profile = await application(req);
  assertOpen(profile);
  assertTrackApplies(profile, track);
  if (decision === 'rejected' && !reason) throw new HttpError(422, 'Add a reason so the provider knows what to fix');

  const docs = await provider.documentsOf(profile.user);
  const current = provider.currentIn(docs, track, profile.category);
  if (decision === 'verified') {
    if (!current.length) throw new HttpError(422, 'Nothing has been uploaded for this check');
    if (track === 'qualification' && provider.missingRequired(docs, profile.category).length) throw new HttpError(422, 'A required document is missing or rejected');
    if (provider.deciding(docs, track, profile.category).some((d) => d.status === 'rejected')) {
      throw new HttpError(422, 'A rejected document is still the current one. Wait for a replacement, or change that document\'s decision.');
    }
  }
  await ensureReviewer(req, profile);

  if (decision !== 'under_review') {
    let targets = current.filter((d) => d.status !== 'rejected');
    // rejecting leaves already-checked files alone unless the check itself is being revoked
    if (decision === 'rejected' && targets.some((d) => d.status !== 'verified')) targets = targets.filter((d) => d.status !== 'verified');
    await ServiceProviderDocument.updateMany({ _id: { $in: targets.map((d) => d._id) } }, stampOn(req, decision, reason));
  }

  const field = provider.TRACK_FIELD[track];
  const previousStatus = profile[field];
  startReview(profile);
  const { withdrawn } = await provider.settleTrack(profile, track, decision);

  await writeAudit(req, { targetUser: profile.user, action: `service_${track}_review`, previousStatus, newStatus: decision, reason });
  await announce(profile, track, decision, reason, withdrawn);
  res.json({ message: `${LABEL[track]} verification updated`, data: { [field]: profile[field], lifecycleStatus: profile.lifecycleStatus } });
}

router.put('/service-applications/:id/identity', asyncHandler((req, res) => reviewTrack(req, res, 'identity')));
router.put('/service-applications/:id/qualification', asyncHandler((req, res) => reviewTrack(req, res, 'qualification')));

router.put('/service-applications/:id/approve', asyncHandler(async (req, res) => {
  const profile = await application(req);
  const blocking = blockers(profile);
  if (blocking.length) throw new HttpError(422, blocking.join('. '));
  if (profile.lifecycleStatus === 'active') throw new HttpError(409, 'Already approved');
  await ensureReviewer(req, profile);

  const previousStatus = profile.lifecycleStatus;
  profile.lifecycleStatus = 'active';
  profile.activatedAt = new Date();
  profile.rejectionReason = undefined;
  await profile.save();
  await User.findByIdAndUpdate(profile.user, { approvalStatus: 'approved', approvedBy: req.user._id, approvedAt: new Date(), approvalNote: null, isVerified: true });

  await writeAudit(req, { targetUser: profile.user, action: 'service_provider_approve', previousStatus, newStatus: 'active' });
  await Notification.create({ user: profile.user, kind: 'system', title: 'Your service provider account is approved', body: 'Verification approved. You can publish your services now.', link: '/dashboard' });
  res.json({ message: 'Service provider approved' });
}));

const reasonBody = z.object({ reason: z.string().trim().min(3, 'Add a reason').max(500) });

router.put('/service-applications/:id/reject', asyncHandler(async (req, res) => {
  const { reason } = reasonBody.parse(req.body);
  const profile = await application(req);
  assertOpen(profile);
  await ensureReviewer(req, profile);

  const previousStatus = profile.lifecycleStatus;
  profile.lifecycleStatus = 'rejected';
  profile.rejectionReason = reason;
  await profile.save();
  await User.findByIdAndUpdate(profile.user, { approvalStatus: 'rejected', approvedBy: req.user._id, approvedAt: new Date(), approvalNote: reason, isVerified: false });

  await writeAudit(req, { targetUser: profile.user, action: 'service_provider_reject', previousStatus, newStatus: 'rejected', reason });
  await provider.tell(profile.user, 'Your service provider application was not approved', reason);
  res.json({ message: 'Application rejected' });
}));

router.put('/service-applications/:id/reopen', asyncHandler(async (req, res) => {
  const profile = await application(req);
  if (profile.lifecycleStatus !== 'rejected') throw new HttpError(409, 'Only a rejected application can be reopened');
  profile.lifecycleStatus = 'resubmission_required';
  await profile.save();
  await User.findByIdAndUpdate(profile.user, { approvalStatus: 'pending', approvalNote: null });
  await writeAudit(req, { targetUser: profile.user, action: 'service_provider_reopen', previousStatus: 'rejected', newStatus: 'resubmission_required' });
  await provider.tell(profile.user, 'Your application is open again', 'Update your details and documents, then submit it.');
  res.json({ message: 'Application reopened' });
}));

/* --------------------------------------------------------------- documents */

/** A document, once this staff member is allowed to act on its provider. */
async function staffDocument(req) {
  const doc = isId(req.params.id) ? await ServiceProviderDocument.findById(req.params.id).lean() : null;
  if (!doc) throw new HttpError(404, 'Document not found');
  await assertCanManageId(req.user, doc.provider, 'role');
  return doc;
}

router.put('/service-documents/:id/review', asyncHandler(async (req, res) => {
  const { decision, reason } = z.object({ decision: z.enum(['verified', 'rejected']), reason: z.string().trim().max(500).optional() }).parse(req.body);
  const doc = await staffDocument(req);
  const profile = await ServiceProviderProfile.findOne({ user: doc.provider });
  if (!profile) throw new HttpError(404, 'Service provider application not found');
  assertOpen(profile);
  const track = provider.trackOf(doc.type, profile.category);
  assertTrackApplies(profile, track);
  if (decision === 'rejected' && !reason) throw new HttpError(422, 'Add a reason so the provider knows what to fix');
  const before = await provider.documentsOf(doc.provider);
  if (!before.some((d) => d.current && String(d._id) === String(doc._id))) throw new HttpError(409, 'A newer upload has replaced this document');
  await ensureReviewer(req, profile);

  await ServiceProviderDocument.updateOne({ _id: doc._id }, stampOn(req, decision, reason));
  const docs = await provider.documentsOf(doc.provider);
  const field = provider.TRACK_FIELD[track];
  const next = provider.derivedStatus(docs, track, profile.category);
  startReview(profile);
  let withdrawn = false;
  // a part-checked renewal does not undo an approved provider's standing
  if (next !== profile[field] && !(next === 'under_review' && profile.lifecycleStatus === 'active')) {
    ({ withdrawn } = await provider.settleTrack(profile, track, next));
  } else {
    await profile.save();
  }

  await writeAudit(req, { targetUser: doc.provider, action: 'service_document_review', previousStatus: doc.status, newStatus: decision, reason: `${doc.type}${reason ? `: ${reason}` : ''}` });
  const name = doc.type.replace(/_/g, ' ');
  await provider.tell(doc.provider, `Document ${decision}: ${name}`, `${reason || ''}${withdrawn ? ' Your approval is paused until this is resolved.' : ''}`.trim() || undefined);
  res.json({ message: `Document ${decision}`, data: { [field]: profile[field], lifecycleStatus: profile.lifecycleStatus } });
}));

router.get('/service-documents/:id/file', asyncHandler(async (req, res) => {
  const doc = await staffDocument(req);
  await writeAudit(req, { targetUser: doc.provider, action: 'document_view', reason: doc.type });
  await sendDocument(res, doc);
}));

router.get('/service-documents/:id/reveal', asyncHandler(async (req, res) => {
  const doc = await staffDocument(req);
  await writeAudit(req, { targetUser: doc.provider, action: 'document_reveal', reason: doc.type });
  res.json({ data: { idNumber: doc.idNumber || null } });
}));

module.exports = router;
