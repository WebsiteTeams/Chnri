// Pure helpers for Home Services: booking statuses, prices, dates and slots, addresses.
// Kept free of React so they can be unit-tested.

export const BOOKING_STATUS = {
  pending: ['Awaiting provider', 'badge-amber'],
  accepted: ['Accepted', 'badge-blue'],
  assigned: ['Technician assigned', 'badge-blue'],
  in_progress: ['In progress', 'badge-navy'],
  completed: ['Completed', 'badge-green'],
  rejected: ['Declined', 'badge-red'],
  cancelled: ['Cancelled', 'badge-outline'],
};
export const statusLabel = (s) => (BOOKING_STATUS[s] || [s || 'Unknown', 'badge-outline']);

export const PAYMENT_STATUS = { unpaid: 'Unpaid', partial: 'Partly paid', paid: 'Paid', refunded: 'Refunded', partially_refunded: 'Partly refunded' };
export const paymentLabel = (s) => PAYMENT_STATUS[s] || (s ? String(s).replace(/_/g, ' ') : 'Unpaid');

export const PAY_METHODS = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card'], ['bank', 'Bank transfer'], ['other', 'Other']];

/** The actions each side may take on a booking in a given status (the server decides; this only picks buttons). */
export function nextActions(status, side) {
  const provider = {
    pending: ['accept', 'reject'],
    accepted: ['assign', 'cancel'],
    assigned: ['start', 'cancel'],
    in_progress: ['complete'],
  };
  const customer = { pending: ['cancel'], accepted: ['cancel'], assigned: ['cancel'] };
  const map = side === 'customer' ? customer : provider;
  return map[status] || [];
}

export const ACTION_LABEL = { accept: 'Accept', reject: 'Decline', assign: 'Assign technician', start: 'Start work', complete: 'Mark completed', cancel: 'Cancel booking' };
export const needsReason = (action) => ['reject', 'cancel'].includes(action);

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

/** "₹499" for a fixed price, "₹300 per hour", "₹80 per sq ft". */
export function priceLabel(pricing) {
  if (!pricing || pricing.amount === undefined || pricing.amount === null) return '';
  if (pricing.model === 'fixed') return inr(pricing.amount);
  const unit = pricing.unit_label || (pricing.model === 'hourly' ? 'hour' : 'unit');
  return `${inr(pricing.amount)} per ${unit}`;
}

/** The quantities a service allows; fixed price is always one job. */
export function qtyRange(pricing) {
  if (!pricing || pricing.model === 'fixed') return { min: 1, max: 1, fixed: true };
  return { min: pricing.min_qty || 1, max: pricing.max_qty || 1, fixed: false };
}
export const clampQty = (pricing, qty) => {
  const { min, max } = qtyRange(pricing);
  const n = Math.round(Number(qty));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
};
export const lineTotal = (pricing, qty) => Math.round(Number(pricing?.amount || 0) * clampQty(pricing, qty) * 100) / 100;

/** "From ₹299", or "Price on request". */
export const fromLabel = (n) => (n || n === 0 ? `From ${inr(n)}` : 'Price on request');

/* ------------------------------------------------------------------ dates */

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** The next `days` calendar dates as { value: '2026-12-25', day: 'Fri', date: 25, month: 'Dec' }. */
export function upcomingDates(days = 14, from = new Date()) {
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    out.push({ value: ymd(d), day: d.toLocaleDateString('en-IN', { weekday: 'short' }), date: d.getDate(), month: d.toLocaleDateString('en-IN', { month: 'short' }), weekday: d.getDay() });
  }
  return out;
}

/** "10:00" → "10:00 AM"; "14:30" → "2:30 PM". */
export function clock(hhmm) {
  if (!/^\d{2}:\d{2}$/.test(hhmm || '')) return '';
  const h = Number(hhmm.slice(0, 2));
  return `${h % 12 || 12}:${hhmm.slice(3)} ${h < 12 ? 'AM' : 'PM'}`;
}
export const slotLabel = (s) => (s ? `${clock(s.start || s.slot_start)} – ${clock(s.end || s.slot_end)}` : '');

/** "Fri, 25 Dec 2026" from a plain date; no timezone shifting. */
export function dayLabel(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return '';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Working hours as "Mon–Fri 9:00 AM – 6:00 PM, Sat 10:00 AM – 2:00 PM" (Sunday first in the data, shown Monday first). */
export function hoursSummary(hours = []) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const rows = order.map((d) => hours.find((h) => h.day === d)).filter(Boolean);
  const groups = [];
  for (const h of rows) {
    const text = h.closed || !h.open ? 'Closed' : `${clock(h.open)} – ${clock(h.close)}`;
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.days.push(h.day); else groups.push({ text, days: [h.day] });
  }
  return groups.filter((g) => g.text !== 'Closed').map((g) => {
    const names = g.days.map((d) => DAYS[d].slice(0, 3));
    return `${names.length > 1 ? `${names[0]}–${names[names.length - 1]}` : names[0]} ${g.text}`;
  }).join(', ') || 'Not set';
}

/* ---------------------------------------------------------------- address */

/** Field errors for the visit address, same rules as the server. {} when fine. */
export function addressErrors(a = {}) {
  const e = {};
  if (String(a.name || '').trim().length < 2) e.name = 'Enter the name for the visit';
  if (!/^[0-9]{10}$/.test(String(a.phone || ''))) e.phone = 'Enter a valid 10 digit mobile number';
  if (String(a.line1 || '').trim().length < 5) e.line1 = 'Enter the address';
  if (String(a.city || '').trim().length < 2) e.city = 'Enter the city';
  if (!/^\d{6}$/.test(String(a.pincode || ''))) e.pincode = 'A pincode has 6 digits';
  return e;
}

/** Does the business cover this city (and pincode, when it listed some)? Mirrors the server, for a friendly early warning. */
export function coversAddress(areas = [], { city, pincode }) {
  const area = areas.find((a) => String(a.city).toLowerCase() === String(city || '').trim().toLowerCase());
  if (!area) return false;
  return !area.pincodes?.length || area.pincodes.includes(String(pincode || '').trim());
}

/** Whole rupees or two decimals, never "NaN". */
export const rupeeText = inr;

/** Cart count for a badge. */
export const cartCount = (cart) => (cart?.items || []).filter((i) => !i.unavailable).reduce((n, i) => n + (i.qty || 0), 0);

/** Working-hours rows for the editor: always seven, Monday first, defaults for days with no data. */
export function hoursForEditor(hours = []) {
  return [1, 2, 3, 4, 5, 6, 0].map((day) => {
    const h = hours.find((x) => x.day === day);
    return { day, closed: h ? !!h.closed || !h.open : day === 0, open: h?.open || '09:00', close: h?.close || '18:00' };
  });
}
/** Editor rows → the API payload. */
export const hoursToApi = (rows) => rows.map((r) => (r.closed ? { day: r.day, closed: true } : { day: r.day, closed: false, open: r.open, close: r.close }));
