import { money } from './format.js';

// Amounts travel as whole paise. Nothing here does arithmetic on money except
// the exact string conversion below; return figures come from the server.
export const paiseLabel = (paise) => (paise == null ? '–' : money(Number(paise) / 100));

/** "12,50,000.5" → paise as an integer Number, or null when it is not a valid amount. Exact: no floating-point multiplication. */
export function rupeesToPaise(text) {
  const t = String(text ?? '').replace(/[,\s₹]/g, '');
  if (!/^\d{1,15}(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  const n = Number(whole + frac.padEnd(2, '0'));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export const paiseToRupeesText = (p) => (p == null ? '' : `${Math.floor(p / 100)}${p % 100 ? `.${String(p % 100).padStart(2, '0')}` : ''}`);

export const MODEL_LABEL = { revenue_sharing: 'Revenue sharing', net_profit_sharing: 'Net profit sharing', fixed_return: 'Fixed return' };
export const CATEGORY_LABEL = { residential: 'Residential', commercial: 'Commercial', plots: 'Plots', villas: 'Villas', apartments: 'Apartments', mixed_use: 'Mixed use', industrial: 'Industrial', agricultural: 'Agricultural' };
export const PROJECT_STATUS_LABEL = { planning: 'Planning', approvals_pending: 'Approvals pending', under_construction: 'Under construction', near_completion: 'Near completion', completed: 'Completed' };
export const OPP_STATUS = {
  draft: ['Draft', 'badge-outline'], submitted: ['Submitted', 'badge-gold'], under_review: ['Under review', 'badge-gold'], approved: ['Approved', 'badge-green'],
  rejected: ['Rejected', 'badge-red'], published: ['Published', 'badge-green'], paused: ['Paused', 'badge-red'], closed: ['Closed', 'badge-navy'],
};
export const DOC_KIND_LABEL = {
  ownership: 'Property ownership', land: 'Land documents', building_approval: 'Building approval', planning_permission: 'Planning permission',
  financial: 'Project financials', valuation: 'Valuation report', agreement: 'Project agreement', other: 'Other supporting',
  kyc_identity: 'Identity proof', kyc_address: 'Address proof', kyc_business: 'Business registration', kyc_other: 'Other verification',
};
export const FREQUENCY_LABEL = { one_time: 'One time', monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', annual: 'Annual', on_completion: 'On completion' };
export const PERIOD_LABEL = { one_time: 'one time', monthly: 'per month', quarterly: 'per quarter', annual: 'per year' };

/** How a listing's proposed terms read. Always "proposed", never a promise. */
export function termsLine(t) {
  if (!t) return '–';
  if (t.model === 'fixed_return') return `Proposed fixed return: ${t.ratePercent}% ${PERIOD_LABEL[t.period] || ''}`.trim();
  return `Proposed investor share: ${t.sharePercent}% of ${t.model === 'revenue_sharing' ? 'eligible revenue' : 'distributable net profit'}`;
}

export const RISK_NOTE = 'Investments in real estate carry risk, including loss of the amount invested. Terms shown are proposed by the provider and are not guaranteed. RNI verification is not a guarantee of title, approvals, performance or returns.';

export const ENQUIRY_STATUS = {
  new: ['New', 'badge-gold'], viewed: ['Viewed', 'badge-outline'], contacted: ['Contacted', 'badge-outline'], meeting_scheduled: ['Meeting scheduled', 'badge-navy'],
  discussion: ['Discussion', 'badge-navy'], negotiation: ['Negotiation', 'badge-navy'], agreement_pending: ['Agreement pending', 'badge-gold'],
  agreement_signed: ['Agreement signed', 'badge-green'], investment_confirmed: ['Investment confirmed', 'badge-green'],
  closed: ['Closed', 'badge-outline'], rejected: ['Rejected', 'badge-red'], cancelled: ['Cancelled', 'badge-outline'],
};
export const PREFERENCE_LABEL = { lump_sum: 'One lump sum', installments: 'In instalments', flexible: 'Flexible' };
export const MEETING_MODE = { in_person: 'In person', video: 'Video call', phone: 'Phone call' };
export const PROVIDER_STATUS_STEPS = [['contacted', 'Contacted'], ['discussion', 'Discussion'], ['negotiation', 'Negotiation'], ['agreement_pending', 'Agreement pending']];

export const AGREEMENT_STATUS = {
  draft: ['Draft', 'badge-outline'], pending_review: ['Pending review', 'badge-gold'], sent_for_signature: ['Sent for signature', 'badge-navy'],
  signed: ['Signed', 'badge-green'], active: ['Active', 'badge-green'], completed: ['Completed', 'badge-green'], terminated: ['Terminated', 'badge-red'],
};
export const SCHEDULE_KIND = { investment: 'Investment instalment', return: 'Return payment', repayment: 'Repayment' };
