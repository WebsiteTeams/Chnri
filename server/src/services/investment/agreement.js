// Agreement rules: what may be entered, how it is checked against the one
// calculation engine, how versions are kept, and who may move a status.
const crypto = require('crypto');
const { z } = require('zod');
const { InvestmentAgreement, InvestmentEnquiry, ENQUIRY_ENDED, SCHEDULE_KINDS } = require('../../models/Investment');
const { termsInput, cleanTerms } = require('./opportunity');
const { calculate } = require('./engine');
const { MoneyError, paise } = require('./money');
const { HttpError } = require('../../utils/helpers');

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use a date like 2027-03-31').refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
const amount = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

const termsFields = z.object({
  amountPaise: amount, startDate: date, maturityDate: date, durationMonths: z.number().int().min(1).max(600),
  terms: termsInput,
  schedule: z.array(z.object({ label: z.string().trim().min(1).max(120), kind: z.enum(SCHEDULE_KINDS), dueDate: date, amountPaise: amount }).strict()).max(60),
}).partial().strict();
const editInput = termsFields.extend({ changeNote: z.string().trim().max(300).optional() }).strict();
const createInput = termsFields.extend({ enquiryId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid enquiry') }).strict();

const newAgreementNo = () => `AGR-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
const addMonths = (d, n) => { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; };

/** Fixed-return calculation inputs from an agreement's stored terms. */
const fixedInputs = (c) => ({ principalPaise: c.amountPaise, ratePercent: c.terms.ratePercent, period: c.terms.period, durationMonths: c.durationMonths, method: 'simple' });

/** What is missing or inconsistent before an agreement can go to review. */
function problems(c, { opportunity, fixedReturnAllowed }) {
  const p = [];
  const need = (ok, msg) => { if (!ok) p.push(msg); };
  need(c.amountPaise, 'Agreed investment amount'); need(c.startDate, 'Start date'); need(c.maturityDate, 'Maturity date');
  if (c.amountPaise && opportunity) need(c.amountPaise >= opportunity.minInvestmentPaise && c.amountPaise <= opportunity.maxInvestmentPaise, 'Amount must be within the opportunity\'s minimum and maximum');
  if (c.startDate && c.maturityDate) need(new Date(c.startDate) < new Date(c.maturityDate), 'Maturity must be after the start date');
  const t = c.terms;
  need(t?.model, 'Investment model');
  if (t?.model === 'revenue_sharing') { need(t.sharePercent, 'Revenue share %'); need(t.revenueDefinition, 'Which revenue is counted'); }
  if (t?.model === 'net_profit_sharing') { need(t.sharePercent, 'Profit share %'); need(t.revenueDefinition, 'Which revenue is counted'); need(t.costDefinition, 'Which costs are deducted'); }
  if (t?.model === 'fixed_return') {
    need(fixedReturnAllowed, 'Fixed-return arrangements are not enabled on RNI');
    need(t.ratePercent, 'Return rate %'); need(t.period, 'Rate period');
    if (t.period && t.period !== 'one_time') need(c.durationMonths, 'Duration in months');
    if (c.amountPaise && t.ratePercent && t.period) { try { calculate('fixed_return', fixedInputs(c)); } catch (e) { if (e instanceof MoneyError) p.push(e.message); else throw e; } }
  }
  need(t?.returnFrequency, 'Return frequency'); need(t?.repaymentConditions, 'Repayment terms'); need(t?.exitConditions, 'Exit conditions');
  if (c.schedule?.length) {
    const bad = c.schedule.find((s) => c.startDate && c.maturityDate && (new Date(s.dueDate) < new Date(c.startDate) || new Date(s.dueDate) > new Date(new Date(c.maturityDate).getTime() + 366 * 86400000)));
    need(!bad, 'Every scheduled payment must fall between the start date and a year after maturity');
    const inv = c.schedule.filter((s) => s.kind === 'investment').reduce((n, s) => n + s.amountPaise, 0);
    if (inv) need(inv === c.amountPaise, 'Scheduled investment instalments must add up to the agreed amount');
  }
  return p;
}

/** Applies a validated edit to the stored terms, keeping only the chosen model's fields. */
function mergeTerms(current, patch) {
  const base = current?.toObject ? current.toObject() : { ...(current || {}) };
  const out = { ...base };
  for (const k of ['amountPaise', 'startDate', 'maturityDate', 'durationMonths', 'schedule']) if (patch[k] !== undefined) out[k] = patch[k];
  if (patch.terms) out.terms = cleanTerms(patch.terms);
  for (const k of ['startDate', 'maturityDate']) if (typeof out[k] === 'string') out[k] = new Date(out[k]);
  if (out.schedule) out.schedule = out.schedule.map((s) => ({ ...s, dueDate: new Date(s.dueDate) }));
  return out;
}

const snapshot = (c) => JSON.parse(JSON.stringify(c));

// Provider and investor actions. `from` lists the statuses it may start in.
const ACTIONS = {
  provider: {
    submit: { from: ['draft'], to: 'pending_review' },
    withdraw: { from: ['pending_review'], to: 'draft' },
    decline: { from: ['sent_for_signature'], to: 'terminated', reason: true },
  },
  investor: { decline: { from: ['sent_for_signature'], to: 'terminated', reason: true } },
  admin: {
    approve: { from: ['pending_review'], to: 'sent_for_signature' },
    return: { from: ['pending_review'], to: 'draft', reason: true },
    terminate: { from: ['draft', 'pending_review', 'sent_for_signature', 'signed', 'active'], to: 'terminated', reason: true },
  },
};

/** A status change, once: the current status is in the write. Returns the updated agreement. */
async function move(a, to, { user, role, note, set = {} }) {
  const live = !['terminated', 'completed'].includes(to);
  const updated = await InvestmentAgreement.findOneAndUpdate(
    { _id: a._id, status: a.status },
    { $set: { status: to, live, ...set }, $push: { history: { from: a.status, to, by: user._id, byRole: role, at: new Date(), note: note || undefined } } },
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'The agreement changed while you were doing that. Reload and try again.');
  return updated;
}

/** Money already promised in other agreements on this opportunity. */
async function committed(opportunityId, exceptId) {
  const rows = await InvestmentAgreement.find({ opportunity: opportunityId, _id: { $ne: exceptId }, status: { $in: ['pending_review', 'sent_for_signature', 'signed', 'active', 'completed'] } }).select('current.amountPaise').lean();
  return rows.reduce((n, r) => n + (r.current?.amountPaise || 0), 0);
}

const NOTICE = 'RNI records the agreement terms and the files you upload. It does not draft, review or verify the legal validity of an agreement. Take independent legal advice before signing.';
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

function shape(a, { docs = [], side } = {}) {
  const c = a.current || {};
  const t = c.terms || {};
  let projection = null;
  if (t.model === 'fixed_return') { try { projection = { ...calculate('fixed_return', fixedInputs(c)), kind: 'contractual_estimate' }; } catch { /* incomplete draft */ } }
  const opp = a.opportunity && a.opportunity.title !== undefined ? { id: String(a.opportunity._id), title: a.opportunity.title, projectName: a.opportunity.projectName, slug: a.opportunity.slug } : null;
  return {
    id: String(a._id), agreementNo: a.agreementNo, status: a.status, version: a.version, currency: a.currency, notice: NOTICE,
    opportunity: opp, enquiryId: a.enquiry?.enquiryId || null, enquiryRef: String(a.enquiry?._id || a.enquiry),
    investor: a.investor?.name ? { id: String(a.investor._id), name: a.investor.name } : null,
    provider: a.provider?.name ? { id: String(a.provider._id), name: a.provider.name, companyName: a.provider.companyName || null } : null,
    terms: { amountPaise: c.amountPaise, startDate: iso(c.startDate), maturityDate: iso(c.maturityDate), durationMonths: c.durationMonths || null, model: t.model, details: t,
      schedule: (c.schedule || []).map((s) => ({ label: s.label, kind: s.kind, dueDate: iso(s.dueDate), amountPaise: s.amountPaise })) },
    projection,
    confirmations: { provider: a.confirmations?.provider?.at || null, investor: a.confirmations?.investor?.at || null },
    signedAt: a.signedAt || null, reviewNote: a.reviewNote || null,
    versions: (a.versions || []).map((v) => ({ version: v.version, at: v.at, reason: v.reason || null, snapshot: v.snapshot })),
    history: (a.history || []).map((h) => ({ from: h.from, to: h.to, by: h.byRole, at: h.at, note: h.note || null })),
    documents: docs, side,
  };
}

/** Engine inputs for a party's "what would I get" calculation. Only the figures that change are accepted from the request. */
const calcBody = z.object({
  eligibleRevenuePaise: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  deductions: z.array(z.object({ label: z.string().max(120).optional(), amountPaise: z.number().int().min(0) }).strict()).max(200).optional(),
  eligibleCosts: z.array(z.object({ label: z.string().max(120).optional(), amountPaise: z.number().int().min(0) }).strict()).max(200).optional(),
  adjustments: z.array(z.object({ label: z.string().max(120).optional(), amountPaise: z.number().int() }).strict()).max(200).optional(),
}).strict();

function runCalculation(a, body) {
  const c = a.current; const t = c?.terms;
  if (!t?.model) throw new HttpError(409, 'This agreement has no investment model yet');
  const input = t.model === 'fixed_return' ? fixedInputs(c) : { ...body, sharePercent: t.sharePercent };
  if (t.model !== 'fixed_return' && body.eligibleRevenuePaise === undefined) throw new HttpError(400, 'Enter the eligible revenue to calculate');
  return { ...calculate(t.model, input), illustrative: true, agreementNo: a.agreementNo, version: a.version, notice: 'An estimate from the figures entered and the agreed terms. It is not a record of what is due or paid.' };
}

module.exports = { createInput, editInput, calcBody, newAgreementNo, addMonths, problems, mergeTerms, snapshot, ACTIONS, move, committed, shape, runCalculation, fixedInputs, paise, ENQUIRY_ENDED, InvestmentEnquiry };
