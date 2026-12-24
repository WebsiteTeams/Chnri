// Everything about an investment opportunity that is not HTTP: what a
// provider may enter, when it is complete enough to submit, who may move it
// to which status, and what each audience is shown.
const { z } = require('zod');
const { MODELS, PROPERTY_CATEGORIES, PROJECT_STATUSES, RETURN_FREQUENCIES } = require('../../models/Investment');
const { percentToBps, MoneyError } = require('./money');
const { isSafeUrl } = require('../../utils/safeUrl');
const { parseTourEmbed } = require('../../utils/embed');

const text = (max) => z.string().trim().max(max);
const paise = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use a date like 2027-03-31').refine((v) => !Number.isNaN(Date.parse(v)), 'Invalid date');
const percent = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => { try { percentToBps(v); return true; } catch { return false; } }, 'Use a percentage between 0 and 100 with at most two decimals');
const httpsUrl = text(500).refine((v) => !v || (isSafeUrl(v) && /^https:\/\//i.test(v)), 'Enter a web address starting with https://');

const termsInput = z.object({
  model: z.enum(MODELS),
  sharePercent: percent.optional(),
  ratePercent: percent.optional(),
  period: z.enum(['one_time', 'monthly', 'quarterly', 'annual']).optional(),
  returnFrequency: z.enum(RETURN_FREQUENCIES).optional(),
  revenueDefinition: text(1500).optional(),
  costDefinition: text(1500).optional(),
  repaymentConditions: text(2000).optional(),
  exitConditions: text(2000).optional(),
}).strict();

// every field optional: a draft can be saved half-written
const draftInput = z.object({
  projectName: text(160), title: text(160), description: text(5000), category: z.enum(PROPERTY_CATEGORIES),
  city: text(80), locality: text(120), address: text(400), mapUrl: httpsUrl,
  videos: z.array(text(600)).max(5),
  totalProjectValuePaise: paise, projectStatus: z.enum(PROJECT_STATUSES), expectedCompletion: date, providerDetails: text(1500),
  totalInvestmentPaise: paise, minInvestmentPaise: paise, maxInvestmentPaise: paise,
  durationMonths: z.number().int().min(1).max(600), startDate: date, closingDate: date,
  terms: termsInput, riskDisclosure: text(3000),
}).partial().strict();

/** Keeps only the fields that belong to the chosen model, so models are never mixed. */
function cleanTerms(t) {
  if (!t) return t;
  const common = { model: t.model, returnFrequency: t.returnFrequency, repaymentConditions: t.repaymentConditions, exitConditions: t.exitConditions };
  if (t.model === 'revenue_sharing') return { ...common, sharePercent: t.sharePercent, revenueDefinition: t.revenueDefinition };
  if (t.model === 'net_profit_sharing') return { ...common, sharePercent: t.sharePercent, revenueDefinition: t.revenueDefinition, costDefinition: t.costDefinition };
  return { ...common, ratePercent: t.ratePercent, period: t.period };
}

/** Turns a validated draft body into fields for the model; videos pass the embed allow-list. */
function toFields(body) {
  const out = { ...body };
  if (body.videos) {
    out.videos = body.videos.map((v) => {
      const parsed = parseTourEmbed(v);
      if (!parsed) throw new MoneyError('Videos must be YouTube or Vimeo links');
      return parsed;
    });
  }
  if (body.terms) out.terms = cleanTerms(body.terms);
  for (const k of ['expectedCompletion', 'startDate', 'closingDate']) if (body[k]) out[k] = new Date(body[k]);
  return out;
}

/** What is still missing before an opportunity can go for review. Empty means complete. */
function problems(o, { documentCount, fixedReturnAllowed }) {
  const p = [];
  const need = (ok, msg) => { if (!ok) p.push(msg); };
  need(o.projectName, 'Project name'); need(o.title, 'Opportunity title'); need((o.description || '').length >= 50, 'Description (at least 50 characters)');
  need(o.category, 'Property category'); need(o.city, 'City'); need(o.address, 'Full address');
  need(o.images?.length >= 1, 'At least one project image');
  need(o.totalProjectValuePaise, 'Total project value'); need(o.projectStatus, 'Current project status');
  need(o.totalInvestmentPaise, 'Total investment required'); need(o.minInvestmentPaise, 'Minimum investment'); need(o.maxInvestmentPaise, 'Maximum investment');
  need(o.durationMonths, 'Investment duration'); need(o.startDate, 'Investment start date'); need(o.closingDate, 'Expected closing date');
  if (o.minInvestmentPaise && o.maxInvestmentPaise) need(o.minInvestmentPaise <= o.maxInvestmentPaise, 'Minimum investment cannot be more than the maximum');
  if (o.maxInvestmentPaise && o.totalInvestmentPaise) need(o.maxInvestmentPaise <= o.totalInvestmentPaise, 'Maximum investment cannot be more than the total required');
  if (o.totalInvestmentPaise && o.totalProjectValuePaise) need(o.totalInvestmentPaise <= o.totalProjectValuePaise, 'Total investment cannot be more than the project value');
  if (o.startDate && o.closingDate) need(new Date(o.startDate) <= new Date(o.closingDate), 'Closing date cannot be before the start date');
  const t = o.terms;
  need(t?.model, 'Investment model');
  if (t?.model === 'revenue_sharing') { need(t.sharePercent, 'Investor revenue share %'); need(t.revenueDefinition, 'Which revenue is counted'); }
  if (t?.model === 'net_profit_sharing') { need(t.sharePercent, 'Investor profit share %'); need(t.revenueDefinition, 'Which revenue is counted'); need(t.costDefinition, 'Which costs are deducted'); }
  if (t?.model === 'fixed_return') {
    need(fixedReturnAllowed, 'Fixed-return arrangements are not enabled on RNI');
    need(t.ratePercent, 'Return rate %'); need(t.period, 'Whether the rate is one-time, monthly, quarterly or annual');
  }
  need(t?.returnFrequency, 'Return frequency'); need(t?.repaymentConditions, 'Repayment conditions'); need(t?.exitConditions, 'Exit conditions');
  need((o.riskDisclosure || '').length >= 50, 'Risk disclosure (at least 50 characters)');
  need(documentCount >= 1, 'At least one ownership or land document');
  return p;
}

// Who may move a status, and to what. `by` is who does it.
const PROVIDER_ACTIONS = {
  submit: { from: ['draft', 'rejected'], to: 'submitted' },
  withdraw: { from: ['submitted'], to: 'draft' },
  publish: { from: ['approved'], to: 'published', notHeld: true },
  pause: { from: ['published'], to: 'paused' },
  resume: { from: ['paused'], to: 'published', notHeld: true },
  close: { from: ['approved', 'published', 'paused'], to: 'closed', notHeld: true },
};
const ADMIN_ACTIONS = {
  start_review: { from: ['submitted'], to: 'under_review' },
  approve: { from: ['submitted', 'under_review'], to: 'approved' },
  reject: { from: ['submitted', 'under_review'], to: 'rejected', reason: true },
  suspend: { from: ['approved', 'published'], to: 'paused', reason: true, hold: true },
  restore: { from: ['paused'], to: null, hold: false }, // back to published, or approved if it never was
};

const MODEL_EXPLANATION = {
  revenue_sharing: 'The investor receives an agreed percentage of the eligible project revenue set out in the agreement. Project costs are not deducted unless the agreement says so. If there is no eligible revenue, nothing is payable. The principal is not returned unless the agreement says so.',
  net_profit_sharing: 'The investor receives an agreed percentage of the distributable net profit: eligible revenue minus eligible project costs, after agreed adjustments. If the project makes no profit or a loss, no profit share is payable. The principal is not returned unless the agreement says so.',
  fixed_return: 'The investor receives a return at an agreed rate on the amount invested, for the agreed period, as the agreement provides. It is a contractual term between the parties, not a guarantee by RNI, and it may not be paid if the provider fails to pay.',
};

const imageUrl = (req, name) => `${req.protocol}://${req.get('host')}/uploads/${name}`;
const iso = (d) => (d ? new Date(d).toISOString().slice(0, 10) : null);

/** The fields every audience sees of a listing. Nothing here is a return figure. */
function shapePublic(o, req, extra = {}) {
  const provider = o.provider && o.provider.name ? { id: String(o.provider._id), name: o.provider.name, companyName: o.provider.companyName || null, role: o.provider.role, verified: !!o.provider.isVerified } : null;
  return {
    id: String(o._id), slug: o.slug, status: o.status, title: o.title, projectName: o.projectName, description: o.description,
    category: o.category, city: o.city, locality: o.locality, address: o.address, mapUrl: o.mapUrl || null,
    images: (o.images || []).map((n) => imageUrl(req, n)), videos: o.videos || [],
    totalProjectValuePaise: o.totalProjectValuePaise, projectStatus: o.projectStatus, expectedCompletion: iso(o.expectedCompletion),
    providerDetails: o.providerDetails || null, provider,
    totalInvestmentPaise: o.totalInvestmentPaise, minInvestmentPaise: o.minInvestmentPaise, maxInvestmentPaise: o.maxInvestmentPaise,
    durationMonths: o.durationMonths, startDate: iso(o.startDate), closingDate: iso(o.closingDate),
    terms: o.terms || null, termsVersion: o.termsVersion, modelExplanation: o.terms?.model ? MODEL_EXPLANATION[o.terms.model] : null,
    riskDisclosure: o.riskDisclosure, publishedAt: o.publishedAt,
    ...extra,
  };
}

/** Provider / admin view: everything above plus review state and history. */
const shapeOwner = (o, req, extra = {}) => shapePublic(o, req, {
  adminHold: !!o.adminHold, reviewNote: o.reviewNote || null, submittedAt: o.submittedAt, reviewedAt: o.reviewedAt,
  history: (o.history || []).map((h) => ({ from: h.from, to: h.to, at: h.at, note: h.note || null })),
  termsHistory: (o.termsHistory || []).map((h) => ({ version: h.version, at: h.at, terms: h.terms })),
  imageNames: o.images || [], createdAt: o.createdAt, updatedAt: o.updatedAt, ...extra,
});

module.exports = { termsInput, cleanTerms, draftInput, toFields, problems, PROVIDER_ACTIONS, ADMIN_ACTIONS, MODEL_EXPLANATION, shapePublic, shapeOwner, imageUrl };
