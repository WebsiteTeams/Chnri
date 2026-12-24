// Investment agreements: the record of what was agreed (amount, model, terms,
// schedule), its versions, the signed copy, and where it stands. RNI records and
// tracks; it does not draft or vouch for the legal validity of any agreement.
// Mounted at /api/investments/agreements. /provider and /investor are the two parties' doors.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const { InvestmentAgreement, InvestmentEnquiry, InvestmentOpportunity, InvestmentDocument, AGREEMENT_KINDS, ENQUIRY_ENDED } = require('../models/Investment');
const core = require('../services/investment/core');
const A = require('../services/investment/agreement');
const E = require('../services/investment/enquiry');
const docs = require('../services/investment/documents');
const { MoneyError } = require('../services/investment/money');
const { cleanTerms } = require('../services/investment/opportunity');
const { notify } = require('../services/notify');
const { requireAuth } = require('../middleware/auth');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const MAX_VERSIONS = 200;
const MAX_AGREEMENT_DOCS = 20;
const paged = (data, total, { page, limit }) => ({ data, page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) });
const parse = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) { const i = r.error.issues[0]; throw new HttpError(400, `${i.path.join('.') || 'Request'}: ${i.message}`); }
  return r.data;
};
const guarded = (fn) => asyncHandler(async (req, res, next) => {
  try { return await fn(req, res, next); } catch (e) { if (e instanceof MoneyError) throw new HttpError(400, e.message); throw e; }
});
const tell = (user_id, title, body, link) => notify({ user_id, kind: 'investment', title, body, link }).catch(() => {});
const POPULATE = [
  { path: 'opportunity', select: 'title projectName slug totalInvestmentPaise minInvestmentPaise maxInvestmentPaise startDate durationMonths' },
  { path: 'enquiry', select: 'enquiryId' }, { path: 'investor', select: 'name' }, { path: 'provider', select: 'name companyName' },
];
const providerLink = (a) => `/dashboard/provider/investments/agreements/${a._id}`;
const investorLink = (a) => `/dashboard/investor/agreements/${a._id}`;
const idOf = (v) => v._id || v;
const withDocs = async (a, side) => A.shape(a, { side, docs: (await InvestmentDocument.find({ agreement: a._id, scope: 'agreement' }).sort({ createdAt: -1 }).lean()).map((d) => ({ ...docs.shape(d, { reviewer: true }), mine: false })) });
const KINDS_ENQUIRY_CAN_START = ['contacted', 'meeting_scheduled', 'discussion', 'negotiation', 'agreement_pending'];

async function loadFor(req, side) {
  const where = { _id: id.parse(req.params.id), [side]: req.user._id };
  if (side === 'investor') where.$or = [{ status: { $in: ['sent_for_signature', 'signed', 'active', 'completed'] } }, { status: 'terminated', 'history.to': 'sent_for_signature' }];
  const a = await InvestmentAgreement.findOne(where).populate(POPULATE);
  if (!a) throw new HttpError(404, 'Agreement not found');
  return a;
}

// signed copy plus both confirmations → signed, and the enquiry follows
async function finishIfSigned(agreement, user, role) {
  const a = await InvestmentAgreement.findById(agreement._id).populate(POPULATE);
  if (a.status !== 'sent_for_signature' || !a.confirmations.provider?.at || !a.confirmations.investor?.at) return a;
  if (!(await InvestmentDocument.exists({ agreement: a._id, scope: 'agreement', kind: 'agreement_signed' }))) return a;
  const signed = await A.move(a, 'signed', { user, role, set: { signedAt: new Date() } });
  await InvestmentEnquiry.updateOne({ _id: signed.enquiry, status: { $nin: [...ENQUIRY_ENDED, 'agreement_signed', 'investment_confirmed'] } }, {
    $set: { status: 'agreement_signed', active: true }, $push: { history: { from: null, to: 'agreement_signed', by: user._id, byRole: 'system', at: new Date(), note: `Agreement ${signed.agreementNo} signed` } },
  });
  await core.audit(user, { action: 'agreement_signed', entityType: 'InvestmentAgreement', entityId: signed._id, subject: signed.investor, from: 'sent_for_signature', to: 'signed' });
  await Promise.all([tell(signed.provider, `Agreement ${signed.agreementNo} is signed`, undefined, providerLink(signed)), tell(signed.investor, `Agreement ${signed.agreementNo} is signed`, undefined, investorLink(signed))]);
  return InvestmentAgreement.findById(signed._id).populate(POPULATE);
}

/** The routes both parties share, mounted under each door. */
function shared(r, side) {
  const other = side === 'provider' ? 'investor' : 'provider';
  const load = asyncHandler(async (req, _res, next) => { req.agr = await loadFor(req, side); next(); });
  const otherLink = side === 'provider' ? investorLink : providerLink;

  r.get('/:id', load, asyncHandler(async (req, res) => res.json({ data: await withDocs(req.agr, side) })));

  r.post('/:id/calculate', investmentLimit.calc, load, guarded(async (req, res) => {
    res.json({ data: A.runCalculation(req.agr, parse(A.calcBody, req.body || {})) });
  }));

  r.post('/:id/confirm-signed', investmentLimit.apply, load, asyncHandler(async (req, res) => {
    const a = req.agr;
    if (a.status !== 'sent_for_signature') throw new HttpError(409, 'This agreement is not awaiting signature');
    if (a.confirmations[side]?.at) throw new HttpError(409, 'You have already confirmed');
    if (!(await InvestmentDocument.exists({ agreement: a._id, scope: 'agreement', kind: 'agreement_signed' }))) throw new HttpError(409, 'Upload the signed copy of the agreement first');
    const upd = await InvestmentAgreement.findOneAndUpdate({ _id: a._id, status: 'sent_for_signature', [`confirmations.${side}.at`]: { $exists: false } }, { $set: { [`confirmations.${side}`]: { at: new Date(), by: req.user._id } } }, { new: true });
    if (!upd) throw new HttpError(409, 'The agreement changed while you were doing that. Reload and try again.');
    await core.audit(req.user, { action: `agreement_confirmed_${side}`, entityType: 'InvestmentAgreement', entityId: a._id, subject: a[other]._id });
    await tell(idOf(a[other]), `${side === 'provider' ? 'The provider' : 'The investor'} confirmed signing ${a.agreementNo}`, undefined, otherLink(a));
    res.json({ data: await withDocs(await finishIfSigned(upd, req.user, side), side) });
  }));

  r.post('/:id/decline', investmentLimit.apply, load, asyncHandler(async (req, res) => {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3).max(500) }).strict(), req.body);
    if (req.agr.status !== 'sent_for_signature') throw new HttpError(409, 'Only an agreement awaiting signature can be declined');
    const upd = await A.move(req.agr, 'terminated', { user: req.user, role: side, note: reason });
    await core.audit(req.user, { action: 'agreement_declined', entityType: 'InvestmentAgreement', entityId: upd._id, subject: req.agr[other]._id, from: 'sent_for_signature', to: 'terminated', reason });
    await tell(idOf(req.agr[other]), `Agreement ${upd.agreementNo} was declined`, reason, otherLink(upd));
    res.json({ data: await withDocs(await InvestmentAgreement.findById(upd._id).populate(POPULATE), side) });
  }));

  // files: the draft and signed copies, encrypted; only the two parties and RNI open them
  r.post('/:id/documents', investmentLimit.upload, load, docs.uploadOne, guarded(async (req, res) => {
    const a = req.agr;
    const allowed = side === 'provider' ? ['draft', 'sent_for_signature'] : ['sent_for_signature'];
    if (!allowed.includes(a.status)) throw new HttpError(409, side === 'provider' ? 'Files can be added while the agreement is a draft or awaiting signature' : 'Files can be added while the agreement awaits signature');
    const { kind, label } = parse(z.object({ kind: z.enum(AGREEMENT_KINDS), label: z.string().trim().max(120).optional() }).strict(), req.body);
    if (kind === 'agreement_signed' && a.status !== 'sent_for_signature') throw new HttpError(409, 'The signed copy is uploaded once the agreement is sent for signature');
    if (a.confirmations.provider?.at || a.confirmations.investor?.at) throw new HttpError(409, 'A party has already confirmed signing; no more files can be added');
    if ((await InvestmentDocument.countDocuments({ agreement: a._id, scope: 'agreement' })) >= MAX_AGREEMENT_DOCS) throw new HttpError(409, 'Too many files on this agreement');
    const d = await docs.create(req.file, { scope: 'agreement', agreement: a._id, opportunity: idOf(a.opportunity), owner: req.user._id, kind, label, visibility: 'private' });
    await core.audit(req.user, { action: 'agreement_document_uploaded', entityType: 'InvestmentAgreement', entityId: a._id, subject: idOf(a[other]), reason: kind });
    await tell(idOf(a[other]), `A file was added to agreement ${a.agreementNo}`, kind.replace('agreement_', '').replace('_', ' '), otherLink(a));
    res.status(201).json({ data: docs.shape(d.toObject(), { reviewer: true }) });
  }));
  const docOf = async (req) => {
    const d = await InvestmentDocument.findOne({ _id: id.parse(req.params.docId), agreement: req.agr._id, scope: 'agreement' });
    if (!d) throw new HttpError(404, 'Document not found');
    return d;
  };
  r.get('/:id/documents/:docId/file', load, asyncHandler(async (req, res) => docs.open(req, res, await docOf(req), idOf(req.agr.investor))));
  r.delete('/:id/documents/:docId', load, asyncHandler(async (req, res) => {
    const d = await docOf(req);
    if (String(d.owner) !== String(req.user._id)) throw new HttpError(403, 'Only the person who added a file can remove it');
    if (req.agr.confirmations.provider?.at || req.agr.confirmations.investor?.at || !['draft', 'sent_for_signature'].includes(req.agr.status)) throw new HttpError(409, 'This file can no longer be removed');
    await docs.remove(d);
    res.json({ message: 'File removed' });
  }));

  require('./investment-ledger.routes').mount(r, side, load);
}

/* ============================================================ provider */
const provider = require('express').Router();
provider.use(requireAuth, core.requireInvestmentRole('provider'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

provider.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { provider: req.user._id };
  if (req.query.status) filter.status = String(req.query.status);
  const [rows, total] = await Promise.all([
    InvestmentAgreement.find(filter).sort({ updatedAt: -1 }).skip(p.offset).limit(p.limit).populate(POPULATE).lean(),
    InvestmentAgreement.countDocuments(filter),
  ]);
  res.json(paged(rows.map((a) => A.shape(a, { side: 'provider' })), total, p));
}));

provider.post('/', investmentLimit.apply, guarded(async (req, res) => {
  const { enquiryId, ...patch } = parse(A.createInput, req.body);
  const enq = await InvestmentEnquiry.findOne({ _id: enquiryId, provider: req.user._id });
  if (!enq) throw new HttpError(404, 'Enquiry not found');
  if (!enq.active || !KINDS_ENQUIRY_CAN_START.includes(enq.status)) throw new HttpError(409, 'An agreement can be started once you have been in contact with the investor, and while the enquiry is open');
  const opp = await InvestmentOpportunity.findById(enq.opportunity).lean();
  if (!opp || ['draft', 'rejected', 'closed'].includes(opp.status)) throw new HttpError(409, 'This opportunity can no longer take agreements');
  const base = {
    amountPaise: enq.amountPaise, startDate: opp.startDate, durationMonths: opp.durationMonths, terms: opp.terms ? cleanTerms(opp.terms.toObject ? opp.terms.toObject() : opp.terms) : undefined, schedule: [],
  };
  base.maturityDate = opp.startDate ? A.addMonths(opp.startDate, opp.durationMonths) : undefined;
  const current = A.mergeTerms(base, patch);
  if (current.terms?.model === 'fixed_return' && !(await core.getSettings()).flags?.fixedReturnListings) throw new HttpError(400, 'Fixed-return arrangements are not enabled on RNI');
  const now = new Date();
  let a;
  for (let i = 0; i < 4 && !a; i += 1) {
    try {
      a = await InvestmentAgreement.create({
        agreementNo: A.newAgreementNo(), opportunity: opp._id, enquiry: enq._id, investor: enq.investor, provider: req.user._id, current, version: 1, status: 'draft',
        versions: [{ version: 1, snapshot: A.snapshot(current), by: req.user._id, at: now, reason: 'Created from enquiry' }],
        history: [{ from: null, to: 'draft', by: req.user._id, byRole: 'provider', at: now }],
      });
    } catch (e) {
      if (e.code !== 11000) throw e;
      if (e.keyPattern?.agreementNo) continue;
      throw new HttpError(409, 'This enquiry already has an agreement');
    }
  }
  if (!a) throw new HttpError(500, 'Could not create the agreement. Please try again.');
  if (['contacted', 'meeting_scheduled', 'discussion', 'negotiation'].includes(enq.status)) await E.move(enq, 'agreement_pending', { user: req.user, role: 'provider', note: `Agreement ${a.agreementNo} started` }).catch(() => {});
  await core.audit(req.user, { action: 'agreement_created', entityType: 'InvestmentAgreement', entityId: a._id, subject: enq.investor, to: 'draft' });
  res.status(201).json({ data: await withDocs(await InvestmentAgreement.findById(a._id).populate(POPULATE), 'provider') });
}));

shared(provider, 'provider');

provider.put('/:id', investmentLimit.apply, guarded(async (req, res) => {
  const a = await loadFor(req, 'provider');
  if (a.status !== 'draft') throw new HttpError(409, 'Terms can be changed only while the agreement is a draft. Withdraw it from review to edit.');
  const { changeNote, ...patch } = parse(A.editInput, req.body);
  if (!Object.keys(patch).length) throw new HttpError(400, 'Nothing to change');
  const current = A.mergeTerms(a.current, patch);
  if (current.terms?.model === 'fixed_return' && !(await core.getSettings()).flags?.fixedReturnListings) throw new HttpError(400, 'Fixed-return arrangements are not enabled on RNI');
  const version = a.version + 1;
  if (a.versions.length >= MAX_VERSIONS) throw new HttpError(409, 'This agreement has too many versions');
  // the version number is in the write: two saves at once cannot both become the same version
  const upd = await InvestmentAgreement.findOneAndUpdate({ _id: a._id, status: 'draft', version: a.version }, { $set: { current, version }, $push: { versions: { version, snapshot: A.snapshot(current), by: req.user._id, at: new Date(), reason: changeNote } } }, { new: true }).populate(POPULATE);
  if (!upd) throw new HttpError(409, 'The agreement changed while you were doing that. Reload and try again.');
  await core.audit(req.user, { action: 'agreement_edited', entityType: 'InvestmentAgreement', entityId: a._id, subject: idOf(a.investor), changes: { version, fields: Object.keys(patch) }, reason: changeNote });
  res.json({ data: await withDocs(upd, 'provider') });
}));

provider.post('/:id/submit', investmentLimit.apply, guarded(async (req, res) => {
  const a = await loadFor(req, 'provider');
  if (a.status !== 'draft') throw new HttpError(409, 'Only a draft can be submitted for review');
  const opp = await InvestmentOpportunity.findById(idOf(a.opportunity)).lean();
  const missing = A.problems(a.current, { opportunity: opp, fixedReturnAllowed: !!(await core.getSettings()).flags?.fixedReturnListings });
  if (missing.length) return res.status(422).json({ message: 'Complete these before submitting', missing });
  if ((await A.committed(opp._id, a._id)) + a.current.amountPaise > opp.totalInvestmentPaise) throw new HttpError(409, 'Together with the other agreements, this would be more than the total investment the opportunity seeks');
  const upd = await A.move(a, 'pending_review', { user: req.user, role: 'provider', set: { reviewNote: null } });
  await core.audit(req.user, { action: 'agreement_submitted', entityType: 'InvestmentAgreement', entityId: a._id, subject: idOf(a.investor), from: 'draft', to: 'pending_review' });
  const admins = await User.find({ role: 'admin', status: 'active' }).select('_id').lean();
  await Promise.all(admins.map((x) => tell(x._id, `Agreement ${a.agreementNo} needs review`, undefined, '/dashboard/admin/investments')));
  res.json({ data: await withDocs(await InvestmentAgreement.findById(upd._id).populate(POPULATE), 'provider') });
}));

provider.post('/:id/withdraw', investmentLimit.apply, asyncHandler(async (req, res) => {
  const a = await loadFor(req, 'provider');
  if (a.status !== 'pending_review') throw new HttpError(409, 'Only an agreement awaiting RNI review can be withdrawn');
  const upd = await A.move(a, 'draft', { user: req.user, role: 'provider', note: 'Withdrawn from review' });
  await core.audit(req.user, { action: 'agreement_withdrawn', entityType: 'InvestmentAgreement', entityId: a._id, subject: idOf(a.investor), from: 'pending_review', to: 'draft' });
  res.json({ data: await withDocs(await InvestmentAgreement.findById(upd._id).populate(POPULATE), 'provider') });
}));

/* ============================================================ investor */
const investor = require('express').Router();
investor.use(requireAuth, core.requireInvestmentRole('investor'), (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
investor.get('/', asyncHandler(async (req, res) => {
  const p = paginate(req.query);
  const filter = { investor: req.user._id, $or: [{ status: { $in: ['sent_for_signature', 'signed', 'active', 'completed'] } }, { status: 'terminated', 'history.to': 'sent_for_signature' }] };
  const [rows, total] = await Promise.all([
    InvestmentAgreement.find(filter).sort({ updatedAt: -1 }).skip(p.offset).limit(p.limit).populate(POPULATE).lean(),
    InvestmentAgreement.countDocuments(filter),
  ]);
  res.json(paged(rows.map((a) => A.shape(a, { side: 'investor' })), total, p));
}));
shared(investor, 'investor');

router.use('/provider', (req, res, next) => provider(req, res, next));
router.use('/investor', (req, res, next) => investor(req, res, next));
module.exports = router;
