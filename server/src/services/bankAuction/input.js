// What a person may send about a bank auction listing, and what a listing must
// have before it can be submitted for verification.
//
// Statuses, the slug, who submitted it, quota and review fields are not here,
// so a request body can never set them: zod drops every key not listed.
const { z } = require('zod');
const { SUBMITTER_TYPES, POSSESSION, DISCLOSURE, CATEGORIES, DOC_KINDS } = require('../../models/BankAuction');

const blank = (v) => (v === '' || v === null ? null : v);
/** Optional field that a person can also clear by sending '' or null. */
const opt = (schema) => z.preprocess(blank, schema.nullable()).optional();
const str = (max) => opt(z.string().trim().max(max));
const num = (min = 0, max = 1e13) => opt(z.coerce.number({ invalid_type_error: 'Enter a number' }).min(min).max(max));
const int = (min, max) => opt(z.coerce.number({ invalid_type_error: 'Enter a number' }).int().min(min).max(max));
const day = opt(z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use a date such as 2026-12-31').transform((s) => new Date(`${s.slice(0, 10)}T00:00:00.000Z`)).refine((d) => !Number.isNaN(d.getTime()), 'Not a real date'));
const time = opt(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time such as 11:00'));
const mobile = opt(z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number'));

/** A web address a visitor will be sent to: https or http only, no embedded login, never a private address. */
function officialUrlProblem(value) {
  let u;
  try { u = new URL(String(value).trim()); } catch { return 'Enter the full web address, starting with https://'; }
  if (!['https:', 'http:'].includes(u.protocol)) return 'Enter a web address starting with https://';
  if (u.username || u.password) return 'The address must not contain a login';
  const host = u.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1)/.test(host)) return 'Enter the public address of the auction website';
  if (!host.includes('.')) return 'Enter the full web address of the auction website';
  return null;
}
const url = opt(z.string().trim().max(600).superRefine((v, ctx) => { const p = officialUrlProblem(v); if (p) ctx.addIssue({ code: 'custom', message: p }); }));

const groups = {
  submitter: z.object({
    type: z.enum(SUBMITTER_TYPES).optional(),
    contactName: str(120), mobileNumber: mobile, email: opt(z.string().email('Enter a valid email').max(160)),
    companyName: str(160), contactAddress: str(400),
    designation: str(120), officialEmail: opt(z.string().email('Enter a valid email').max(160)), officialMobile: mobile, employeeId: str(60),
  }),
  bank: z.object({ name: str(160), branchName: str(160), branchAddress: str(400), securedCreditor: str(200), contactDetails: str(300) }),
  auction: z.object({
    referenceNumber: str(120), noticeDate: day, type: opt(z.enum(['E_AUCTION', 'PUBLIC_AUCTION'])), platform: str(160), url,
    startDate: day, endDate: day, time, inspectionStart: day, inspectionEnd: day, inspectionContact: str(300), inspectionContactPublic: z.boolean().optional(),
    emdDeadline: day, bidDeadline: day,
  }),
  property: z.object({
    title: str(200), category: opt(z.enum(CATEGORIES)), type: str(60), description: str(5000),
    images: z.array(z.string().trim().max(500).refine((u) => /^(https?:\/\/|\/uploads\/)/i.test(u), 'Images must be uploaded here or be web addresses')).max(20).optional(),
    state: str(80), district: str(80), city: str(80), locality: str(120), fullAddress: str(500),
    pincode: opt(z.string().regex(/^\d{6}$/, 'Pincode has 6 digits')),
    latitude: num(-90, 90), longitude: num(-180, 180),
    landArea: num(), landAreaUnit: opt(z.enum(['sqft', 'sqyd', 'sqm', 'cent', 'acre', 'hectare'])),
    builtUpArea: num(), buildingAge: int(0, 200), bedrooms: int(0, 50), bathrooms: int(0, 50), parking: int(0, 500),
    additionalFeatures: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  }),
  financial: z.object({
    reservePrice: num(), emdAmount: num(), emdPercentage: num(0, 100), incrementalBidAmount: num(), propertyValuation: num(),
    outstandingDues: num(), inspectionCharges: num(), otherCharges: num(),
  }),
  legal: z.object({
    possessionStatus: opt(z.enum(POSSESSION)), borrowerName: str(160), guarantorName: str(160), caseReferenceNumber: str(120),
    encumbranceDetails: str(1000), pendingLitigation: opt(z.enum(DISCLOSURE)), litigationDetails: str(1000),
    occupancyStatus: str(120), titleDocumentAvailability: opt(z.enum(DISCLOSURE)),
  }),
};
const draftSchema = z.object(Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.optional()])));

/** Fields that only make sense for some kinds of property: the rest are not stored. */
const BY_CATEGORY = {
  RESIDENTIAL: ['builtUpArea', 'buildingAge', 'bedrooms', 'bathrooms', 'parking', 'landArea', 'landAreaUnit'],
  COMMERCIAL: ['builtUpArea', 'buildingAge', 'bathrooms', 'parking', 'landArea', 'landAreaUnit'],
  INDUSTRIAL: ['builtUpArea', 'buildingAge', 'parking', 'landArea', 'landAreaUnit'],
  LAND: ['landArea', 'landAreaUnit'],
  AGRICULTURAL: ['landArea', 'landAreaUnit'],
};
const SPECIFICATIONS = ['builtUpArea', 'buildingAge', 'bedrooms', 'bathrooms', 'parking', 'landArea', 'landAreaUnit'];
const specsFor = (category) => BY_CATEGORY[category] || SPECIFICATIONS;

/** { group: { field: value } } → { 'group.field': value | undefined }, so a partial save never wipes other fields. */
function toPaths(patch, category) {
  const out = {};
  for (const [group, fields] of Object.entries(patch)) {
    for (const [key, value] of Object.entries(fields || {})) {
      if (value === undefined) continue;
      out[`${group}.${key}`] = value === null ? undefined : value;
    }
  }
  if (category) for (const key of SPECIFICATIONS.filter((k) => !specsFor(category).includes(k))) out[`property.${key}`] = undefined;
  return out;
}

/** What changing these must send back to verification: money, the auction, the bank and the possession. */
const MATERIAL = [
  'financial.reservePrice', 'financial.emdAmount', 'financial.emdPercentage', 'financial.incrementalBidAmount',
  'auction.referenceNumber', 'auction.url', 'auction.type', 'auction.platform', 'auction.startDate', 'auction.endDate', 'auction.time', 'auction.emdDeadline', 'auction.bidDeadline',
  'bank.name', 'bank.branchName', 'bank.securedCreditor', 'legal.possessionStatus',
];
const sameValue = (a, b) => (a instanceof Date || b instanceof Date ? new Date(a || 0).getTime() === new Date(b || 0).getTime() : String(a ?? '') === String(b ?? ''));

/** The material fields whose value this patch would change. */
function materialChanges(listing, paths) {
  const get = (path) => path.split('.').reduce((o, k) => (o ? o[k] : undefined), listing);
  return Object.keys(paths).filter((p) => MATERIAL.includes(p) && !sameValue(get(p), paths[p]));
}

const money = (v) => typeof v === 'number' && v > 0;
const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';

/**
 * What is still missing before submission: [{ step, field, message }]. `docs` is the list of
 * current document kinds. The review step shows this list.
 */
function missingForSubmission(l, docKinds = []) {
  const miss = [];
  const need = (step, field, ok, message) => { if (!ok) miss.push({ step, field, message }); };
  const s = l.submitter || {}; const b = l.bank || {}; const a = l.auction || {}; const p = l.property || {}; const f = l.financial || {};
  const official = s.type === 'BANK_OFFICIAL';

  need(1, 'submitter.type', !!s.type, 'Choose who is submitting');
  need(2, 'submitter.contactName', has(s.contactName), 'Enter your full name');
  need(2, 'submitter.mobileNumber', has(s.mobileNumber), 'Enter your mobile number');
  need(2, 'submitter.email', has(s.email), 'Enter your email');
  if (official) {
    need(3, 'submitter.designation', has(s.designation), 'Enter your designation');
    need(3, 'submitter.officialEmail', has(s.officialEmail), 'Enter your official bank email');
    need(3, 'submitter.officialMobile', has(s.officialMobile), 'Enter your official mobile number');
  }
  need(3, 'bank.name', has(b.name), 'Enter the bank name');
  need(3, 'bank.branchName', has(b.branchName), 'Enter the branch name');
  need(4, 'auction.referenceNumber', has(a.referenceNumber), 'Enter the auction reference number from the notice');
  need(4, 'auction.noticeDate', !!a.noticeDate, 'Enter the date the notice was published');
  need(4, 'auction.type', !!a.type, 'Choose the auction type');
  need(4, 'auction.platform', has(a.platform), 'Enter the official auction platform');
  need(4, 'auction.url', has(a.url) && !officialUrlProblem(a.url), 'Enter the official auction website address');
  need(4, 'auction.startDate', !!a.startDate, 'Enter the auction date');
  if (a.endDate && a.startDate) need(4, 'auction.endDate', new Date(a.endDate) >= new Date(a.startDate), 'The end date cannot be before the start date');
  if (a.inspectionStart && a.inspectionEnd) need(4, 'auction.inspectionEnd', new Date(a.inspectionEnd) >= new Date(a.inspectionStart), 'The inspection cannot end before it starts');
  need(5, 'property.title', has(p.title) && String(p.title).length >= 8, 'Enter a property title of at least 8 characters');
  need(5, 'property.category', !!p.category, 'Choose the property category');
  need(5, 'property.type', has(p.type), 'Choose the property type');
  need(5, 'property.state', has(p.state), 'Enter the state');
  need(5, 'property.district', has(p.district), 'Enter the district');
  need(5, 'property.city', has(p.city), 'Enter the city');
  need(5, 'property.fullAddress', has(p.fullAddress), 'Enter the full address');
  need(5, 'property.pincode', has(p.pincode), 'Enter the pincode');
  need(5, 'property.images', Array.isArray(p.images) && p.images.length > 0, 'Add at least one property photo');
  need(6, 'financial.reservePrice', money(f.reservePrice), 'Enter the reserve price');
  need(6, 'financial.emdAmount', money(f.emdAmount), 'Enter the EMD amount');
  need(7, 'documents.AUCTION_NOTICE', docKinds.includes('AUCTION_NOTICE'), 'Upload the official bank auction notice');
  need(7, 'documents.SALE_NOTICE', docKinds.includes('SALE_NOTICE'), 'Upload the sale notice or e-auction notice');
  if (official) need(7, 'documents.AUTHORIZATION_LETTER', docKinds.includes('AUTHORIZATION_LETTER'), 'Upload your authorization letter from the bank');
  return miss;
}

/** One normalised string per auction: the same bank and reference are the same auction however they were typed. */
const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const dedupeKeyOf = (l) => (norm(l.bank?.name) && norm(l.auction?.referenceNumber) ? `${norm(l.bank.name)}|${norm(l.auction.referenceNumber)}` : undefined);

const documentKind = z.enum(DOC_KINDS);

module.exports = { draftSchema, toPaths, specsFor, materialChanges, MATERIAL, missingForSubmission, dedupeKeyOf, norm, officialUrlProblem, documentKind };
