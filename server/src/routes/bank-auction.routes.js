// /api/bank-auctions: the submitter's side. Every route needs a signed-in person;
// every listing route also checks the listing belongs to them (an administrator
// may read, never change, through these routes).
const router = require('express').Router();
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const {
  BankAuctionProperty, BankOfficialVerification, AuctionDocument, AdminVerificationLog, DOC_KINDS,
} = require('../models/BankAuction');
const { requireAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate } = require('../utils/helpers');
const { assertSignature } = require('../utils/fileSignature');
const { saveDocument, sendDocument } = require('../utils/fileCrypto');
const subscription = require('../services/subscription');
const input = require('../services/bankAuction/input');
const view = require('../services/bankAuction/view');
const wf = require('../services/bankAuction/workflow');
const { applyDates } = require('../services/bankAuction/lifecycle');

router.use(requireAuth);

const SUBMITTERS = requireRole(...subscription.SUBMIT_ROLES);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 5 } });
const uploadLimit = rateLimit({
  windowMs: 60 * 60 * 1000, max: Number(process.env.BANK_AUCTION_UPLOADS_PER_HOUR) || 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (req) => String(req.user._id), message: { message: 'Too many uploads. Please wait a while and try again.' },
});

/** The listing, if it is this person's. Anyone else is told it does not exist. */
async function owned(req, { allowAdmin = false } = {}) {
  const l = /^[0-9a-fA-F]{24}$/.test(req.params.id) ? await BankAuctionProperty.findById(req.params.id).select('+approvedSnapshot') : null;
  const mine = l && String(l.submittedBy) === String(req.user._id);
  if (!l || !(mine || (allowAdmin && req.user.role === 'admin'))) throw new HttpError(404, 'Listing not found');
  return l;
}

const isDraft = (l) => l.publicationStatus === 'DRAFT' && !l.submittedAt;
/** What may be changed, and what changing it means. */
function editRule(l) {
  if (isDraft(l)) return 'free';
  if (l.verificationStatus === 'CORRECTION_REQUIRED') return 'free';
  if (l.verificationStatus === 'APPROVED' && l.publicationStatus !== 'SUSPENDED') return 'watch';
  if (l.verificationStatus === 'REJECTED') throw new HttpError(409, 'This listing was rejected and can no longer be changed.');
  if (l.publicationStatus === 'SUSPENDED') throw new HttpError(409, 'This listing is suspended. Contact support.');
  throw new HttpError(409, 'This listing is being reviewed and cannot be changed until the reviewer replies.');
}

/* --------------------------------------------------------------- entitlement */

router.get('/entitlement', asyncHandler(async (req, res) => {
  res.json({ data: await subscription.entitlementOf(req.user) });
}));

/* ------------------------------------------------------------------- listing */

/** Starts a draft. Needs an eligible plan but uses none of its quota. */
router.post('/', SUBMITTERS, requireApproved, asyncHandler(async (req, res) => {
  await subscription.assertCanSubmit(req.user);
  const patch = input.draftSchema.parse(req.body || {});
  const listing = new BankAuctionProperty({ submittedBy: req.user._id, publicationStatus: 'DRAFT', verificationStatus: 'PENDING' });
  listing.set('submitter.contactName', req.user.name);
  listing.set('submitter.email', req.user.email);
  if (/^[0-9]{10}$/.test(req.user.phone || '')) listing.set('submitter.mobileNumber', req.user.phone);
  for (const [path, value] of Object.entries(input.toPaths(patch, patch.property?.category))) listing.set(path, value);
  applyDates(listing);
  listing.dedupeKey = input.dedupeKeyOf(listing);
  if (listing.bank?.name) listing.bank.bank = await wf.upsertBank(listing.bank.name);
  await listing.save();
  await wf.logAction(listing, req.user, 'DRAFT_CREATED');
  res.status(201).json({ data: view.ownerView(listing.toObject(), []) });
}));

router.get('/my-listings', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const mine = { submittedBy: req.user._id };
  const TABS = {
    draft: { publicationStatus: 'DRAFT', submittedAt: { $exists: false } },
    pending: { verificationStatus: 'PENDING', submittedAt: { $exists: true } },
    under_review: { verificationStatus: 'UNDER_REVIEW' },
    correction: { verificationStatus: 'CORRECTION_REQUIRED' },
    approved: { verificationStatus: 'APPROVED' },
    published: { publicationStatus: 'PUBLISHED' },
    rejected: { verificationStatus: 'REJECTED' },
    completed: { auctionStatus: 'COMPLETED', verificationStatus: 'APPROVED' },
    expired: { auctionStatus: 'EXPIRED', verificationStatus: 'APPROVED' },
  };
  const tab = String(req.query.status || '');
  if (tab && !TABS[tab]) throw new HttpError(400, 'Unknown listing filter');
  const [rows, total, counts] = await Promise.all([
    BankAuctionProperty.find({ ...mine, ...(tab ? TABS[tab] : {}) }).sort({ updatedAt: -1 }).skip(offset).limit(limit).lean(),
    BankAuctionProperty.countDocuments({ ...mine, ...(tab ? TABS[tab] : {}) }),
    Promise.all(Object.entries(TABS).map(async ([k, f]) => [k, await BankAuctionProperty.countDocuments({ ...mine, ...f })])),
  ]);
  res.json({ data: rows.map(view.summaryView), counts: { all: await BankAuctionProperty.countDocuments(mine), ...Object.fromEntries(counts) }, page, limit, total, pages: Math.ceil(total / limit) });
}));

const OWNER_NOTES = ['APPROVED', 'REJECTED', 'CORRECTION_REQUESTED', 'SUSPENDED', 'AUCTION_STATUS_CHANGED', 'AUCTION_DATES_CHANGED'];
router.get('/:id', asyncHandler(async (req, res) => {
  const l = await owned(req, { allowAdmin: true });
  const [docs, history] = await Promise.all([
    AuctionDocument.find({ listing: l._id, current: true }).sort({ createdAt: 1 }).lean(),
    AdminVerificationLog.find({ listing: l._id }).sort({ createdAt: -1 }).limit(60).lean(),
  ]);
  res.json({
    data: {
      ...view.ownerView(l.toObject(), docs),
      history: history.map((h) => ({ action: h.action, from: h.fromStatus || null, to: h.toStatus || null, note: OWNER_NOTES.includes(h.action) ? h.note || null : null, at: h.createdAt })),
      missing: isDraft(l) || l.verificationStatus === 'CORRECTION_REQUIRED' ? input.missingForSubmission(l.toObject(), docs.map((d) => d.kind)) : [],
    },
  });
}));

router.put('/:id', SUBMITTERS, asyncHandler(async (req, res) => {
  const l = await owned(req);
  const rule = editRule(l);
  const patch = input.draftSchema.parse(req.body || {});
  const category = patch.property?.category ?? l.property?.category;
  const paths = input.toPaths(patch, category);
  const before = l.toObject();
  const changed = rule === 'watch' ? input.materialChanges(before, paths) : [];
  const dateMoved = ['auction.startDate', 'auction.time', 'auction.endDate'].filter((p) => p in paths && String(p.split('.').reduce((o, k) => o?.[k], before) ?? '') !== String(paths[p] ?? ''));

  for (const [path, value] of Object.entries(paths)) l.set(path, value);
  applyDates(l);
  l.dedupeKey = input.dedupeKeyOf(l);
  if (paths['bank.name'] !== undefined && l.bank?.name) l.bank.bank = await wf.upsertBank(l.bank.name);

  let reverify = false;
  if (changed.length) {
    wf.sendBackForVerification(l, before);
    reverify = true;
  }
  await l.save();
  if (dateMoved.length) await wf.logAction(l, req.user, 'AUCTION_DATES_CHANGED', { note: 'Dates changed by the submitter', changes: dateMoved });
  if (reverify) {
    await wf.logAction(l, req.user, 'MATERIAL_EDIT', { from: 'APPROVED', to: 'PENDING', note: 'Important details changed: sent back for verification', changes: changed });
    await wf.notifyAdmins('Bank auction listing changed', `"${l.property?.title}" changed ${changed.join(', ')} and needs verifying again.`, `/dashboard/admin/bank-auctions/${l._id}`);
  }
  const docs = await wf.currentDocs(l._id);
  res.json({ data: view.ownerView(l.toObject(), docs), reverification: reverify, changed });
}));

router.delete('/:id', SUBMITTERS, asyncHandler(async (req, res) => {
  const l = await owned(req);
  if (!isDraft(l)) throw new HttpError(409, 'Only a draft that was never submitted can be deleted.');
  await Promise.all([AuctionDocument.deleteMany({ listing: l._id }), AdminVerificationLog.deleteMany({ listing: l._id }), l.deleteOne()]);
  res.json({ message: 'Draft deleted' });
}));

/* ---------------------------------------------------------------- submission */

const docKindsOf = async (id) => (await wf.currentDocs(id)).map((d) => d.kind);

async function refuseIncomplete(l, res) {
  const missing = input.missingForSubmission(l.toObject(), await docKindsOf(l._id));
  if (!missing.length) return false;
  res.status(422).json({ message: `Complete ${missing.length} required item${missing.length === 1 ? '' : 's'} first: ${missing[0].message}`, missing });
  return true;
}

router.post('/:id/submit', SUBMITTERS, requireApproved, asyncHandler(async (req, res) => {
  const l = await owned(req);
  if (!isDraft(l)) throw new HttpError(409, 'This listing was already submitted.');
  await subscription.assertCanSubmit(req.user);
  if (await refuseIncomplete(l, res)) return;

  // the same auction (bank + reference) already on the site: an administrator must allow a legitimate repeat
  const key = input.dedupeKeyOf(l);
  if (key && !l.duplicateAllowed) {
    const twin = await BankAuctionProperty.findOne({ dedupeKey: key, _id: { $ne: l._id }, submittedAt: { $exists: true }, verificationStatus: { $ne: 'REJECTED' } }).select('_id').lean();
    if (twin) {
      await wf.logAction(l, req.user, 'DUPLICATE_BLOCKED', { note: 'Submission blocked: the same bank and reference number are already listed' });
      throw Object.assign(new HttpError(409, 'A listing for this bank and auction reference number already exists. If yours is a different lot of the same auction, contact support so an administrator can allow it.'), { code: 'DUPLICATE_AUCTION' });
    }
  }

  const reservation = await subscription.reserveQuota(req.user, l._id);
  const now = new Date();
  const set = {
    verificationStatus: 'PENDING', publicationStatus: 'UNPUBLISHED', submittedAt: now, dedupeKey: key,
    'quota.subscription': reservation.subscription, 'quota.reservedAt': now,
  };
  // one winner even if the button is pressed twice at once
  const done = await BankAuctionProperty.findOneAndUpdate({ _id: l._id, submittedAt: { $exists: false }, publicationStatus: 'DRAFT' }, { $set: set }, { new: true });
  if (!done) {
    if (reservation.reserved) await subscription.releaseQuota(l._id);
    throw new HttpError(409, 'This listing was already submitted.');
  }

  if (l.submitter?.type === 'BANK_OFFICIAL') {
    const s = l.submitter;
    const record = await BankOfficialVerification.findOneAndUpdate({ listing: l._id }, {
      $set: { user: req.user._id, bankName: l.bank?.name, branchName: l.bank?.branchName, branchAddress: l.bank?.branchAddress, designation: s.designation, officialEmail: s.officialEmail, officialMobile: s.officialMobile, employeeId: s.employeeId, status: 'PENDING' },
    }, { upsert: true, new: true });
    await BankAuctionProperty.updateOne({ _id: l._id }, { $set: { 'submitter.bankOfficialVerification': record._id } });
  }
  await wf.logAction(l, req.user, 'SUBMITTED', { from: 'DRAFT', to: 'PENDING' });
  await wf.notifyAdmins('New bank auction listing', `"${l.property?.title}" from ${l.bank?.name} is waiting for verification.`, `/dashboard/admin/bank-auctions/${l._id}`);
  res.json({ data: view.ownerView(done.toObject(), await wf.currentDocs(l._id)), message: 'Submitted for verification' });
}));

router.post('/:id/resubmit', SUBMITTERS, asyncHandler(async (req, res) => {
  const l = await owned(req);
  if (l.verificationStatus !== 'CORRECTION_REQUIRED') throw new HttpError(409, 'Only a listing that was sent back for corrections can be resubmitted.');
  if (await refuseIncomplete(l, res)) return;
  const now = new Date();
  l.correctionRequests.forEach((c) => { if (!c.resolvedAt) c.resolvedAt = now; });
  l.verificationStatus = 'PENDING';
  l.resubmittedAt = now;
  l.submittedAt = l.submittedAt || now;
  l.dedupeKey = input.dedupeKeyOf(l);
  await l.save(); // no new quota: the unit was taken when this listing was first submitted
  await wf.logAction(l, req.user, 'RESUBMITTED', { from: 'CORRECTION_REQUIRED', to: 'PENDING' });
  await wf.notifyAdmins('Bank auction listing resubmitted', `"${l.property?.title}" was corrected and is waiting for review.`, `/dashboard/admin/bank-auctions/${l._id}`);
  res.json({ data: view.ownerView(l.toObject(), await wf.currentDocs(l._id)), message: 'Resubmitted for verification' });
}));

/* ----------------------------------------------------------------- documents */

const EXT = /\.(pdf|jpe?g|png|webp)$/i;
const SENSITIVE_KINDS = ['AUCTION_NOTICE', 'SALE_NOTICE', 'AUTHORIZATION_LETTER'];

router.post('/:id/documents', SUBMITTERS, uploadLimit, upload.single('file'), asyncHandler(async (req, res) => {
  const l = await owned(req);
  const rule = editRule(l);
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  const { kind } = z.object({ kind: z.enum(DOC_KINDS, { errorMap: () => ({ message: 'Choose what kind of document this is' }) }) }).parse(req.body);
  if (!EXT.test(req.file.originalname || '')) throw new HttpError(400, 'Upload a PDF, JPG, PNG or WEBP file');
  // stored and served as what the bytes really are, whatever the browser called it
  const mime = assertSignature(req.file.buffer, req.file.mimetype, ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
  if (kind === 'AUCTION_NOTICE' && mime !== 'application/pdf') throw new HttpError(422, 'The official auction notice must be a PDF');

  const previous = await AuctionDocument.findOne({ listing: l._id, kind, current: true }).sort({ version: -1 }).lean();
  const stored = await saveDocument(req.file.buffer);
  await AuctionDocument.updateMany({ listing: l._id, kind, current: true }, { $set: { current: false, publicApproved: false } });
  const doc = await AuctionDocument.create({
    listing: l._id, kind, version: (previous?.version || 0) + 1, current: true, ...stored,
    originalName: req.file.originalname.slice(0, 200), mimeType: mime, sizeBytes: req.file.size, uploadedBy: req.user._id,
  });
  let reverify = false;
  // a different notice or authorization on an approved listing is an important change
  if (rule === 'watch' && SENSITIVE_KINDS.includes(kind)) {
    wf.sendBackForVerification(l, l.toObject());
    await l.save();
    reverify = true;
    await wf.logAction(l, req.user, 'MATERIAL_EDIT', { from: 'APPROVED', to: 'PENDING', note: `A ${kind} document was replaced: sent back for verification`, changes: [`documents.${kind}`] });
    await wf.notifyAdmins('Bank auction listing changed', `A document of "${l.property?.title}" was replaced and it needs verifying again.`, `/dashboard/admin/bank-auctions/${l._id}`);
  }
  await wf.logAction(l, req.user, previous ? 'DOCUMENT_REPLACED' : 'DOCUMENT_UPLOADED', { note: kind });
  res.status(201).json({ data: view.documentView(doc.toObject()), reverification: reverify });
}));

router.get('/:id/documents/:docId/file', asyncHandler(async (req, res) => {
  const l = await owned(req, { allowAdmin: true });
  const doc = /^[0-9a-fA-F]{24}$/.test(req.params.docId) ? await AuctionDocument.findOne({ _id: req.params.docId, listing: l._id }).lean() : null;
  if (!doc) throw new HttpError(404, 'Document not found');
  await sendDocument(res, doc);
}));

module.exports = router;
