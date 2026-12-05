// Verifying one listing: the review screen and every decision taken on it.
// For admins, and for employees on the listings of users assigned to them.
// Mounted at /api/admin/properties; the list and the live-status switches are
// in admin.routes.js.
const router = require('express').Router();
const { z } = require('zod');
const Property = require('../models/Property');
const PropertyImage = require('../models/PropertyImage');
const PropertyDocument = require('../models/PropertyDocument');
const Microsite = require('../models/Microsite');
const User = require('../models/User');
const Lead = require('../models/Lead');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError, nn, objectId } = require('../utils/helpers');
const { assertCanManage, canManage, reviewersFor } = require('../services/staffScope');
const { writeAudit, recordRefusal } = require('../services/audit');
const view = require('../services/propertyView');
const life = require('../services/propertyLifecycle');
const review = require('../services/propertyVerification');
const { shapeDocument } = require('./property-documents.routes');

function logRefusals(req, res, next) {
  res.once('finish', () => { if (res.statusCode === 403) recordRefusal(req, 'not permitted'); });
  next();
}

/** The listing and its lister, if this staff member is in charge of them. */
const load = asyncHandler(async (req, _res, next) => {
  const property = await Property.findById(req.params.id).lean();
  if (!property) throw new HttpError(404, 'Not found');
  const owner = await User.findById(property.user).select('name email phone role companyName approvalStatus status isVerified').lean();
  if (!owner) throw new HttpError(404, 'Owner not found');
  assertCanManage(req.user, owner);
  req.property = property;
  req.owner = owner;
  next();
});

const staff = [requireAuth, logRefusals, requireRole('admin', 'employee'), load];

const documentsOf = (id) => PropertyDocument.find({ property: id }).populate('uploadedBy', 'name').populate('verifiedBy', 'name').sort({ createdAt: -1 }).lean();

const audit = (req, action, extra = {}) => writeAudit(req, {
  targetUser: req.property.user, action,
  ...extra, reason: [`"${req.property.title}"`, extra.reason].filter(Boolean).join(' — ').slice(0, 500),
});

/** Writes only if the listing is still in the state this request looked at. */
async function apply(req, update) {
  const filter = { _id: req.property._id, status: req.property.status };
  const seen = req.property.verification?.contentRevision;
  filter['verification.contentRevision'] = seen === undefined ? null : seen;
  const done = await Property.updateOne(filter, update, { runValidators: true });
  if (!done.matchedCount) throw new HttpError(409, 'This listing changed while you were working. Reload and try again.');
}

router.get('/:id', staff, asyncHandler(async (req, res) => {
  const property = await Property.findById(req.property._id)
    .populate('user', 'name role companyName avatarUrl isVerified')
    .populate('reviewedBy', 'name role')
    .populate('verification.reviewer', 'name role')
    .populate('verification.history.by', 'name')
    .populate('verification.internalNotes.by', 'name')
    .lean();
  const [images, documents, microsite, leadCount, reviewers] = await Promise.all([
    PropertyImage.find({ property: property._id }).sort({ sortOrder: 1, _id: 1 }).lean(),
    documentsOf(property._id),
    Microsite.findOne({ property: property._id }).select('status slug publishedAt updatedAt').lean(),
    Lead.countDocuments({ property: property._id }),
    reviewersFor(req.owner),
  ]);
  const people = await User.find({ _id: { $in: reviewers.map((r) => r._id) } }).select('name role').sort({ name: 1 }).lean();

  // opening private owner details is recorded
  if (property.ownerInfo) await audit(req, 'property_private_view');

  res.set('Cache-Control', 'no-store');
  res.json({
    data: {
      property: { ...view.managerProperty(property), staff: view.staffExtras(property) },
      images: images.map((i) => ({ id: String(i._id), url: i.url, category: i.category || 'gallery', caption: i.caption || '' })),
      documents: documents.map((d) => shapeDocument(d, true)),
      owner: {
        id: String(req.owner._id), name: req.owner.name, email: req.owner.email, phone: req.owner.phone, role: req.owner.role,
        company: req.owner.companyName, kyc_status: req.owner.approvalStatus, account_status: req.owner.status,
      },
      checklist: review.checklistFor(property, req.owner, documents),
      microsite: microsite ? { id: String(microsite._id), slug: microsite.slug, status: microsite.status } : null,
      microsite_state: life.micrositeStateOf(property, microsite),
      lead_count: leadCount,
      reviewers: people.map((p) => ({ id: String(p._id), name: p.name, role: p.role })),
      can_override: req.user.role === 'admin',
    },
  });
}));

/** The verification decision. Approved = live; rejected = sent back to its
 *  lister with the reason. */
router.put('/:id/review', staff, asyncHandler(async (req, res) => {
  const d = z.object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().trim().max(500).optional(),
    override_reason: z.string().trim().max(500).optional(),
    revision: z.number().int().min(0).optional(),
  }).parse(req.body);
  const { property, owner } = req;
  if (d.decision === 'rejected' && !d.reason) throw new HttpError(422, 'Add a reason so the lister knows what to fix');
  if (d.revision !== undefined && d.revision !== (property.verification?.contentRevision || 0)) {
    throw new HttpError(409, 'The lister changed this listing after you opened it. Reload and check it again.');
  }

  const set = { reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: nn(d.reason) };
  const unset = { 'verification.status': 1, 'verification.infoRequest': 1 };
  let overridden = null;
  let documents = [];

  if (d.decision === 'approved') {
    if (!life.NOT_APPROVED.includes(property.status)) throw new HttpError(409, 'This listing is already approved');
    if (owner.approvalStatus !== 'approved') {
      throw new HttpError(409, 'Approve the user\'s account first — an unverified user cannot have a live property');
    }
    documents = await PropertyDocument.find({ property: property._id }).lean();
    const open = review.checklistFor(property, owner, documents).filter((i) => !i.done);
    if (open.length) {
      const wanted = d.override_reason?.length >= 10;
      if (!wanted || req.user.role !== 'admin' || open.some((i) => !i.override)) {
        await audit(req, 'property_approval_refused', { reason: open.map((i) => i.label).join(', ') });
        const how = req.user.role === 'admin' ? ' To approve anyway, give an override reason of at least 10 characters.' : '';
        throw new HttpError(422, `Verification is incomplete: ${open.map((i) => i.label).join('; ')}.${how}`);
      }
      overridden = d.override_reason;
    }
    // approval does not publish: the lister does that (property.routes.js)
    Object.assign(set, {
      status: 'approved',
      'verification.approvedAt': new Date(),
      'verification.checkedLocation': property.verification?.locationStatus === 'verified',
      'verification.checkedDocuments': documents.filter((x) => review.documentState(x) === 'verified').map((x) => x.type),
    });
    if (overridden) set['verification.overrideReason'] = overridden; else unset['verification.overrideReason'] = 1;
    // the public badge is only given on its own when every check was passed
    if (property.verification?.checklist && !overridden) set.isVerified = true;
  } else {
    Object.assign(set, { status: 'rejected', isVerified: false });
    Object.assign(unset, { 'verification.approvedAt': 1, 'verification.checkedDocuments': 1, 'verification.checkedLocation': 1, 'verification.overrideReason': 1 });
  }

  await apply(req, {
    $set: set,
    $unset: unset,
    $push: life.historyPush(req.user, overridden ? 'approved_with_override' : d.decision, { from: property.status, to: set.status, note: d.reason }),
  });
  await audit(req, 'property_review', { previousStatus: property.status, newStatus: set.status, reason: d.reason });
  if (overridden) await audit(req, 'property_approval_override', { reason: overridden });

  await review.tellOwner(property,
    d.decision === 'approved' ? `"${property.title}" is approved: publish it to make it public` : `"${property.title}" was rejected`,
    d.decision === 'approved' ? 'Open the listing status and choose Publish listing.' : d.reason);

  res.json({ message: d.decision === 'approved' ? 'Property approved — the lister can now publish it' : 'Property rejected', data: { status: set.status } });
}));

router.put('/:id/request-info', staff, asyncHandler(async (req, res) => {
  const { message } = z.object({ message: z.string().trim().min(5, 'Say what you need from the lister').max(1000) }).parse(req.body);
  if (req.property.status !== 'pending') throw new HttpError(409, 'Information can only be requested while a listing is under verification');
  await apply(req, {
    $set: { 'verification.status': 'in_review', 'verification.infoRequest': { message, at: new Date(), by: req.user._id } },
    $push: life.historyPush(req.user, 'information_requested', { from: 'pending', to: 'pending', note: message }),
  });
  await audit(req, 'property_info_request', { reason: message });
  await review.tellOwner(req.property, `More information needed: ${req.property.title}`, message);
  res.json({ message: 'The lister has been asked' });
}));

router.put('/:id/assign', staff, asyncHandler(async (req, res) => {
  const { reviewer_id } = z.object({ reviewer_id: objectId('Choose a reviewer').nullable() }).parse(req.body);
  let reviewer = null;
  if (reviewer_id) {
    reviewer = await User.findById(reviewer_id).select('name role status managedPortals assignedUsers').lean();
    if (!reviewer || reviewer.status !== 'active' || !canManage(reviewer, req.owner)) {
      throw new HttpError(422, 'That person cannot review this lister\'s properties');
    }
  }
  const starts = reviewer && req.property.status === 'pending';
  const update = reviewer
    ? { $set: { 'verification.reviewer': reviewer._id, 'verification.assignedAt': new Date(), ...(starts ? { 'verification.status': 'in_review' } : {}) } }
    : { $unset: { 'verification.reviewer': 1, 'verification.assignedAt': 1 } };
  update.$push = life.historyPush(req.user, reviewer ? 'reviewer_assigned' : 'reviewer_removed');
  await apply(req, update);
  await audit(req, 'property_reviewer_assign', { reason: reviewer ? reviewer.name : 'removed' });
  res.json({ message: reviewer ? `Assigned to ${reviewer.name}` : 'Reviewer removed' });
}));

const checkValue = z.enum(['pending', 'verified', 'failed']);

router.put('/:id/checks', staff, asyncHandler(async (req, res) => {
  const d = z.object({ location_status: checkValue.optional(), legal_status: checkValue.optional(), ownership_status: checkValue.optional() }).parse(req.body);
  const names = { location_status: 'locationStatus', legal_status: 'legalStatus', ownership_status: 'ownershipStatus' };
  const chosen = Object.entries(d).filter(([, v]) => v);
  if (!chosen.length) throw new HttpError(422, 'Nothing to record');
  const set = Object.fromEntries(chosen.map(([k, v]) => [`verification.${names[k]}`, v]));
  if (req.property.status === 'pending') set['verification.status'] = 'in_review';
  const summary = chosen.map(([k, v]) => `${k.replace('_status', '')}: ${v}`).join(', ');
  await apply(req, { $set: set, $push: life.historyPush(req.user, 'check_recorded', { note: summary }) });
  await audit(req, 'property_check', { reason: summary });
  res.json({ message: 'Recorded' });
}));

router.put('/:id/documents/:docId', staff, asyncHandler(async (req, res) => {
  const d = z.object({
    status: z.enum(['under_review', 'verified', 'rejected']),
    remarks: z.string().trim().max(500).optional(),
    note: z.string().trim().max(500).optional(),
    expires_on: z.coerce.date().nullable().optional(),
  }).parse(req.body);
  if (d.status === 'rejected' && !d.note) throw new HttpError(422, 'Tell the lister why the document was rejected');
  const doc = await PropertyDocument.findOne({ _id: req.params.docId, property: req.property._id }).lean();
  if (!doc) throw new HttpError(404, 'Document not found');

  const verified = d.status === 'verified';
  await PropertyDocument.updateOne({ _id: doc._id }, {
    status: d.status,
    remarks: d.remarks,
    ownerNote: d.status === 'rejected' ? d.note : null,
    verifiedBy: verified ? req.user._id : null,
    verifiedAt: verified ? new Date() : null,
    ...(d.expires_on !== undefined ? { expiresOn: d.expires_on } : {}),
  });
  const label = review.DOC_LABEL[doc.type];
  await Property.updateOne({ _id: req.property._id }, {
    $push: life.historyPush(req.user, `document_${d.status}`, { note: d.status === 'rejected' ? `${label}: ${d.note}` : label }),
    ...(req.property.status === 'pending' ? { $set: { 'verification.status': 'in_review' } } : {}),
  });
  await audit(req, 'property_document_review', { previousStatus: doc.status, newStatus: d.status, reason: label });
  if (d.status === 'rejected') await review.tellOwner(req.property, `A document needs attention: ${req.property.title}`, `${label}: ${d.note}`);
  res.json({ message: 'Document updated' });
}));

router.post('/:id/notes', staff, asyncHandler(async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(1, 'Write the note').max(1000) }).parse(req.body);
  await Property.updateOne({ _id: req.property._id }, {
    $push: { 'verification.internalNotes': { $each: [{ text, by: req.user._id, at: new Date() }], $slice: -100 } },
  }, { timestamps: false });
  await audit(req, 'property_note');
  res.status(201).json({ message: 'Note added' });
}));

/** Takes a decided listing back into review (and off the public site). */
router.put('/:id/reopen', staff, asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Say why it is being reopened').max(500) }).parse(req.body);
  if (req.property.status === 'pending') throw new HttpError(409, 'This listing is already under verification');
  await apply(req, {
    $set: { status: 'pending', reviewedBy: null, reviewedAt: null, reviewNote: null, isVerified: false, 'verification.status': 'in_review' },
    $unset: { 'verification.approvedAt': 1, 'verification.checkedDocuments': 1, 'verification.checkedLocation': 1 },
    $push: life.historyPush(req.user, 'reopened', { from: req.property.status, to: 'pending' }),
  });
  await audit(req, 'property_reopen', { previousStatus: req.property.status, newStatus: 'pending', reason });
  await review.tellOwner(req.property, `"${req.property.title}" is being reviewed again`, 'It is not public until the review is finished.');
  res.json({ message: 'Reopened for review' });
}));

module.exports = router;
