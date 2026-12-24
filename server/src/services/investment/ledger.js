// Payments and returns: what was recorded, what the other party has verified, and
// what is still outstanding. RNI keeps the record only; it never holds or moves
// money. Only VERIFIED transactions count as paid; a recorded one is "pending".
const crypto = require('crypto');
const { z } = require('zod');
const { InvestmentTransaction, InvestmentReturnRecord, InvestmentAgreement, InvestmentEnquiry, TX_KINDS, TX_MODES, TX_OPEN, ENQUIRY_ENDED } = require('../../models/Investment');
const { calculate, settle } = require('./engine');
const { calcBody, fixedInputs, move } = require('./agreement');
const { HttpError } = require('../../utils/helpers');

const MAX_PAISE = 1e13; // ₹1,000 crore for one payment: keeps every sum an exact integer
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use a date like 2027-03-31').refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
const amount = z.coerce.number().int('Amount must be a whole number of paise').min(1).max(MAX_PAISE);

const txInput = z.object({
  kind: z.enum(TX_KINDS), amountPaise: amount, paidOn: date, mode: z.enum(TX_MODES),
  reference: z.string().trim().max(80).optional(), note: z.string().trim().max(300).optional(),
  returnRecordId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid return record').optional(),
}).strict();
const decisionInput = z.object({ decision: z.enum(['verify', 'reject']), note: z.string().trim().max(500).optional() }).strict();
const returnInput = calcBody.extend({
  kind: z.enum(['return', 'repayment']).default('return'),
  periodKey: z.string().trim().min(1).max(40), label: z.string().trim().max(120).optional(), dueDate: date.optional(),
  scheduleIndex: z.number().int().min(0).max(59).optional(),
}).strict();

const newTxnId = () => `TXN-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
/** Who is paid in each kind: an investment goes to the provider, a return or repayment to the investor. */
const receiverOf = (kind) => (kind === 'investment' ? 'provider' : 'investor');
const payerOf = (kind) => (kind === 'investment' ? 'investor' : 'provider');

async function sumBy(match, groupKey) {
  const rows = await InvestmentTransaction.aggregate([{ $match: match }, { $group: { _id: groupKey, total: { $sum: '$amountPaise' } } }]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r.total]));
}

/** Verified and pending totals for one agreement, per kind and per return record. */
async function totals(agreementId) {
  const [verified, pending] = await Promise.all([
    sumBy({ agreement: agreementId, status: 'verified' }, '$kind'),
    sumBy({ agreement: agreementId, status: 'recorded' }, '$kind'),
  ]);
  return { verified, pending };
}

async function recordFigures(agreementId) {
  const [records, verified, pending] = await Promise.all([
    InvestmentReturnRecord.find({ agreement: agreementId, status: 'open' }).sort({ dueDate: 1, createdAt: 1 }).lean(),
    sumBy({ agreement: agreementId, status: 'verified', returnRecord: { $ne: null } }, '$returnRecord'),
    sumBy({ agreement: agreementId, status: 'recorded', returnRecord: { $ne: null } }, '$returnRecord'),
  ]);
  const now = Date.now();
  return records.map((r) => {
    const got = verified[String(r._id)] || 0;
    const s = settle(r.duePaise, got ? [got] : []);
    const outstanding = Number(s.outstandingPaise);
    return {
      id: String(r._id), kind: r.kind, periodKey: r.periodKey, label: r.label || null, dueDate: r.dueDate || null, model: r.model, agreementVersion: r.agreementVersion,
      duePaise: r.duePaise, receivedPaise: got, pendingPaise: pending[String(r._id)] || 0, outstandingPaise: outstanding,
      settled: s.settled, overdue: outstanding > 0 && !!r.dueDate && new Date(r.dueDate).getTime() < now,
      steps: r.steps || [], createdAt: r.createdAt,
    };
  });
}

/** The full picture for an agreement: money in, returns due, returns received, what is overdue. */
async function summary(a) {
  const [t, records] = await Promise.all([totals(a._id), recordFigures(a._id)]);
  const agreed = a.current?.amountPaise || 0;
  const inVerified = t.verified.investment || 0;
  const outVerified = (t.verified.return || 0) + (t.verified.repayment || 0);
  return {
    investment: { agreedPaise: agreed, receivedPaise: inVerified, pendingPaise: t.pending.investment || 0, remainingPaise: Math.max(0, agreed - inVerified) },
    returns: {
      duePaise: records.reduce((n, r) => n + r.duePaise, 0), receivedPaise: outVerified, pendingPaise: (t.pending.return || 0) + (t.pending.repayment || 0),
      outstandingPaise: records.reduce((n, r) => n + r.outstandingPaise, 0), overdueCount: records.filter((r) => r.overdue).length,
    },
    records,
  };
}

function shapeTx(t, viewerRole) {
  const o = t.toObject ? t.toObject() : t;
  return {
    id: String(o._id), txnId: o.txnId, kind: o.kind, amountPaise: o.amountPaise, paidOn: o.paidOn, mode: o.mode, reference: o.reference || null, note: o.note || null,
    returnRecordId: o.returnRecord ? String(o.returnRecord) : null, status: o.status, recordedByRole: o.recordedByRole, createdAt: o.createdAt,
    decidedByRole: o.decidedByRole || null, decidedAt: o.decidedAt || null, decisionNote: o.decisionNote || null, hasProof: !!o.proof,
    // what this viewer may do next
    canVerify: o.status === 'recorded' && viewerRole === receiverOf(o.kind), canVoid: o.status === 'recorded' && viewerRole === o.recordedByRole,
  };
}

/** Creates a return record from the agreement's agreed terms and the period's figures; the engine does the arithmetic. */
function dueForRecord(a, body) {
  const c = a.current; const t = c.terms;
  if (t.model === 'fixed_return') {
    if (body.scheduleIndex !== undefined) {
      const s = c.schedule?.[body.scheduleIndex];
      if (!s || s.kind !== body.kind) throw new HttpError(400, `That schedule line is not a ${body.kind}`);
      return { duePaise: s.amountPaise, steps: [{ label: s.label, formula: 'as scheduled in the agreement', amountPaise: String(s.amountPaise) }], inputs: { scheduleIndex: body.scheduleIndex }, dueDate: body.dueDate || s.dueDate };
    }
    const r = calculate('fixed_return', fixedInputs(c));
    const due = Number(body.kind === 'return' ? r.returnPaise : r.principalReturnedPaise);
    return { duePaise: due, steps: r.steps, inputs: { whole: true }, dueDate: body.dueDate };
  }
  if (body.kind === 'repayment') throw new HttpError(400, 'Return of capital is recorded only for fixed-return agreements');
  if (body.eligibleRevenuePaise === undefined) throw new HttpError(400, 'Enter the eligible revenue for the period');
  const { eligibleRevenuePaise, deductions, eligibleCosts, adjustments } = body;
  const r = calculate(t.model, { eligibleRevenuePaise, deductions, eligibleCosts, adjustments, sharePercent: t.sharePercent });
  return { duePaise: Number(r.returnPaise), steps: r.steps, inputs: { eligibleRevenuePaise, deductions, eligibleCosts, adjustments }, dueDate: body.dueDate };
}

/** First verified investment payment puts the agreement in force and confirms the investment on the enquiry. */
async function activateIfFunded(agreement, user, role) {
  const a = await InvestmentAgreement.findById(agreement._id);
  if (a.status !== 'signed') return a;
  let upd;
  try { upd = await move(a, 'active', { user, role, note: 'First investment payment verified', set: { activatedAt: new Date() } }); } catch (e) { if (e.status === 409) return InvestmentAgreement.findById(a._id); throw e; }
  await InvestmentEnquiry.updateOne({ _id: a.enquiry, status: { $nin: [...ENQUIRY_ENDED, 'investment_confirmed'] } }, {
    $set: { status: 'investment_confirmed', active: true }, $push: { history: { from: null, to: 'investment_confirmed', by: user._id, byRole: 'system', at: new Date(), note: `Investment payment verified on ${a.agreementNo}` } },
  });
  return upd;
}

const OPEN_FILTER = { status: { $in: TX_OPEN } };

module.exports = { MAX_PAISE, txInput, decisionInput, returnInput, newTxnId, receiverOf, payerOf, totals, summary, shapeTx, dueForRecord, activateIfFunded, OPEN_FILTER, sumBy, recordFigures };
