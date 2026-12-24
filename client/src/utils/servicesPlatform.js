// Small, pure helpers for the Services platform pages (professional discovery
// and portfolios). Kept free of React so they can be unit-tested.

export const MODE_LABEL = { call: 'Phone call', video: 'Video call', visit: 'Site visit', chat: 'Chat' };

export const ENQUIRY_TYPES = [
  { value: 'general', label: 'General enquiry', hint: 'Ask a question or share what you need.' },
  { value: 'consultation', label: 'Book a consultation', hint: 'Suggest when and how you would like to talk.' },
  { value: 'quote', label: 'Request a quote', hint: 'Describe the work and ask for a price.' },
];

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

/** "₹1,500 per hour", or null when no fee is set. */
export function feeLabel(fee, unit) {
  if (fee === null || fee === undefined || fee === '' || Number.isNaN(Number(fee))) return null;
  return `${inr(fee)}${unit ? ` ${unit}` : ''}`;
}

/** The consultation line on a card: "Free first call · ₹1,500 per hour", or "Fee on request". */
export function consultationLine({ consultation_fee: fee, consultation_fee_unit: unit, free_first_call: free } = {}) {
  const parts = [];
  if (free) parts.push('Free first call');
  const f = feeLabel(fee, unit);
  if (f) parts.push(f);
  return parts.length ? parts.join(' · ') : 'Fee on request';
}

/** "4.5" and "(12 reviews)"; null when there is nothing to show. */
export function ratingText(rating) {
  if (!rating || !rating.count) return null;
  return { score: Number(rating.avg).toFixed(1), count: `${rating.count} review${rating.count === 1 ? '' : 's'}` };
}

/** "2010 – 2016", "2018 – Present", "2012", or "". */
export function yearsLabel(from, to) {
  if (!from && !to) return '';
  if (from && !to) return `${from} – Present`;
  if (!from) return String(to);
  return from === to ? String(from) : `${from} – ${to}`;
}

/** The keys of a filter object that have a value, ready for a query string. */
export function cleanParams(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false));
}

/** A <input type="datetime-local"> value → an ISO time the API accepts. '' when it is empty or not a date. */
export function localToIso(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/** The earliest value a datetime-local input should offer (now, to the minute). */
export function minDateTimeLocal(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

const LEGACY_KEYS = ['q', 'category', 'city', 'page', 'provider'];
/** /services used to be the flat list of listings. Old links (…/services?category=Vaastu) keep working by
 *  moving to /services/listings; the bare /services is the new landing page. Returns the target or null. */
export function legacyServicesTarget(search) {
  const params = new URLSearchParams(search);
  return LEGACY_KEYS.some((k) => params.has(k)) ? `/services/listings?${params.toString()}` : null;
}

/** A wa.me link for a phone number (10 digits get the India code), or null. */
export function whatsappLink(phone, text = '') {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${full}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** Page sections shown in the portfolio's sticky menu, only for what the professional has filled in. */
export function portfolioSections(p) {
  const has = (v) => Array.isArray(v) && v.length > 0;
  return [
    p.about && { id: 'about', label: 'About' },
    has(p.expertise) && { id: 'expertise', label: 'Expertise' },
    has(p.services) && { id: 'services', label: 'Services' },
    has(p.projects) && { id: 'projects', label: 'Projects' },
    has(p.experience) && { id: 'experience', label: 'Experience' },
    (has(p.qualifications) || has(p.credentials)) && { id: 'qualifications', label: 'Qualifications' },
    has(p.listings) && { id: 'listings', label: 'Listings' },
    { id: 'reviews', label: 'Reviews' },
  ].filter(Boolean);
}
