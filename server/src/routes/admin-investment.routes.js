// Investment administration: who may invest, offer and refer, the legal gates
// and wording, and the audit trail.
const router = require('express').Router();
const { z } = require('zod');
const { InvestmentProfile, InvestmentAuditLog, InvestmentOpportunity, InvestmentDocument, InvestmentEnquiry, ENQUIRY_STATUSES, InvestmentAgreement, AGREEMENT_STATUSES, OPPORTUNITY_STATUSES, ROLES } = require('../models/Investment');
const opp = require('../services/investment/opportunity');
const docs = require('../services/investment/documents');
const agr = require('../services/investment/agreement');
const User = require('../models/User');
const core = require('../services/investment/core');
const { InvestmentMicrosite, InvestmentMicrositeVersion: MsVersion } = require('../models/InvestmentMicrosite');
const msSvc = require('../services/investment/microsite/service');
const msFlow = require('../services/investment/microsite/workflow');
const { notify } = require('../services/notify');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });

router.use(requireAuth, requireRole('admin'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

router.get('/overview', asyncHandler(async (_req, res) => {
  const count = (role, status) => InvestmentProfile.countDocuments({ [`roles.${role}.status`]: status });
  const out = {};
  await Promise.all(ROLES.map(async (r) => {
    const [pending, approved, rejected, suspended] = await Promise.all(['pending', 'approved', 'rejected', 'suspended'].map((s) => count(r, s)));
    out[r] = { pending, approved, rejected, suspended };
  }));
  const byStatus = await InvestmentEnquiry.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
  const oppBy = await InvestmentOpportunity.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
  out.opportunities = Object.fromEntries(oppBy.map((r) => [r._id, r.n]));
  out.documentsToReview = { opportunity: await InvestmentDocument.countDocuments({ scope: 'opportunity', status: 'submitted' }), kyc: await InvestmentDocument.countDocuments({ scope: 'kyc', status: 'submitted' }), agreement: await InvestmentDocument.countDocuments({ scope: 'agreement', status: 'submitted' }) };
  const agrBy = await InvestmentAgreement.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
  out.agreements = Object.fromEntries(agrBy.map((r) => [r._id, r.n]));
  out.complaints = { open: await require('../models/Investment').InvestmentComplaint.countDocuments({ status: { $in: ['open', 'in_review'] } }) };
  out.payments = { awaitingVerification: await require('../models/Investment').InvestmentTransaction.countDocuments({ status: 'recorded' }), verified: await require('../models/Investment').InvestmentTransaction.countDocuments({ status: 'verified' }) };
  out.enquiries = { total: byStatus.reduce((n, r) => n + r.n, 0), byStatus: Object.fromEntries(byStatus.map((r) => [r._id, r.n])) };
  res.json({ data: out });
}));

router.get('/profiles', asyncHandler(async (req, res) => {
  const role = req.query.role;
  if (!ROLES.includes(role)) throw new HttpError(400, 'Choose a role: investor, provider or consultant');
  const status = req.query.status || 'pending';
  const p = paginate(req.query);
  const filter = { [`roles.${role}.status`]: status };
  const [rows, total] = await Promise.all([
    InvestmentProfile.find(filter).sort({ [`roles.${role}.appliedAt`]: 1 }).skip(p.offset).limit(p.limit).populate('user', 'name email phone role city companyName reraId isVerified approvalStatus').lean(),
    InvestmentProfile.countDocuments(filter),
  ]);
  res.json(paged(rows.map((r) => ({ ...core.shapeProfile(r), user: r.user })), total, p));
}));

const DECISIONS = {
  approve: { to: 'approved', from: ['pending'], needsReason: false, title: 'approved' },
  reject: { to: 'rejected', from: ['pending', 'changes_requested'], needsReason: true, title: 'not approved' },
  request_changes: { to: 'changes_requested', from: ['pending'], needsReason: true, title: 'sent back for changes' },
  suspend: { to: 'suspended', from: ['approved'], needsReason: true, title: 'suspended' },
  reinstate: { to: 'approved', from: ['suspended', 'rejected'], needsReason: false, title: 'approved again' },
};
const decisionBody = z.object({ decision: z.enum(Object.keys(DECISIONS)), reason: z.string().trim().max(500).optional() }).strict();

router.post('/profiles/:id/:role/decision', asyncHandler(async (req, res) => {
  const profileId = id.parse(req.params.id);
  const role = req.params.role;
  if (!ROLES.includes(role)) throw new HttpError(404, 'Unknown profile type');
  const parsed = decisionBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid decision');
  const { decision, reason } = parsed.data;
  const rule = DECISIONS[decision];
  if (rule.needsReason && !reason) throw new HttpError(400, 'Give a reason');

  // the status check is part of the update, so two admins cannot both act on the same application
  const now = new Date();
  const before = await InvestmentProfile.findById(profileId).select('user roles').lean();
  if (!before) throw new HttpError(404, 'Profile not found');
  const current = before.roles?.[role]?.status || 'none';
  if (!rule.from.includes(current)) throw new HttpError(409, `This application is ${current.replace('_', ' ')}; it cannot be ${rule.title} now`);
  const updated = await InvestmentProfile.findOneAndUpdate(
    { _id: profileId, [`roles.${role}.status`]: current },
    { $set: { [`roles.${role}.status`]: rule.to, [`roles.${role}.decidedAt`]: now, [`roles.${role}.decidedBy`]: req.user._id, [`roles.${role}.reason`]: reason || undefined } },
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'Another admin has just changed this application');
  // a provider who is suspended or refused takes their live listings offline with them
  if (role === 'provider' && ['suspended', 'rejected'].includes(rule.to)) {
    await InvestmentOpportunity.updateMany({ provider: before.user, status: 'published' }, { $set: { status: 'paused', adminHold: true }, $push: { history: { from: 'published', to: 'paused', by: req.user._id, at: now, note: 'Provider profile suspended' } } });
  }
  await core.audit(req.user, { action: `${role}_${decision}`, entityType: 'InvestmentProfile', entityId: profileId, subject: before.user, from: current, to: rule.to, reason });
  await notify({
    user_id: before.user, kind: 'investment', title: `Your ${role} profile was ${rule.title}`,
    body: reason ? `Reason: ${reason}` : 'You can now use the investment features of your account.', link: '/dashboard/investments',
  }).catch(() => {});
  res.json({ data: core.shapeProfile(updated) });
}));

/* ------------------------------------------------------- opportunities */
const OPP_ACTIONS = opp.ADMIN_ACTIONS;
router.get('/opportunities', asyncHandler(async (req, res) => {
  const status = req.query.status || 'submitted';
  if (!OPPORTUNITY_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    InvestmentOpportunity.find({ status }).sort(status === 'submitted' ? { submittedAt: 1 } : { updatedAt: -1 }).skip(p.offset).limit(p.limit).populate('provider', 'name companyName email role').lean(),
    InvestmentOpportunity.countDocuments({ status }),
  ]);
  res.json(paged(rows.map((o) => ({ ...opp.shapeOwner(o, req), provider: o.provider && { id: String(o.provider._id), name: o.provider.name, companyName: o.provider.companyName, email: o.provider.email } })), total, p));
}));

router.get('/opportunities/:id', asyncHandler(async (req, res) => {
  const o = await InvestmentOpportunity.findById(id.parse(req.params.id)).populate('provider', 'name companyName email phone role').lean();
  if (!o) throw new HttpError(404, 'Opportunity not found');
  const documents = await InvestmentDocument.find({ opportunity: o._id, scope: 'opportunity' }).sort({ createdAt: -1 }).lean();
  res.json({ data: { ...opp.shapeOwner(o, req, { documents: documents.map((d) => docs.shape(d, { reviewer: true })) }), providerContact: o.provider && { id: String(o.provider._id), name: o.provider.name, companyName: o.provider.companyName, email: o.provider.email, phone: o.provider.phone } } });
}));

const oppDecision = z.object({ decision: z.enum(Object.keys(OPP_ACTIONS)), reason: z.string().trim().max(500).optional() }).strict();
router.post('/opportunities/:id/decision', asyncHandler(async (req, res) => {
  const parsed = oppDecision.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid decision');
  const { decision, reason } = parsed.data;
  const rule = OPP_ACTIONS[decision];
  if (rule.reason && !reason) throw new HttpError(400, 'Give a reason');
  const o = await InvestmentOpportunity.findById(id.parse(req.params.id)).lean();
  if (!o) throw new HttpError(404, 'Opportunity not found');
  if (!rule.from.includes(o.status)) throw new HttpError(409, `This opportunity is ${o.status.replace('_', ' ')}; it cannot be ${decision.replace('_', ' ')}d now`);
  if (decision === 'approve') {
    // an approval needs at least one ownership/land paper an admin has verified
    const verified = await InvestmentDocument.countDocuments({ opportunity: o._id, scope: 'opportunity', kind: { $in: ['ownership', 'land'] }, status: 'verified' });
    if (!verified) throw new HttpError(409, 'Verify at least one ownership or land document before approving');
    if (o.terms?.model === 'fixed_return' && !(await core.getSettings()).flags?.fixedReturnListings) throw new HttpError(409, 'Fixed-return arrangements are not enabled');
  }
  const to = decision === 'restore' ? (o.publishedAt ? 'published' : 'approved') : rule.to;
  const now = new Date();
  const $set = { status: to, reviewedBy: req.user._id, reviewedAt: now };
  if (rule.hold !== undefined) $set.adminHold = rule.hold;
  if (reason) $set.reviewNote = reason; else if (decision === 'approve') $set.reviewNote = null;
  const saved = await InvestmentOpportunity.findOneAndUpdate({ _id: o._id, status: o.status }, { $set, $push: { history: { from: o.status, to, by: req.user._id, at: now, note: reason } } }, { new: true });
  if (!saved) throw new HttpError(409, 'Another admin has just changed this opportunity');
  await core.audit(req.user, { action: `opportunity_${decision}`, entityType: 'InvestmentOpportunity', entityId: o._id, subject: o.provider, from: o.status, to, reason });
  const line = { approve: 'approved. You can now publish it.', reject: 'not approved', suspend: 'paused by RNI', restore: 'restored', start_review: 'now under review' }[decision];
  await notify({ user_id: o.provider, kind: 'investment', title: `"${o.title || o.projectName}" is ${line}`, body: reason ? `Reason: ${reason}` : undefined, link: `/dashboard/provider/investments/${o._id}` }).catch(() => {});
  res.json({ data: opp.shapeOwner(saved.toObject(), req) });
}));

const docReview = z.object({ status: z.enum(['verified', 'rejected']), note: z.string().trim().max(500).optional() }).strict();
router.post('/documents/:docId/review', asyncHandler(async (req, res) => {
  const parsed = docReview.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid review');
  if (parsed.data.status === 'rejected' && !parsed.data.note) throw new HttpError(400, 'Say why the document is rejected');
  const d = await InvestmentDocument.findByIdAndUpdate(id.parse(req.params.docId), { $set: { status: parsed.data.status, reviewNote: parsed.data.note || null, reviewedBy: req.user._id, reviewedAt: new Date() } }, { new: true });
  if (!d) throw new HttpError(404, 'Document not found');
  await core.audit(req.user, { action: `${d.scope}_document_${parsed.data.status}`, entityType: 'InvestmentDocument', entityId: d._id, subject: d.owner, reason: parsed.data.note });
  await notify({ user_id: d.owner, kind: 'investment', title: `A document was ${parsed.data.status}`, body: parsed.data.note, link: d.scope === 'kyc' ? '/dashboard/investments' : `/dashboard/provider/investments/${d.opportunity}` }).catch(() => {});
  res.json({ data: docs.shape(d.toObject(), { reviewer: true }) });
}));

router.get('/documents/:docId/file', asyncHandler(async (req, res) => {
  const d = await InvestmentDocument.findById(id.parse(req.params.docId));
  if (!d) throw new HttpError(404, 'Document not found');
  await docs.open(req, res, d, d.owner);
}));

// a person's KYC papers, for the reviewer
router.get('/kyc/:userId', asyncHandler(async (req, res) => {
  const rows = await InvestmentDocument.find({ owner: id.parse(req.params.userId), scope: 'kyc' }).sort({ createdAt: -1 }).lean();
  res.json({ data: rows.map((d) => docs.shape(d, { reviewer: true })) });
}));

/* ------------------------------------------------------------ enquiries */
// Monitoring: who asked about what, and where it stands. The private conversation
// and the provider's notes are not shown here.
const shapeAdminEnquiry = (e) => ({
  id: String(e._id), enquiryId: e.enquiryId, status: e.status, amountPaise: e.amountPaise, createdAt: e.createdAt, updatedAt: e.updatedAt,
  opportunity: e.opportunity && { id: String(e.opportunity._id), title: e.opportunity.title || e.opportunity.projectName },
  investor: e.investor && { id: String(e.investor._id), name: e.investor.name }, provider: e.provider && { id: String(e.provider._id), name: e.provider.name },
  shareContact: !!e.shareContact, messageCount: (e.messages || []).length, meetingCount: (e.meetings || []).length,
  history: (e.history || []).map((h) => ({ from: h.from, to: h.to, by: h.byRole, at: h.at, note: h.note || null })),
});
/* ------------------------------------------------- opportunity microsites */
// Review of the provider's page for a listing. Presentation only: the figures on the page come from the listing.
const loadMs = asyncHandler(async (req, _res, next) => {
  const ms = await InvestmentMicrosite.findById(id.parse(req.params.msId));
  const o = ms && await InvestmentOpportunity.findById(ms.opportunity);
  if (!ms || !o) throw new HttpError(404, 'Microsite not found');
  req.ms = ms; req.opp = o;
  next();
});

router.get('/microsites', asyncHandler(async (req, res) => {
  const state = ['submitted', 'live', 'suspended'].includes(req.query.state) ? req.query.state : 'submitted';
  const p = paginate(req.query);
  let rows; let total;
  if (state === 'submitted') {
    const filter = { status: 'submitted' };
    [rows, total] = await Promise.all([MsVersion.find(filter).sort({ submittedAt: 1 }).skip(p.offset).limit(p.limit).lean(), MsVersion.countDocuments(filter)]);
  } else {
    const filter = state === 'suspended' ? { suspended: { $exists: true } } : { live: { $ne: null } };
    const list = await InvestmentMicrosite.find(filter).sort({ updatedAt: -1 }).skip(p.offset).limit(p.limit).lean();
    total = await InvestmentMicrosite.countDocuments(filter);
    const vs = await MsVersion.find({ _id: { $in: list.map((m) => m.live).filter(Boolean) } }).lean();
    rows = list.map((m) => ({ ...(vs.find((v) => String(v._id) === String(m.live)) || {}), microsite: m._id, opportunity: m.opportunity, _suspended: m.suspended }));
  }
  const opps = await InvestmentOpportunity.find({ _id: { $in: rows.map((r) => r.opportunity) } }).select('title projectName provider').populate('provider', 'name companyName').lean();
  const byId = Object.fromEntries(opps.map((o) => [String(o._id), o]));
  res.json(paged(rows.map((v) => {
    const o = byId[String(v.opportunity)];
    return { micrositeId: String(v.microsite), versionId: v._id ? String(v._id) : null, number: v.number || null, title: o?.title || o?.projectName, provider: o?.provider?.companyName || o?.provider?.name, submittedAt: v.submittedAt || null, publishedAt: v.publishedAt || null, suspended: v._suspended ? { reason: v._suspended.reason, at: v._suspended.at } : null };
  }), total, p));
}));

router.get('/microsites/:msId/versions/:vid', loadMs, asyncHandler(async (req, res) => {
  const { shapePublic } = opp;
  const v = await MsVersion.findOne({ _id: id.parse(req.params.vid), microsite: req.ms._id }).lean();
  if (!v) throw new HttpError(404, 'Version not found');
  const live = req.ms.live ? await MsVersion.findById(req.ms.live).lean() : null;
  const o = await InvestmentOpportunity.findById(req.opp._id).populate('provider', 'name companyName role isVerified').lean();
  const docCounts = {};
  for (const d of await InvestmentDocument.find({ opportunity: o._id, scope: 'opportunity' }).select('kind').lean()) docCounts[d.kind] = (docCounts[d.kind] || 0) + 1;
  res.json({ data: {
    version: msSvc.shapeVersion(v), live: live && msSvc.shapeVersion(live), suspended: req.ms.suspended || null,
    opportunityStatus: o.status, adminHold: !!o.adminHold,
    changes: msFlow.describeChanges(v, live && String(live._id) !== String(v._id) ? live : null),
    history: await msFlow.history(req.ms),
    preview: { ...shapePublic(o, req, { documentCounts: docCounts, documents: [], canSeeDocuments: false, microsite: await msSvc.render(v, o) }), preview: true },
  } });
}));

router.post('/microsites/:msId/versions/:vid/decision', loadMs, asyncHandler(async (req, res) => {
  const b = z.object({ decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).optional() }).strict().safeParse(req.body);
  if (!b.success) throw new HttpError(400, 'decision must be approve or reject');
  res.json({ data: msSvc.shapeVersion(await msFlow.decide(req.ms, req.opp, id.parse(req.params.vid), b.data, req.user)) });
}));

router.post('/microsites/:msId/suspend', loadMs, asyncHandler(async (req, res) => {
  const b = z.object({ reason: z.string().trim().max(500) }).strict().safeParse(req.body);
  if (!b.success) throw new HttpError(400, 'A reason is required');
  await msFlow.suspend(req.ms, req.opp, b.data.reason, req.user);
  res.json({ message: 'The page is taken down. The listing shows the standard page.' });
}));

router.post('/microsites/:msId/unsuspend', loadMs, asyncHandler(async (req, res) => {
  await msFlow.unsuspend(req.ms, req.opp, req.user);
  res.json({ message: 'The page can be shown again.' });
}));

router.get('/enquiries', asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) { if (!ENQUIRY_STATUSES.includes(req.query.status)) throw new HttpError(400, 'Invalid status'); filter.status = req.query.status; }
  if (req.query.opportunity) filter.opportunity = id.parse(req.query.opportunity);
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    InvestmentEnquiry.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate('opportunity', 'title projectName').populate('investor', 'name').populate('provider', 'name').lean(),
    InvestmentEnquiry.countDocuments(filter),
  ]);
  res.json(paged(rows.map(shapeAdminEnquiry), total, p));
}));

/* ----------------------------------------------------------- agreements */
const AGR_POPULATE = [
  { path: 'opportunity', select: 'title projectName slug totalInvestmentPaise' }, { path: 'enquiry', select: 'enquiryId' },
  { path: 'investor', select: 'name' }, { path: 'provider', select: 'name companyName' },
];
router.get('/agreements', asyncHandler(async (req, res) => {
  const status = req.query.status || 'pending_review';
  if (!AGREEMENT_STATUSES.includes(status)) throw new HttpError(400, 'Invalid status');
  const p = paginate(req.query);
  const [rows, total] = await Promise.all([
    InvestmentAgreement.find({ status }).sort({ updatedAt: status === 'pending_review' ? 1 : -1 }).skip(p.offset).limit(p.limit).populate(AGR_POPULATE).lean(),
    InvestmentAgreement.countDocuments({ status }),
  ]);
  res.json(paged(rows.map((a) => agr.shape(a, { side: 'admin' })), total, p));
}));
router.get('/agreements/:id', asyncHandler(async (req, res) => {
  const a = await InvestmentAgreement.findById(id.parse(req.params.id)).populate(AGR_POPULATE);
  if (!a) throw new HttpError(404, 'Agreement not found');
  const files = await InvestmentDocument.find({ agreement: a._id, scope: 'agreement' }).sort({ createdAt: -1 }).lean();
  res.json({ data: agr.shape(a, { side: 'admin', docs: files.map((d) => docs.shape(d, { reviewer: true })) }) });
}));
const agrDecision = z.object({ decision: z.enum(Object.keys(agr.ACTIONS.admin)), reason: z.string().trim().max(500).optional() }).strict();
router.post('/agreements/:id/decision', asyncHandler(async (req, res) => {
  const parsed = agrDecision.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid decision');
  const { decision, reason } = parsed.data;
  const rule = agr.ACTIONS.admin[decision];
  if (rule.reason && !reason) throw new HttpError(400, 'Give a reason');
  const a = await InvestmentAgreement.findById(id.parse(req.params.id)).populate(AGR_POPULATE);
  if (!a) throw new HttpError(404, 'Agreement not found');
  if (!rule.from.includes(a.status)) throw new HttpError(409, `This agreement is ${a.status.replace(/_/g, ' ')}; it cannot be ${decision === 'return' ? 'returned' : `${decision}d`} now`);
  const set = decision === 'return' ? { reviewNote: reason } : decision === 'approve' ? { reviewNote: null } : { reviewNote: reason };
  const upd = await agr.move(a, rule.to, { user: req.user, role: 'admin', note: reason, set });
  await core.audit(req.user, { action: `agreement_${decision}`, entityType: 'InvestmentAgreement', entityId: a._id, subject: a.investor._id, from: a.status, to: rule.to, reason });
  const msg = { approve: ['is ready for signature', undefined], return: ['was returned to draft', reason], terminate: ['was terminated by RNI', reason] }[decision];
  await Promise.all([
    notify({ user_id: a.provider._id, kind: 'investment', title: `Agreement ${a.agreementNo} ${msg[0]}`, body: msg[1], link: `/dashboard/provider/investments/agreements/${a._id}` }).catch(() => {}),
    ...(decision === 'return' ? [] : [notify({ user_id: a.investor._id, kind: 'investment', title: `Agreement ${a.agreementNo} ${msg[0]}`, body: msg[1], link: `/dashboard/investor/agreements/${a._id}` }).catch(() => {})]),
  ]);
  res.json({ data: agr.shape(await InvestmentAgreement.findById(upd._id).populate(AGR_POPULATE), { side: 'admin' }) });
}));

// payments: RNI sees the record and settles a dispute; it never moves money
const ledger = require('./investment-ledger.routes');
const LG = require('../services/investment/ledger');
const { InvestmentTransaction } = require('../models/Investment');
router.get('/agreements/:id/ledger', asyncHandler(async (req, res) => {
  const a = await InvestmentAgreement.findById(id.parse(req.params.id));
  if (!a) throw new HttpError(404, 'Agreement not found');
  res.json({ data: await ledger.ledgerFor(a, 'admin') });
}));
router.post('/transactions/:tid/decision', asyncHandler(async (req, res) => {
  const parsed = LG.decisionInput.extend({ note: z.string().trim().min(3).max(500) }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Choose verify or reject and give a reason');
  const { decision, note } = parsed.data;
  const t = await InvestmentTransaction.findById(id.parse(req.params.tid));
  if (!t) throw new HttpError(404, 'Payment not found');
  if (decision === 'verify') await ledger.assertCanVerify(t);
  const upd = await InvestmentTransaction.findOneAndUpdate({ _id: t._id, status: 'recorded' }, { $set: { status: decision === 'verify' ? 'verified' : 'rejected', open: decision === 'verify', decidedBy: req.user._id, decidedByRole: 'admin', decidedAt: new Date(), decisionNote: note } }, { new: true });
  if (!upd) throw new HttpError(409, 'That payment was already decided');
  await core.audit(req.user, { action: `payment_${decision === 'verify' ? 'verified' : 'rejected'}_by_admin`, entityType: 'InvestmentTransaction', entityId: t._id, subject: t.investor, from: 'recorded', to: upd.status, reason: note });
  const a = await InvestmentAgreement.findById(t.agreement);
  if (decision === 'verify' && t.kind === 'investment') await LG.activateIfFunded(a, req.user, 'admin');
  await Promise.all([t.investor, t.provider].map((u) => notify({ user_id: u, kind: 'investment', title: `A payment on ${a.agreementNo} was ${decision === 'verify' ? 'verified' : 'rejected'} by RNI`, body: note, link: String(u) === String(t.investor) ? `/dashboard/investor/agreements/${a._id}` : `/dashboard/provider/investments/agreements/${a._id}` }).catch(() => {})));
  res.json({ data: LG.shapeTx(upd, 'admin') });
}));
router.get('/transactions', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = req.query.status ? { status: String(req.query.status) } : {};
  const [rows, total] = await Promise.all([InvestmentTransaction.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate('agreement', 'agreementNo').lean(), InvestmentTransaction.countDocuments(filter)]);
  res.json(paged(rows.map((t) => ({ ...LG.shapeTx(t, 'admin'), agreementNo: t.agreement?.agreementNo, agreementId: String(t.agreement?._id) })), total, p));
}));

// complaints and a summary report
const { InvestmentComplaint, COMPLAINT_STATUSES } = require('../models/Investment');
router.get('/complaints', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = COMPLAINT_STATUSES.includes(req.query.status) ? { status: req.query.status } : {};
  const [rows, total] = await Promise.all([
    InvestmentComplaint.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate('reporter', 'name').populate('against', 'name').populate('opportunity', 'title').populate('agreement', 'agreementNo').lean(),
    InvestmentComplaint.countDocuments(filter),
  ]);
  res.json(paged(rows.map((c) => ({ id: String(c._id), complaintNo: c.complaintNo, category: c.category, details: c.details, status: c.status, response: c.adminNote || null, createdAt: c.createdAt,
    reporter: c.reporter?.name, reporterRole: c.reporterRole, against: c.against?.name || null, opportunity: c.opportunity?.title || null, agreementNo: c.agreement?.agreementNo || null })), total, p));
}));
router.post('/complaints/:id/decision', asyncHandler(async (req, res) => {
  const r = z.object({ status: z.enum(['in_review', 'resolved', 'dismissed']), note: z.string().trim().max(1000).optional() }).strict().safeParse(req.body);
  if (!r.success) throw new HttpError(400, 'Invalid decision');
  if (r.data.status !== 'in_review' && !r.data.note) throw new HttpError(400, 'Write the response the reporter will see');
  const c = await InvestmentComplaint.findOneAndUpdate({ _id: id.parse(req.params.id), status: { $in: ['open', 'in_review'] } }, { $set: { status: r.data.status, adminNote: r.data.note, decidedBy: req.user._id, decidedAt: new Date() } }, { new: true });
  if (!c) throw new HttpError(409, 'That complaint is already closed or does not exist');
  await core.audit(req.user, { action: `complaint_${r.data.status}`, entityType: 'InvestmentComplaint', entityId: c._id, subject: c.against || undefined, reason: r.data.note });
  await notify({ user_id: c.reporter, kind: 'investment', title: `Your complaint ${c.complaintNo} is ${r.data.status.replace('_', ' ')}`, body: r.data.note, link: '/dashboard/investments' }).catch(() => {});
  res.json({ data: { id: String(c._id), status: c.status } });
}));
router.get('/report', asyncHandler(async (_req, res) => {
  const { InvestmentTransaction: Tx, InvestmentReturnRecord: Rec } = require('../models/Investment');
  const by = (M, match, key, sumField) => M.aggregate([{ $match: match }, { $group: { _id: key, n: { $sum: sumField ? `$${sumField}` : 1 } } }]).then((r) => Object.fromEntries(r.map((x) => [x._id, x.n])));
  const [verified, pending, due, complaints, agreedAgg] = await Promise.all([
    by(Tx, { status: 'verified' }, '$kind', 'amountPaise'), by(Tx, { status: 'recorded' }, '$kind', 'amountPaise'), by(Rec, { status: 'open' }, null, 'duePaise'),
    by(InvestmentComplaint, {}, '$status'), by(InvestmentAgreement, { status: { $in: ['signed', 'active', 'completed'] } }, null, 'current.amountPaise'),
  ]);
  res.json({ data: { note: 'Totals of what parties have recorded and verified. RNI holds no money.', agreedPaise: agreedAgg.null || 0, verifiedPaise: verified, pendingPaise: pending, returnsDuePaise: due.null || 0, complaints } });
}));

router.get('/settings', asyncHandler(async (_req, res) => res.json({ data: await core.getSettings() })));

const settingsBody = z.object({
  disclaimer: z.string().trim().min(100).max(8000).optional(),
  flags: z.object({
    fixedReturnListings: z.boolean(), consultantCommissions: z.boolean(), newApplications: z.boolean(),
  }).partial().strict().optional(),
}).strict();

router.put('/settings', asyncHandler(async (req, res) => {
  const parsed = settingsBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || 'Invalid settings');
  const current = await core.getSettings();
  const $set = { updatedBy: req.user._id };
  const changes = [];
  if (parsed.data.disclaimer && parsed.data.disclaimer !== current.disclaimer) {
    $set.disclaimer = parsed.data.disclaimer;
    changes.push({ field: 'disclaimer', from: 'previous text', to: 'new text' });
  }
  for (const [k, v] of Object.entries(parsed.data.flags || {})) {
    if (!!current.flags?.[k] !== v) { $set[`flags.${k}`] = v; changes.push({ field: k, from: !!current.flags?.[k], to: v }); }
  }
  if (!changes.length) return res.json({ data: current });
  const update = { $set };
  if ($set.disclaimer) update.$inc = { consentVersion: 1 }; // everyone can be asked to accept the new wording
  const saved = await require('../models/Investment').InvestmentSettings.findOneAndUpdate({ key: 'default' }, update, { new: true }).lean();
  await core.audit(req.user, { action: 'settings_updated', entityType: 'InvestmentSettings', changes });
  res.json({ data: saved });
}));

router.get('/audit', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = {};
  if (req.query.subject) filter.subject = id.parse(req.query.subject);
  if (req.query.entityType) filter.entityType = String(req.query.entityType).slice(0, 40);
  const [rows, total] = await Promise.all([
    InvestmentAuditLog.find(filter).sort({ createdAt: -1 }).skip(p.offset).limit(p.limit).populate('actor', 'name role').populate('subject', 'name').lean(),
    InvestmentAuditLog.countDocuments(filter),
  ]);
  res.json(paged(rows, total, p));
}));

module.exports = router;
