// Payments, returns and completion on one agreement. RNI is the record-keeper
// only: the investor and provider move money directly between themselves, one
// records it and the other verifies it, and only verified amounts are counted.
// Mounted by investment-agreement.routes.js inside both parties' doors.
const mongoose = require('mongoose');
const { InvestmentAgreement, InvestmentEnquiry, InvestmentTransaction, InvestmentReturnRecord, InvestmentDocument, ENQUIRY_ENDED } = require('../models/Investment');
const core = require('../services/investment/core');
const L = require('../services/investment/ledger');
const A = require('../services/investment/agreement');
const docs = require('../services/investment/documents');
const { calculate, settle } = require('../services/investment/engine');
const { MoneyError } = require('../services/investment/money');
const { notify } = require('../services/notify');
const { investmentLimit } = require('../middleware/rateLimits');
const { asyncHandler, HttpError, objectId } = require('../utils/helpers');

const id = objectId('Invalid id');
const idOf = (v) => v._id || v;
const MAX_RECORDS = 240;
const parse = (schema, body) => {
  const r = schema.safeParse(body);
  if (!r.success) { const i = r.error.issues[0]; throw new HttpError(400, `${i.path.join('.') || 'Request'}: ${i.message}`); }
  return r.data;
};
const guarded = (fn) => asyncHandler(async (req, res, next) => {
  try { return await fn(req, res, next); } catch (e) { if (e instanceof MoneyError) throw new HttpError(400, e.message); throw e; }
});
const tell = (user_id, title, body, link) => notify({ user_id, kind: 'investment', title, body, link }).catch(() => {});
const linkFor = (side, a) => (side === 'provider' ? `/dashboard/provider/investments/agreements/${a._id}` : `/dashboard/investor/agreements/${a._id}`);
const money = (n) => `₹${(n / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** What may be recorded now, given where the agreement stands. */
function assertOpenForKind(a, kind) {
  const ok = kind === 'investment' ? ['signed', 'active'].includes(a.status) : a.status === 'active';
  if (!ok) throw new HttpError(409, kind === 'investment' ? 'Investment payments can be recorded once the agreement is signed' : 'Returns can be recorded once the investment is confirmed and the agreement is active');
}

/** Counts of open (recorded or verified) amounts, to keep a payment within what the agreement or the return record allows. */
async function openTotal(filter) {
  const r = await InvestmentTransaction.aggregate([{ $match: { ...filter, ...L.OPEN_FILTER } }, { $group: { _id: null, n: { $sum: '$amountPaise' } } }]);
  return r[0]?.n || 0;
}

async function ledgerFor(a, side, user) {
  const [summary, txs] = await Promise.all([L.summary(a), InvestmentTransaction.find({ agreement: a._id }).sort({ createdAt: -1 }).limit(500).lean()]);
  return { summary, transactions: txs.map((t) => L.shapeTx(t, side)), canRecordInvestment: side === 'investor' && ['signed', 'active'].includes(a.status), canRecordReturn: side === 'provider' && a.status === 'active',
    notice: 'RNI does not receive, hold or pay out money. These are records of payments made directly between the investor and the provider, and only amounts the other party has verified are counted.', status: a.status };
}

function mount(r, side, load) {
  const other = side === 'provider' ? 'investor' : 'provider';
  const get = async (req) => (await InvestmentAgreement.findById(req.agr._id));

  r.get('/:id/ledger', load, asyncHandler(async (req, res) => res.json({ data: await ledgerFor(req.agr, side, req.user) })));

  r.post('/:id/transactions', investmentLimit.upload, load, docs.uploadOne, guarded(async (req, res) => {
    const a = await get(req);
    const b = parse(L.txInput, req.body || {});
    if (L.payerOf(b.kind) !== side) throw new HttpError(403, b.kind === 'investment' ? 'The investor records their own investment payments' : 'The provider records returns and repayments they have paid');
    assertOpenForKind(a, b.kind);
    const paidOn = new Date(b.paidOn);
    if (paidOn.getTime() > Date.now() + 86400000) throw new HttpError(400, 'The payment date cannot be in the future');
    if (paidOn.getTime() < new Date('2000-01-01').getTime()) throw new HttpError(400, 'Check the payment date');
    let rec = null;
    if (b.kind === 'investment') {
      if (b.returnRecordId) throw new HttpError(400, 'An investment payment is not linked to a return record');
      if ((await openTotal({ agreement: a._id, kind: 'investment' })) + b.amountPaise > a.current.amountPaise) throw new HttpError(409, `This would be more than the agreed investment of ${money(a.current.amountPaise)}`);
    } else {
      if (!b.returnRecordId) throw new HttpError(400, 'Choose the return record this payment is for');
      rec = await InvestmentReturnRecord.findOne({ _id: b.returnRecordId, agreement: a._id, status: 'open', kind: b.kind });
      if (!rec) throw new HttpError(404, 'Return record not found');
      if ((await openTotal({ returnRecord: rec._id })) + b.amountPaise > rec.duePaise) throw new HttpError(409, `This would be more than the ${money(rec.duePaise)} due on that record`);
    }
    const _id = new mongoose.Types.ObjectId();
    let proof = null;
    if (req.file) proof = await docs.create(req.file, { scope: 'payment', kind: 'payment_proof', agreement: a._id, transaction: _id, opportunity: a.opportunity, owner: req.user._id, visibility: 'private', label: 'Payment proof' });
    let t;
    try {
      for (let i = 0; i < 4 && !t; i += 1) {
        try {
          t = await InvestmentTransaction.create({
            _id, txnId: L.newTxnId(), agreement: a._id, opportunity: a.opportunity, investor: a.investor, provider: a.provider, kind: b.kind, returnRecord: rec?._id, amountPaise: b.amountPaise,
            paidOn, mode: b.mode, reference: b.reference || undefined, refKey: b.reference ? b.reference.toLowerCase() : undefined, note: b.note, recordedBy: req.user._id, recordedByRole: side, proof: proof?._id,
          });
        } catch (e) { if (e.code === 11000 && e.keyPattern?.txnId) continue; throw e; }
      }
    } catch (e) {
      if (proof) await docs.remove(proof).catch(() => {});
      if (e.code === 11000) throw new HttpError(409, 'A payment with that reference is already recorded on this agreement');
      throw e;
    }
    if (!t) { if (proof) await docs.remove(proof).catch(() => {}); throw new HttpError(500, 'Could not record the payment. Please try again.'); }
    await core.audit(req.user, { action: 'payment_recorded', entityType: 'InvestmentTransaction', entityId: t._id, subject: idOf(a[other]), changes: { agreement: a.agreementNo, kind: b.kind, amountPaise: b.amountPaise }, to: 'recorded' });
    await tell(a[other], `A payment was recorded on ${a.agreementNo}`, `${money(b.amountPaise)} — please check and verify it`, linkFor(other, a));
    res.status(201).json({ data: L.shapeTx(t, side) });
  }));

  const txOf = async (req) => {
    const t = await InvestmentTransaction.findOne({ _id: id.parse(req.params.tid), agreement: req.agr._id });
    if (!t) throw new HttpError(404, 'Payment not found');
    return t;
  };

  // the receiving party confirms or disputes it
  r.post('/:id/transactions/:tid/decision', investmentLimit.apply, load, guarded(async (req, res) => {
    const { decision, note } = parse(L.decisionInput, req.body || {});
    const t = await txOf(req);
    if (L.receiverOf(t.kind) !== side) throw new HttpError(403, t.kind === 'investment' ? 'The provider verifies investment payments' : 'The investor verifies returns and repayments');
    if (decision === 'reject' && !note) throw new HttpError(400, 'Say why you are rejecting this payment');
    const a = await get(req);
    if (decision === 'verify') await assertCanVerify(t);
    const upd = await InvestmentTransaction.findOneAndUpdate({ _id: t._id, status: 'recorded' }, { $set: { status: decision === 'verify' ? 'verified' : 'rejected', open: decision === 'verify', decidedBy: req.user._id, decidedByRole: side, decidedAt: new Date(), decisionNote: note } }, { new: true });
    if (!upd) throw new HttpError(409, 'That payment was already decided. Reload and check.');
    await core.audit(req.user, { action: `payment_${decision === 'verify' ? 'verified' : 'rejected'}`, entityType: 'InvestmentTransaction', entityId: t._id, subject: idOf(a[other]), from: 'recorded', to: upd.status, reason: note });
    if (decision === 'verify' && t.kind === 'investment') await L.activateIfFunded(a, req.user, side);
    await tell(t.recordedBy, `Your payment on ${a.agreementNo} was ${decision === 'verify' ? 'verified' : 'rejected'}`, note, linkFor(other, a));
    res.json({ data: L.shapeTx(upd, side), ledger: await ledgerFor(await get(req), side, req.user) });
  }));

  r.post('/:id/transactions/:tid/void', investmentLimit.apply, load, asyncHandler(async (req, res) => {
    const t = await txOf(req);
    if (t.recordedByRole !== side) throw new HttpError(403, 'Only the person who recorded a payment can withdraw it');
    const upd = await InvestmentTransaction.findOneAndUpdate({ _id: t._id, status: 'recorded' }, { $set: { status: 'void', open: false, decidedBy: req.user._id, decidedByRole: side, decidedAt: new Date() } }, { new: true });
    if (!upd) throw new HttpError(409, 'Only a payment awaiting verification can be withdrawn');
    await core.audit(req.user, { action: 'payment_withdrawn', entityType: 'InvestmentTransaction', entityId: t._id, subject: idOf(req.agr[other]), from: 'recorded', to: 'void' });
    res.json({ data: L.shapeTx(upd, side) });
  }));

  r.get('/:id/transactions/:tid/proof', load, asyncHandler(async (req, res) => {
    const t = await txOf(req);
    const d = t.proof && await InvestmentDocument.findOne({ _id: t.proof, scope: 'payment', transaction: t._id });
    if (!d) throw new HttpError(404, 'No proof was attached');
    await docs.open(req, res, d, idOf(req.agr[other]));
  }));

  if (side !== 'provider') return;

  // the provider states what is due for a period; the engine does the sum
  r.post('/:id/returns', investmentLimit.apply, load, guarded(async (req, res) => {
    const a = await get(req);
    if (a.status !== 'active') throw new HttpError(409, 'Returns are recorded once the agreement is active');
    const b = parse(L.returnInput, req.body || {});
    if ((await InvestmentReturnRecord.countDocuments({ agreement: a._id })) >= MAX_RECORDS) throw new HttpError(409, 'Too many return records on this agreement');
    const d = L.dueForRecord(a, b);
    if (!Number.isSafeInteger(d.duePaise) || d.duePaise < 0 || d.duePaise > L.MAX_PAISE) throw new HttpError(400, 'The amount due is out of range');
    if (d.duePaise === 0) throw new HttpError(409, 'Nothing is due for that period under the agreed terms, so no record is needed');
    let rec;
    try {
      rec = await InvestmentReturnRecord.create({ agreement: a._id, opportunity: a.opportunity, investor: a.investor, provider: a.provider, kind: b.kind, periodKey: b.periodKey, label: b.label, dueDate: d.dueDate ? new Date(d.dueDate) : undefined,
        agreementVersion: a.version, model: a.current.terms.model, inputs: d.inputs, steps: d.steps, duePaise: d.duePaise, createdBy: req.user._id });
    } catch (e) { if (e.code === 11000) throw new HttpError(409, 'There is already a record for that period'); throw e; }
    await core.audit(req.user, { action: 'return_record_created', entityType: 'InvestmentReturnRecord', entityId: rec._id, subject: idOf(a.investor), changes: { agreement: a.agreementNo, period: b.periodKey, duePaise: d.duePaise } });
    await tell(a.investor, `A ${b.kind === 'return' ? 'return' : 'repayment'} is due on ${a.agreementNo}`, `${money(d.duePaise)} for ${b.label || b.periodKey}`, linkFor('investor', a));
    res.status(201).json({ data: await ledgerFor(a, side, req.user) });
  }));

  r.post('/:id/returns/:rid/cancel', investmentLimit.apply, load, asyncHandler(async (req, res) => {
    const rec = await InvestmentReturnRecord.findOne({ _id: id.parse(req.params.rid), agreement: req.agr._id, status: 'open' });
    if (!rec) throw new HttpError(404, 'Return record not found');
    if (await InvestmentTransaction.exists({ returnRecord: rec._id, status: { $in: ['recorded', 'verified'] } })) throw new HttpError(409, 'This record has payments against it and cannot be cancelled');
    const upd = await InvestmentReturnRecord.findOneAndUpdate({ _id: rec._id, status: 'open' }, { $set: { status: 'cancelled', cancelledAt: new Date() } });
    if (!upd) throw new HttpError(409, 'That record already changed. Reload and check.');
    await core.audit(req.user, { action: 'return_record_cancelled', entityType: 'InvestmentReturnRecord', entityId: rec._id, subject: idOf(req.agr.investor) });
    res.json({ data: await ledgerFor(req.agr, side, req.user) });
  }));

  // an agreement ends only once what was agreed has been settled
  r.post('/:id/complete', investmentLimit.apply, guarded(async (req, res) => {
    const a = await InvestmentAgreement.findOne({ _id: id.parse(req.params.id), provider: req.user._id });
    if (!a) throw new HttpError(404, 'Agreement not found');
    await assertCanComplete(a);
    const upd = await A.move(a, 'completed', { user: req.user, role: 'provider', set: { completedAt: new Date() } });
    await closeEnquiry(upd, req.user);
    await core.audit(req.user, { action: 'agreement_completed', entityType: 'InvestmentAgreement', entityId: a._id, subject: a.investor, from: 'active', to: 'completed' });
    await tell(a.investor, `Agreement ${a.agreementNo} is complete`, undefined, linkFor('investor', a));
    res.json({ data: await ledgerFor(upd, side, req.user) });
  }));
}

async function assertCanVerify(t) {
  const filter = t.kind === 'investment' ? { agreement: t.agreement, kind: 'investment' } : { returnRecord: t.returnRecord };
  const verified = await InvestmentTransaction.aggregate([{ $match: { ...filter, status: 'verified' } }, { $group: { _id: null, n: { $sum: '$amountPaise' } } }]);
  const limit = t.kind === 'investment' ? (await InvestmentAgreement.findById(t.agreement).select('current.amountPaise').lean())?.current?.amountPaise : (await InvestmentReturnRecord.findById(t.returnRecord).select('duePaise').lean())?.duePaise;
  if (!limit || (verified[0]?.n || 0) + t.amountPaise > limit) throw new HttpError(409, 'Verifying this would count more than the agreed or due amount');
}

/** Everything agreed is settled, and nothing is waiting on a verification. */
async function assertCanComplete(a) {
  if (a.status !== 'active') throw new HttpError(409, 'Only an active agreement can be completed');
  if (new Date(a.current.maturityDate).getTime() > Date.now()) throw new HttpError(409, 'The agreement reaches maturity on ' + new Date(a.current.maturityDate).toISOString().slice(0, 10) + '. It can be completed after that date.');
  if (await InvestmentTransaction.exists({ agreement: a._id, status: 'recorded' })) throw new HttpError(409, 'Some payments are still waiting to be verified');
  const figures = await L.recordFigures(a._id);
  if (figures.some((r) => !r.settled)) throw new HttpError(409, 'Some returns are not fully paid yet');
  if (a.current.terms?.model === 'fixed_return') {
    const total = Number(calculate('fixed_return', A.fixedInputs(a.current)).totalPayablePaise);
    const t = await L.totals(a._id);
    const got = (t.verified.return || 0) + (t.verified.repayment || 0);
    if (!settle(total, got ? [got] : []).settled) throw new HttpError(409, 'The fixed return and the capital have not been fully paid and verified');
  }
}

async function closeEnquiry(a, user) {
  await InvestmentEnquiry.updateOne({ _id: a.enquiry, status: { $nin: ENQUIRY_ENDED } }, {
    $set: { status: 'closed', active: false }, $push: { history: { from: null, to: 'closed', by: user._id, byRole: 'system', at: new Date(), note: `Agreement ${a.agreementNo} completed` } },
  });
}

module.exports = { mount, assertCanComplete, assertCanVerify, closeEnquiry, ledgerFor };
