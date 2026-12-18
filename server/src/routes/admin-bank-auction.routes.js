// /api/admin/bank-auctions: verification and publication. Administrators only.
// Publication is a consequence of approval, never a way around it: nothing here
// publishes a listing that is not APPROVED.
const router = require('express').Router();
const { z } = require('zod');
const {
  BankAuctionProperty, BankOfficialVerification, AuctionDocument, AdminVerificationLog, AUCTION,
} = require('../models/BankAuction');
const User = require('../models/User');
const { requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { sendDocument } = require('../utils/fileCrypto');
const { writeAudit } = require('../services/audit');
const subscription = require('../services/subscription');
const input = require('../services/bankAuction/input');
const view = require('../services/bankAuction/view');
const wf = require('../services/bankAuction/workflow');
const { applyDates } = require('../services/bankAuction/lifecycle');

router.use(requireRole('admin'));
router.use('/imports', require('./admin-bank-auction-import.routes')); // before '/:id', which would take 'imports' for an id

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
async function load(req, select = '') {
  const l = isId(req.params.id) ? await BankAuctionProperty.findById(req.params.id).select(select) : null;
  if (!l) throw new HttpError(404, 'Listing not found');
  return l;
}
const stamp = (req) => ({ reviewedBy: req.user._id, reviewedAt: new Date() });
const submitted = (l) => !!l.submittedAt;

const CHECKLIST = [
  ['submitterIdentity', 'Submitter identity checked'],
  ['bankDetails', 'Bank and branch details checked'],
  ['bankOfficialAuthorization', 'Bank official authorization checked (bank officials only)'],
  ['auctionReference', 'Auction reference number matches the notice'],
  ['auctionNotice', 'Official auction notice checked'],
  ['auctionDates', 'Auction dates and deadlines match the notice'],
  ['reservePrice', 'Reserve price matches the notice'],
  ['emdAmount', 'EMD amount matches the notice'],
  ['propertyInformation', 'Property information checked'],
  ['location', 'Location checked'],
  ['possession', 'Possession details checked'],
  ['supportingDocuments', 'Supporting documents checked'],
  ['officialUrl', 'Official auction website address checked'],
];

/* ---------------------------------------------------------------- overview */

router.get('/overview', asyncHandler(async (_req, res) => {
  const c = (f) => BankAuctionProperty.countDocuments(f);
  const [total, pending, underReview, correction, approved, rejected, published, suspended, upcoming, live, completed, expired, cancelled, officialsPending] = await Promise.all([
    c({ submittedAt: { $exists: true } }), c({ verificationStatus: 'PENDING', submittedAt: { $exists: true } }), c({ verificationStatus: 'UNDER_REVIEW' }),
    c({ verificationStatus: 'CORRECTION_REQUIRED' }), c({ verificationStatus: 'APPROVED' }), c({ verificationStatus: 'REJECTED' }),
    c({ publicationStatus: 'PUBLISHED' }), c({ publicationStatus: 'SUSPENDED' }),
    ...AUCTION.slice(0, 5).map((s) => c({ verificationStatus: 'APPROVED', auctionStatus: s })),
    BankOfficialVerification.countDocuments({ status: 'PENDING' }),
  ]);
  res.json({ data: { total, pending, underReview, correction, approved, rejected, published, suspended, upcoming, live, completed, expired, cancelled, officialsPending } });
}));

/** Every decision on every listing, newest first: the verification history. */
router.get('/history', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const [rows, total] = await Promise.all([
    AdminVerificationLog.find({}).populate('actor', 'name role').populate('listing', 'property.title bank.name').sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
    AdminVerificationLog.countDocuments({}),
  ]);
  res.json({
    data: rows.map((h) => ({ id: String(h._id), listingId: h.listing ? String(h.listing._id) : null, title: h.listing?.property?.title || 'Deleted listing', bank: h.listing?.bank?.name || null, action: h.action, from: h.fromStatus || null, to: h.toStatus || null, note: h.note || null, actor: h.actor ? { name: h.actor.name, role: h.actor.role } : null, at: h.createdAt })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

/* -------------------------------------------------------------------- list */

const TABS = {
  pending: { verificationStatus: 'PENDING', submittedAt: { $exists: true } },
  under_review: { verificationStatus: 'UNDER_REVIEW' },
  correction: { verificationStatus: 'CORRECTION_REQUIRED' },
  approved: { verificationStatus: 'APPROVED' },
  rejected: { verificationStatus: 'REJECTED' },
  published: { publicationStatus: 'PUBLISHED' },
  suspended: { publicationStatus: 'SUSPENDED' },
  upcoming: { verificationStatus: 'APPROVED', auctionStatus: 'UPCOMING' },
  live: { verificationStatus: 'APPROVED', auctionStatus: 'LIVE' },
  completed: { verificationStatus: 'APPROVED', auctionStatus: 'COMPLETED' },
  expired: { verificationStatus: 'APPROVED', auctionStatus: 'EXPIRED' },
  cancelled: { verificationStatus: 'APPROVED', auctionStatus: 'CANCELLED' },
  all: { submittedAt: { $exists: true } },
};

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const tab = String(req.query.tab || 'all');
  let filter;
  if (tab === 'bank_official') {
    const ids = await BankOfficialVerification.find({ status: 'PENDING' }).distinct('listing');
    filter = { _id: { $in: ids } };
  } else if (TABS[tab]) filter = { ...TABS[tab] };
  else throw new HttpError(400, 'Unknown tab');
  if (req.query.imported === '1') filter['importMeta.batch'] = { $exists: true };
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ 'property.title': re }, { 'auction.referenceNumber': re }, { 'bank.name': re }, { 'property.city': re }];
  }
  const [rows, total] = await Promise.all([
    BankAuctionProperty.find(filter).populate('submittedBy', 'name email').sort({ submittedAt: 1, updatedAt: -1 }).skip(offset).limit(limit).lean(),
    BankAuctionProperty.countDocuments(filter),
  ]);
  res.json({ data: rows.map((l) => ({ ...view.summaryView(l), submittedBy: l.submittedBy ? { id: String(l.submittedBy._id), name: l.submittedBy.name } : null })), page, limit, total, pages: Math.ceil(total / limit) });
}));

/* ------------------------------------------------------------------ detail */

router.get('/:id', asyncHandler(async (req, res) => {
  const l = await load(req, '+approvedSnapshot');
  const [docs, official, twins, history] = await Promise.all([
    AuctionDocument.find({ listing: l._id }).sort({ kind: 1, version: -1 }).lean(),
    BankOfficialVerification.findOne({ listing: l._id }).lean(),
    l.dedupeKey ? BankAuctionProperty.find({ dedupeKey: l.dedupeKey, _id: { $ne: l._id } }).select('property.title verificationStatus submittedAt').lean() : [],
    AdminVerificationLog.find({ listing: l._id }).populate('actor', 'name role').sort({ createdAt: -1 }).limit(200).lean(),
  ]);
  const populated = await BankAuctionProperty.populate(l, { path: 'submittedBy', select: 'name email phone role' });
  res.json({
    data: view.adminView(populated.toObject(), docs.filter((d) => d.current), {
      allDocuments: docs.map(view.documentView),
      bankOfficial: official ? { id: String(official._id), status: official.status, designation: official.designation, officialEmail: official.officialEmail, officialMobile: official.officialMobile, employeeId: official.employeeId, verifiedAt: official.verifiedAt || null, note: official.note || null } : null,
      possibleDuplicates: twins.map((t) => ({ id: String(t._id), title: t.property?.title, verificationStatus: t.verificationStatus })),
      approvedSnapshot: l.approvedSnapshot || null,
      checklistItems: CHECKLIST.map(([key, label]) => ({ key, label })),
      history: history.map((h) => ({ id: String(h._id), action: h.action, from: h.fromStatus || null, to: h.toStatus || null, note: h.note || null, changes: h.changes || null, actor: h.actor ? { name: h.actor.name, role: h.actor.role } : null, at: h.createdAt })),
    }),
  });
}));

router.get('/:id/history', asyncHandler(async (req, res) => {
  const l = await load(req);
  const rows = await AdminVerificationLog.find({ listing: l._id }).populate('actor', 'name role').sort({ createdAt: -1 }).limit(500).lean();
  res.json({ data: rows.map((h) => ({ action: h.action, from: h.fromStatus || null, to: h.toStatus || null, note: h.note || null, changes: h.changes || null, actor: h.actor ? { name: h.actor.name, role: h.actor.role } : null, at: h.createdAt })) });
}));

router.get('/:id/documents/:docId/file', asyncHandler(async (req, res) => {
  const l = await load(req);
  const doc = isId(req.params.docId) ? await AuctionDocument.findOne({ _id: req.params.docId, listing: l._id }).lean() : null;
  if (!doc) throw new HttpError(404, 'Document not found');
  await wf.logAction(l, req.user, 'DOCUMENT_VIEWED', { note: `${doc.kind} v${doc.version}` });
  await writeAudit(req, { targetUser: l.submittedBy, action: 'bank_auction_document_view', reason: `${doc.kind} of "${l.property?.title}"` });
  await sendDocument(res, doc);
}));

/* ----------------------------------------------------------------- decisions */

router.post('/:id/start-review', asyncHandler(async (req, res) => {
  const l = await load(req);
  if (l.verificationStatus !== 'PENDING' || !submitted(l)) throw new HttpError(409, 'Only a submitted listing that is waiting can be taken for review.');
  l.verificationStatus = 'UNDER_REVIEW';
  Object.assign(l, { reviewedBy: req.user._id });
  await l.save();
  await wf.logAction(l, req.user, 'REVIEW_STARTED', { from: 'PENDING', to: 'UNDER_REVIEW' });
  res.json({ message: 'Review started', data: { verificationStatus: l.verificationStatus } });
}));

const approveBody = z.object({
  publish: z.boolean().default(true),
  notes: z.string().trim().max(1000).optional(),
  checklist: z.record(z.boolean()).default({}),
  publicDocumentIds: z.array(z.string()).max(10).default([]),
  showInspectionContact: z.boolean().default(false),
});

router.post('/:id/approve', asyncHandler(async (req, res) => {
  const d = approveBody.parse(req.body || {});
  const l = await load(req);
  if (!submitted(l) || !['PENDING', 'UNDER_REVIEW'].includes(l.verificationStatus)) throw new HttpError(409, 'Only a submitted listing that is waiting for a decision can be approved.');
  const docs = await AuctionDocument.find({ listing: l._id, current: true }).lean();
  const missing = input.missingForSubmission(l.toObject(), docs.map((x) => x.kind));
  if (missing.length) throw new HttpError(422, `This listing is incomplete: ${missing[0].message}`);

  const official = l.submitter?.type === 'BANK_OFFICIAL';
  if (official) {
    const record = await BankOfficialVerification.findOne({ listing: l._id }).lean();
    if (!record || record.status !== 'VERIFIED') throw new HttpError(409, 'Verify the bank official\'s identity and authorization before approving their listing.');
  }
  const open = CHECKLIST.filter(([key]) => key !== 'bankOfficialAuthorization' || official).filter(([key]) => d.checklist[key] !== true);
  if (open.length) throw new HttpError(422, `Tick every verification item first. Still open: ${open.map(([, label]) => label).join('; ')}`);

  const key = input.dedupeKeyOf(l);
  if (key && !l.duplicateAllowed) {
    const twin = await BankAuctionProperty.findOne({ dedupeKey: key, _id: { $ne: l._id }, verificationStatus: 'APPROVED' }).select('_id').lean();
    if (twin) throw Object.assign(new HttpError(409, 'Another approved listing has the same bank and reference number. Allow the duplicate first if this is a legitimate separate lot.'), { code: 'DUPLICATE_AUCTION' });
  }

  const noticeIds = docs.filter((x) => ['AUCTION_NOTICE', 'SALE_NOTICE'].includes(x.kind)).map((x) => String(x._id));
  const publicIds = d.publicDocumentIds.filter((x) => noticeIds.includes(x)); // only an official notice can ever be shown
  await AuctionDocument.updateMany({ listing: l._id }, { $set: { publicApproved: false } });
  if (publicIds.length) await AuctionDocument.updateMany({ _id: { $in: publicIds }, listing: l._id, current: true }, { $set: { publicApproved: true } });

  const from = l.verificationStatus;
  Object.assign(l, stamp(req), { verificationStatus: 'APPROVED', rejectionReason: undefined, verificationNotes: d.notes, checklist: d.checklist });
  l.approvedVersion = (l.approvedVersion || 0) + 1;
  l.set('auction.inspectionContactPublic', d.showInspectionContact);
  l.slug = l.slug || await wf.makeAuctionSlug(l);
  l.publicationStatus = d.publish ? 'PUBLISHED' : 'UNPUBLISHED';
  l.publishedAt = d.publish ? new Date() : undefined;
  l.suspendedAt = undefined; l.suspensionReason = undefined;
  applyDates(l);
  await l.save();
  await wf.logAction(l, req.user, 'APPROVED', { from, to: 'APPROVED', note: d.notes });
  await writeAudit(req, { targetUser: l.submittedBy, action: 'bank_auction_approve', previousStatus: from, newStatus: 'APPROVED', reason: `"${l.property?.title}"` });
  await wf.notifyUser(l.submittedBy, 'Your bank auction listing was approved', `"${l.property?.title}" ${d.publish ? 'is now live on the site' : 'is approved'}.`, '/dashboard/bank-auctions');
  res.json({ message: d.publish ? 'Approved and published' : 'Approved', data: { verificationStatus: l.verificationStatus, publicationStatus: l.publicationStatus, slug: l.slug } });
}));

router.post('/:id/reject', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Give the submitter a reason').max(1000) }).parse(req.body || {});
  const l = await load(req);
  if (!submitted(l) || l.verificationStatus === 'REJECTED') throw new HttpError(409, 'This listing cannot be rejected in its current state.');
  const from = l.verificationStatus;
  Object.assign(l, stamp(req), { verificationStatus: 'REJECTED', rejectionReason: reason, publicationStatus: 'UNPUBLISHED', publishedAt: undefined });
  await l.save();
  const refunded = await subscription.refundQuota(l._id, 'Listing rejected');
  await wf.logAction(l, req.user, 'REJECTED', { from, to: 'REJECTED', note: reason, changes: refunded ? ['quota refunded'] : undefined });
  await writeAudit(req, { targetUser: l.submittedBy, action: 'bank_auction_reject', previousStatus: from, newStatus: 'REJECTED', reason });
  await wf.notifyUser(l.submittedBy, 'Your bank auction listing was not approved', reason, '/dashboard/bank-auctions');
  res.json({ message: 'Rejected', refunded });
}));

router.post('/:id/request-corrections', asyncHandler(async (req, res) => {
  const { comments } = z.object({ comments: z.array(z.object({ field: z.string().trim().max(80).optional(), comment: z.string().trim().min(3, 'Say what to fix').max(500) })).min(1, 'Add at least one comment').max(30) }).parse(req.body || {});
  const l = await load(req);
  if (!submitted(l) || !['PENDING', 'UNDER_REVIEW', 'APPROVED'].includes(l.verificationStatus)) throw new HttpError(409, 'Corrections can only be requested on a listing waiting for review or an approved one.');
  const from = l.verificationStatus;
  l.correctionRequests.push(...comments.map((c) => ({ field: c.field, comment: c.comment, requestedBy: req.user._id, requestedAt: new Date() })));
  Object.assign(l, stamp(req), { verificationStatus: 'CORRECTION_REQUIRED', publicationStatus: 'UNPUBLISHED', publishedAt: undefined });
  await l.save();
  await wf.logAction(l, req.user, 'CORRECTION_REQUESTED', { from, to: 'CORRECTION_REQUIRED', note: comments.map((c) => `${c.field ? `${c.field}: ` : ''}${c.comment}`).join(' | ') });
  await wf.notifyUser(l.submittedBy, 'Changes needed on your bank auction listing', comments[0].comment, `/dashboard/bank-auctions/${l._id}/edit`);
  res.json({ message: 'Corrections requested' });
}));

router.post('/:id/verify-bank-official', asyncHandler(async (req, res) => {
  const { decision, note } = z.object({ decision: z.enum(['VERIFIED', 'REJECTED']), note: z.string().trim().max(500).optional() }).parse(req.body || {});
  if (decision === 'REJECTED' && !note) throw new HttpError(422, 'Say why the official could not be verified');
  const l = await load(req);
  const record = await BankOfficialVerification.findOne({ listing: l._id });
  if (!record) throw new HttpError(409, 'This listing was not submitted by a bank official.');
  if (decision === 'VERIFIED') {
    const kinds = await AuctionDocument.find({ listing: l._id, current: true }).distinct('kind');
    if (!kinds.includes('AUTHORIZATION_LETTER')) throw new HttpError(409, 'The authorization letter has not been uploaded.');
  }
  Object.assign(record, { status: decision, verifiedBy: req.user._id, verifiedAt: new Date(), note });
  await record.save();
  await wf.logAction(l, req.user, decision === 'VERIFIED' ? 'BANK_OFFICIAL_VERIFIED' : 'BANK_OFFICIAL_REJECTED', { note });
  await writeAudit(req, { targetUser: l.submittedBy, action: 'bank_official_verification', newStatus: decision, reason: note });
  res.json({ message: decision === 'VERIFIED' ? 'Bank official verified' : 'Bank official not verified', data: { status: record.status } });
}));

router.post('/:id/suspend', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Give a reason').max(500) }).parse(req.body || {});
  const l = await load(req);
  if (l.publicationStatus === 'SUSPENDED') throw new HttpError(409, 'Already suspended.');
  if (!submitted(l)) throw new HttpError(409, 'A draft cannot be suspended.');
  const from = l.publicationStatus;
  Object.assign(l, { publicationStatus: 'SUSPENDED', suspendedAt: new Date(), suspensionReason: reason, publishedAt: undefined });
  await l.save();
  await wf.logAction(l, req.user, 'SUSPENDED', { from, to: 'SUSPENDED', note: reason });
  await writeAudit(req, { targetUser: l.submittedBy, action: 'bank_auction_suspend', previousStatus: from, newStatus: 'SUSPENDED', reason });
  await wf.notifyUser(l.submittedBy, 'Your bank auction listing was suspended', reason, '/dashboard/bank-auctions');
  res.json({ message: 'Suspended' });
}));

/** Publishes an APPROVED listing (or lifts a suspension). An unapproved one is refused, whoever asks. */
router.post('/:id/publish', asyncHandler(async (req, res) => {
  const l = await load(req);
  if (l.verificationStatus !== 'APPROVED') throw new HttpError(409, 'Only an approved listing can be published. Approve it first.');
  if (l.publicationStatus === 'PUBLISHED') throw new HttpError(409, 'Already published.');
  const from = l.publicationStatus;
  Object.assign(l, { publicationStatus: 'PUBLISHED', publishedAt: new Date(), suspendedAt: undefined, suspensionReason: undefined });
  l.slug = l.slug || await wf.makeAuctionSlug(l);
  await l.save();
  await wf.logAction(l, req.user, 'PUBLISHED', { from, to: 'PUBLISHED' });
  res.json({ message: 'Published' });
}));

router.post('/:id/unpublish', asyncHandler(async (req, res) => {
  const l = await load(req);
  if (l.publicationStatus !== 'PUBLISHED') throw new HttpError(409, 'This listing is not published.');
  Object.assign(l, { publicationStatus: 'UNPUBLISHED', publishedAt: undefined });
  await l.save();
  await wf.logAction(l, req.user, 'UNPUBLISHED', { from: 'PUBLISHED', to: 'UNPUBLISHED' });
  res.json({ message: 'Taken off the site' });
}));

router.post('/:id/allow-duplicate', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5, 'Say why this is a legitimate repeat').max(500) }).parse(req.body || {});
  const l = await load(req);
  l.duplicateAllowed = true;
  await l.save();
  await wf.logAction(l, req.user, 'DUPLICATE_ALLOWED', { note: reason });
  res.json({ message: 'Duplicate allowed for this listing' });
}));

const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}/).transform((s) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`));
router.post('/:id/update-auction-status', asyncHandler(async (req, res) => {
  const d = z.object({
    status: z.enum([...AUCTION, 'AUTO']).optional(), reason: z.string().trim().max(500).optional(),
    startDate: dateField.optional(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), endDate: dateField.nullable().optional(),
  }).parse(req.body || {});
  if (!d.status && !d.startDate && d.endDate === undefined && !d.time) throw new HttpError(422, 'Give a status or new dates');
  if (d.status === 'CANCELLED' && !d.reason) throw new HttpError(422, 'Say why the auction was cancelled');
  const l = await load(req);
  if (!submitted(l)) throw new HttpError(409, 'A draft has no auction status to change.');

  const before = { startDate: l.auction.startDate, time: l.auction.time, endDate: l.auction.endDate, status: l.auctionStatus };
  if (d.startDate) l.set('auction.startDate', d.startDate);
  if (d.time) l.set('auction.time', d.time);
  if (d.endDate !== undefined) l.set('auction.endDate', d.endDate === null ? undefined : d.endDate);
  if (d.status === 'AUTO') l.auctionStatusLocked = false;
  applyDates(l); // moves start/end and, when not locked, the status
  if (d.status && d.status !== 'AUTO') { l.auctionStatus = d.status; l.auctionStatusLocked = true; }
  await l.save();

  const datesMoved = ['startDate', 'time', 'endDate'].some((k) => String(before[k] ?? '') !== String(l.auction[k] ?? ''));
  if (datesMoved) await wf.logAction(l, req.user, 'AUCTION_DATES_CHANGED', { note: d.reason || 'Dates updated by an administrator', changes: { from: { startDate: before.startDate, time: before.time, endDate: before.endDate }, to: { startDate: l.auction.startDate, time: l.auction.time, endDate: l.auction.endDate } } });
  if (before.status !== l.auctionStatus || d.status) await wf.logAction(l, req.user, 'AUCTION_STATUS_CHANGED', { from: before.status, to: l.auctionStatus, note: d.reason });
  await writeAudit(req, { targetUser: l.submittedBy, action: 'bank_auction_status', previousStatus: before.status, newStatus: l.auctionStatus, reason: d.reason });
  res.json({ message: 'Auction updated', data: { auctionStatus: l.auctionStatus, locked: l.auctionStatusLocked } });
}));

module.exports = router;
