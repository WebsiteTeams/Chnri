// Words, choices and small helpers for bank auction properties. The rules
// (what a listing needs, which fields a category uses) mirror the server's,
// which decides; these only guide the form.
import { isSafeUrl } from './safeUrl.js';

export const DISCLAIMER = 'RNI Real Estate is an information and property discovery platform. RNI does not conduct bank auctions, accept bids, guarantee property title or possession, or collect auction payments. Buyers must independently review the official auction notice and complete all bidding activities through the authorized bank auction platform.';

export const SUBMITTER_TYPES = [
  ['BANK_OFFICIAL', 'Bank official', 'You work at the bank and are authorized to list its auction properties.'],
  ['PROPERTY_OWNER', 'Property owner', 'You own, or have a claim on, a property being auctioned by a bank.'],
  ['AGENT', 'Agent', 'You are a registered agent sharing a bank auction property.'],
  ['BROKER', 'Broker', 'You are a broker sharing a bank auction property.'],
];
export const SUBMITTER_LABEL = Object.fromEntries(SUBMITTER_TYPES.map(([k, v]) => [k, v]));

export const CATEGORIES = [['RESIDENTIAL', 'Residential'], ['COMMERCIAL', 'Commercial'], ['INDUSTRIAL', 'Industrial'], ['LAND', 'Land'], ['AGRICULTURAL', 'Agricultural']];
export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES);
export const TYPES_BY_CATEGORY = {
  RESIDENTIAL: ['Apartment', 'Independent house', 'Villa', 'Plot with house', 'Row house'],
  COMMERCIAL: ['Shop', 'Office', 'Showroom', 'Commercial building', 'Hotel'],
  INDUSTRIAL: ['Factory', 'Warehouse', 'Industrial shed', 'Industrial plot'],
  LAND: ['Residential plot', 'Commercial plot', 'Layout', 'Vacant land'],
  AGRICULTURAL: ['Agricultural land', 'Farm house', 'Plantation', 'Orchard'],
};
// which specification fields each category asks for
export const SPECS_BY_CATEGORY = {
  RESIDENTIAL: ['builtUpArea', 'buildingAge', 'bedrooms', 'bathrooms', 'parking', 'landArea'],
  COMMERCIAL: ['builtUpArea', 'buildingAge', 'bathrooms', 'parking', 'landArea'],
  INDUSTRIAL: ['builtUpArea', 'buildingAge', 'parking', 'landArea'],
  LAND: ['landArea'],
  AGRICULTURAL: ['landArea'],
};
export const SPEC_LABEL = { builtUpArea: 'Built-up area (sq ft)', buildingAge: 'Building age (years)', bedrooms: 'Bedrooms', bathrooms: 'Bathrooms', parking: 'Parking spaces', landArea: 'Land area' };

export const POSSESSION = [['PHYSICAL', 'Physical possession'], ['SYMBOLIC', 'Symbolic possession'], ['CONSTRUCTIVE', 'Constructive possession'], ['NOT_SPECIFIED', 'Not specified']];
export const POSSESSION_LABEL = Object.fromEntries(POSSESSION);
export const DISCLOSURE = [['YES', 'Yes'], ['NO', 'No'], ['UNKNOWN', 'Unknown'], ['NOT_DISCLOSED', 'Not disclosed']];
export const DISCLOSURE_LABEL = Object.fromEntries(DISCLOSURE);
export const AUCTION_TYPE_LABEL = { E_AUCTION: 'E-auction', PUBLIC_AUCTION: 'Public auction' };

export const AUCTION_STATUS = {
  UPCOMING: ['Upcoming', 'badge-blue'], LIVE: ['Live', 'badge-green'], COMPLETED: ['Completed', 'badge-outline'],
  EXPIRED: ['Expired', 'badge-amber'], CANCELLED: ['Cancelled', 'badge-red'],
};
export const VERIFICATION_STATUS = {
  PENDING: ['Pending verification', 'badge-blue'], UNDER_REVIEW: ['Under review', 'badge-amber'], CORRECTION_REQUIRED: ['Corrections needed', 'badge-red'],
  APPROVED: ['Approved', 'badge-green'], REJECTED: ['Rejected', 'badge-red'],
};
export const PUBLICATION_STATUS = { DRAFT: ['Draft', 'badge-outline'], UNPUBLISHED: ['Not published', 'badge-outline'], PUBLISHED: ['Published', 'badge-green'], SUSPENDED: ['Suspended', 'badge-red'] };

export const DOC_KINDS = [
  { kind: 'AUCTION_NOTICE', label: 'Official bank auction notice', hint: 'PDF of the notice the bank published', required: true, pdf: true },
  { kind: 'SALE_NOTICE', label: 'Sale notice / e-auction notice', hint: 'PDF or image', required: true },
  { kind: 'AUTHORIZATION_LETTER', label: 'Authorization letter from the bank', hint: 'Proves you may list for the bank', official: true },
  { kind: 'IDENTITY_PROOF', label: 'Official identity proof', hint: 'Optional; only reviewers can see it', official: true, optional: true },
  { kind: 'SUPPORTING', label: 'Supporting documents', hint: 'Optional', optional: true },
  { kind: 'LOCATION', label: 'Location documents', hint: 'Optional', optional: true },
  { kind: 'INSPECTION', label: 'Inspection information', hint: 'Optional', optional: true },
];

export const STEPS = ['Who is submitting', 'Your details', 'Bank', 'Auction', 'Property', 'Price and legal', 'Documents', 'Review'];

export const blankForm = () => ({
  submitter: { type: '', contactName: '', mobileNumber: '', email: '', companyName: '', contactAddress: '', designation: '', officialEmail: '', officialMobile: '', employeeId: '' },
  bank: { name: '', branchName: '', branchAddress: '', securedCreditor: '', contactDetails: '' },
  auction: { referenceNumber: '', noticeDate: '', type: '', platform: '', url: '', startDate: '', time: '', endDate: '', inspectionStart: '', inspectionEnd: '', inspectionContact: '', emdDeadline: '', bidDeadline: '' },
  property: { title: '', category: '', type: '', description: '', images: [], state: '', district: '', city: '', locality: '', fullAddress: '', pincode: '', latitude: '', longitude: '', landArea: '', landAreaUnit: 'sqft', builtUpArea: '', buildingAge: '', bedrooms: '', bathrooms: '', parking: '', additionalFeatures: [] },
  financial: { reservePrice: '', emdAmount: '', emdPercentage: '', incrementalBidAmount: '', propertyValuation: '', outstandingDues: '', inspectionCharges: '', otherCharges: '' },
  legal: { possessionStatus: 'NOT_SPECIFIED', borrowerName: '', guarantorName: '', caseReferenceNumber: '', encumbranceDetails: '', pendingLitigation: 'NOT_DISCLOSED', litigationDetails: '', occupancyStatus: '', titleDocumentAvailability: 'NOT_DISCLOSED' },
});

const dayOf = (v) => (v ? String(v).slice(0, 10) : '');
/** A listing from the API → the form's values (everything a text box can hold). */
export function toForm(listing) {
  const form = blankForm();
  for (const group of Object.keys(form)) {
    for (const key of Object.keys(form[group])) {
      const v = listing?.[group]?.[key];
      if (v === undefined || v === null) continue;
      form[group][key] = /Date$|Start$|End$|Deadline$/.test(key) && typeof v === 'string' ? dayOf(v) : v;
    }
  }
  if (!form.legal.possessionStatus) form.legal.possessionStatus = 'NOT_SPECIFIED';
  return form;
}

/** The form's values → what the API takes. Empty text clears a field; numbers stay numbers. */
export function toPayload(form, groups = Object.keys(form)) {
  const out = {};
  for (const g of groups) {
    out[g] = {};
    for (const [k, v] of Object.entries(form[g])) out[g][k] = typeof v === 'string' ? v.trim() : v;
  }
  return out;
}

/** Where a review item lives, so the review step can send the person back to it. */
export const stepOf = (field) => ({ submitter: 2, bank: 3, auction: 4, property: 5, financial: 6, legal: 6, documents: 7 }[String(field).split('.')[0]] || 1);

export const officialLink = (url) => (url && isSafeUrl(url) && /^https?:\/\//i.test(url) ? url : undefined);

export const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '—');
export const dayOnly = (iso) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');

/** Query string from filter values, leaving out the empty ones. */
export function toQuery(values) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== '' && v !== undefined && v !== null) p.set(k, v);
  return p;
}

/** How close an upcoming auction is, in words, for the list card. Calendar days
 *  on the visitor's clock; anything not upcoming or live gets no label. */
export function timeLeftLabel(startAt, status, now = Date.now()) {
  if (status === 'LIVE') return 'Bidding open';
  if (status !== 'UPCOMING' || !startAt) return '';
  const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(startAt) - midnight(now)) / 86400000);
  if (days < 0) return '';
  if (days === 0) return 'Auction today';
  if (days === 1) return 'Auction tomorrow';
  return `In ${days} days`;
}
