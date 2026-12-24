// Division B — Home Services: what a business and its services accept, what the
// public sees, how a price is worked out and which time slots exist.
const { z } = require('zod');
const { isWebAddress } = require('../serviceListing');
const { UNSAFE_URL_MESSAGE } = require('../../utils/safeUrl');
const { HttpError } = require('../../utils/helpers');

const line = (max) => z.string().trim().max(max);
const address = (max) => line(max).refine(isWebAddress, UNSAFE_URL_MESSAGE);
const phone = line(20).regex(/^$|^\+?[0-9][0-9 -]{6,18}$/, 'Enter a valid phone number');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 09:30');
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');
const round2 = (n) => Math.round(n * 100) / 100;

/* ----------------------------------------------------------------- schemas */

const businessSchema = z.object({
  business_name: line(160).min(2, 'Enter the business name'),
  tagline: line(200),
  about: line(4000),
  logo: address(400),
  cover_image: address(400),
  images: z.array(address(400)).max(12, 'Up to 12 images'),
  category_keys: z.array(line(60)).max(6, 'Choose up to 6 categories'),
  service_areas: z.array(z.object({
    city: line(80).min(2, 'Name each city'),
    localities: z.array(line(60)).max(30).optional(),
    pincodes: z.array(z.string().regex(/^\d{6}$/, 'A pincode has 6 digits')).max(50).optional(),
  })).max(15, 'Up to 15 cities'),
  contact: z.object({ phone, whatsapp: phone, email: line(160).email('Enter a valid email').or(z.literal('')) }).partial(),
}).partial();

const availabilitySchema = z.object({
  accepting_bookings: z.boolean(),
  lead_time_hours: z.coerce.number().int().min(0).max(720),
  slot_minutes: z.coerce.number().int().min(30).max(480).refine((n) => n % 30 === 0, 'Use a multiple of 30 minutes'),
  max_per_slot: z.coerce.number().int().min(1).max(50),
  blocked_dates: z.array(dateText).max(120),
  working_hours: z.array(z.object({ day: z.coerce.number().int().min(0).max(6), closed: z.boolean().optional(), open: time.optional(), close: time.optional() })).max(7),
}).partial().superRefine((d, ctx) => {
  const seen = new Set();
  (d.working_hours || []).forEach((w, i) => {
    if (seen.has(w.day)) ctx.addIssue({ code: 'custom', path: ['working_hours', i], message: 'Each day once' });
    seen.add(w.day);
    if (!w.closed && (!w.open || !w.close || w.open >= w.close)) ctx.addIssue({ code: 'custom', path: ['working_hours', i], message: 'Opening time must be before closing time' });
  });
});

const pricing = z.object({
  model: z.enum(['fixed', 'hourly', 'per_unit']),
  amount: z.coerce.number().min(1, 'Enter a price').max(1e7),
  unit_label: line(40).optional(),
  min_qty: z.coerce.number().int().min(1).max(100).optional(),
  max_qty: z.coerce.number().int().min(1).max(100).optional(),
}).refine((p) => !p.min_qty || !p.max_qty || p.min_qty <= p.max_qty, 'Minimum cannot exceed maximum');

const serviceSchema = z.object({
  category_key: line(60).min(1, 'Choose a category'),
  title: line(140).min(3, 'Use at least 3 characters for the title'),
  description: line(3000),
  inclusions: z.array(line(120)).max(15, 'Up to 15 items'),
  images: z.array(address(400)).max(8, 'Up to 8 images'),
  pricing,
  duration_minutes: z.coerce.number().int().min(15).max(1440),
  status: z.enum(['active', 'inactive']),
});
const serviceCreateSchema = serviceSchema.partial().required({ category_key: true, title: true, pricing: true });
const serviceUpdateSchema = serviceSchema.partial();

/* ----------------------------------------------------------- input → model */

function businessToModel(d) {
  const out = {};
  const plain = { business_name: 'businessName', tagline: 'tagline', about: 'about', logo: 'logo', cover_image: 'coverImage' };
  for (const [from, to] of Object.entries(plain)) if (d[from] !== undefined) out[to] = d[from];
  if (d.images !== undefined) out.images = d.images.filter(Boolean);
  if (d.category_keys !== undefined) out.categoryKeys = [...new Set(d.category_keys.filter(Boolean))];
  if (d.service_areas !== undefined) out.serviceAreas = d.service_areas.map((a) => ({ city: a.city, localities: [...new Set((a.localities || []).filter(Boolean))], pincodes: [...new Set(a.pincodes || [])] }));
  if (d.contact !== undefined) out.contact = { phone: d.contact.phone || undefined, whatsapp: d.contact.whatsapp || undefined, email: d.contact.email || undefined };
  return out;
}

function availabilityToModel(d) {
  const out = {};
  const map = { accepting_bookings: 'acceptingBookings', lead_time_hours: 'leadTimeHours', slot_minutes: 'slotMinutes', max_per_slot: 'maxPerSlot' };
  for (const [from, to] of Object.entries(map)) if (d[from] !== undefined) out[`availability.${to}`] = d[from];
  if (d.blocked_dates !== undefined) out['availability.blockedDates'] = [...new Set(d.blocked_dates)].sort();
  if (d.working_hours !== undefined) {
    out.workingHours = d.working_hours.map((w) => (w.closed ? { day: w.day, closed: true } : { day: w.day, closed: false, open: w.open, close: w.close })).sort((a, b) => a.day - b.day);
  }
  return out;
}

function serviceToModel(d) {
  const out = {};
  const plain = { category_key: 'categoryKey', title: 'title', description: 'description', duration_minutes: 'durationMinutes', status: 'status' };
  for (const [from, to] of Object.entries(plain)) if (d[from] !== undefined) out[to] = d[from];
  if (d.inclusions !== undefined) out.inclusions = d.inclusions.filter(Boolean);
  if (d.images !== undefined) out.images = d.images.filter(Boolean);
  if (d.pricing !== undefined) {
    out.pricing = {
      model: d.pricing.model, amount: round2(d.pricing.amount), unitLabel: d.pricing.unit_label || undefined,
      minQty: d.pricing.model === 'fixed' ? 1 : d.pricing.min_qty || 1,
      maxQty: d.pricing.model === 'fixed' ? 1 : d.pricing.max_qty || (d.pricing.model === 'hourly' ? 12 : 20),
    };
  }
  return out;
}

/* ----------------------------------------------------------------- pricing */

/** One cart/booking line at today's price. Throws when the quantity is not allowed. */
function lineFor(service, qty) {
  const p = service.pricing;
  const n = p.model === 'fixed' ? 1 : Number(qty);
  if (!Number.isInteger(n) || n < p.minQty || n > p.maxQty) {
    throw new HttpError(422, `${service.title}: choose between ${p.minQty} and ${p.maxQty}${p.unitLabel ? ` ${p.unitLabel}` : ''}`);
  }
  return {
    service: service._id, title: service.title, pricingModel: p.model, unitLabel: p.unitLabel || (p.model === 'hourly' ? 'hour' : p.model === 'per_unit' ? 'unit' : ''),
    qty: n, unitPrice: p.amount, lineTotal: round2(p.amount * n),
  };
}

/* ------------------------------------------------------------------- slots */

const IST = '+05:30';
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const MAX_DAYS_AHEAD = 60;

function validDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return false;
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
const weekday = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
const startsAt = (date, start) => new Date(`${date}T${start}:00${IST}`);
const todayIST = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

/** Every slot the business works on that date, before bookings and lead time. */
function slotsOn(business, date) {
  if (!validDate(date) || (business.availability?.blockedDates || []).includes(date)) return [];
  const hours = (business.workingHours || []).find((w) => w.day === weekday(date));
  if (!hours || hours.closed || !hours.open || !hours.close) return [];
  const step = business.availability?.slotMinutes || 120;
  const out = [];
  for (let t = minutes(hours.open); t + step <= minutes(hours.close); t += step) out.push({ start: hhmm(t), end: hhmm(t + step) });
  return out;
}

/** The slot, if it can be booked at all (not a past or too-near time, not off the calendar). */
function bookableSlot(business, date, start, now = new Date()) {
  if (!validDate(date)) throw new HttpError(422, 'Choose a valid date');
  const slot = slotsOn(business, date).find((s) => s.start === start);
  if (!slot) throw new HttpError(422, 'That time is not available');
  const earliest = now.getTime() + (business.availability?.leadTimeHours ?? 2) * 3600 * 1000;
  if (startsAt(date, start).getTime() < earliest) throw new HttpError(422, 'That time is too soon. Please choose a later slot.');
  if (date > todayIST(new Date(now.getTime() + MAX_DAYS_AHEAD * 86400000))) throw new HttpError(422, `Bookings open up to ${MAX_DAYS_AHEAD} days ahead`);
  return slot;
}

/** Does the business work at this address? A city must match; pincodes narrow it only when the business listed some. */
function coversAddress(business, { city, pincode }) {
  const area = (business.serviceAreas || []).find((a) => String(a.city).toLowerCase() === String(city || '').trim().toLowerCase());
  if (!area) return false;
  return !area.pincodes?.length || area.pincodes.includes(String(pincode || '').trim());
}

/* ------------------------------------------------------------------ shapes */

const HOURS = (b) => [0, 1, 2, 3, 4, 5, 6].map((day) => {
  const w = (b.workingHours || []).find((x) => x.day === day);
  return { day, closed: !w || !!w.closed, open: w?.open || null, close: w?.close || null };
});
const areas = (b) => (b.serviceAreas || []).map((a) => ({ city: a.city, localities: a.localities || [], pincodes: a.pincodes || [] }));
const ratingOf = (b) => (b.rating?.count ? { avg: b.rating.avg, count: b.rating.count } : null);

function serviceShape(s, { owner = false } = {}) {
  const p = s.pricing || {};
  return {
    id: String(s._id), slug: s.slug, title: s.title, category_key: s.categoryKey, description: s.description || '', inclusions: s.inclusions || [], images: s.images || [],
    pricing: { model: p.model, amount: p.amount, unit_label: p.unitLabel || null, min_qty: p.minQty || 1, max_qty: p.maxQty || 1 },
    duration_minutes: s.durationMinutes || 60,
    ...(owner ? { status: s.status, created_at: s.createdAt } : {}),
  };
}

function ownerBusinessShape(b) {
  const a = b.availability || {};
  const c = b.contact || {};
  return {
    id: String(b._id), slug: b.slug, status: b.status, published_at: b.publishedAt || null,
    business_name: b.businessName || '', tagline: b.tagline || '', about: b.about || '', logo: b.logo || '', cover_image: b.coverImage || '', images: b.images || [],
    category_keys: b.categoryKeys || [], service_areas: areas(b),
    contact: { phone: c.phone || '', whatsapp: c.whatsapp || '', email: c.email || '' },
    availability: { accepting_bookings: a.acceptingBookings !== false, lead_time_hours: a.leadTimeHours ?? 2, slot_minutes: a.slotMinutes || 120, max_per_slot: a.maxPerSlot || 1, blocked_dates: a.blockedDates || [], working_hours: HOURS(b) },
    rating: ratingOf(b), completed_count: b.completedCount || 0,
  };
}

function publishBlockers(b, activeServices) {
  const out = [];
  if (!b.businessName) out.push('Add your business name');
  if (!b.categoryKeys?.length) out.push('Choose at least one category');
  if (!b.serviceAreas?.length) out.push('Add at least one service area');
  if (!(b.workingHours || []).some((w) => !w.closed && w.open && w.close)) out.push('Set your working hours');
  if (!activeServices) out.push('Add at least one active service');
  return out;
}

function card(b, { labels, from = null, serviceCount = 0 }) {
  return {
    id: String(b._id), slug: b.slug, business_name: b.businessName, tagline: b.tagline || null, logo: b.logo || null, cover_image: b.coverImage || null,
    categories: (b.categoryKeys || []).map((k) => ({ key: k, label: labels.get(k) || k })),
    cities: (b.serviceAreas || []).map((a) => a.city).slice(0, 3), starting_price: from, service_count: serviceCount,
    accepting_bookings: b.availability?.acceptingBookings !== false, rating: ratingOf(b), completed_count: b.completedCount || 0, verified: true,
  };
}

function publicBusiness(b, { labels, services, user, reviews }) {
  const c = b.contact || {};
  const from = services.length ? Math.min(...services.map((s) => s.pricing.amount)) : null;
  const a = b.availability || {};
  return {
    ...card(b, { labels, from, serviceCount: services.length }),
    about: b.about || null, images: b.images || [], service_areas: areas(b), working_hours: HOURS(b),
    availability: { lead_time_hours: a.leadTimeHours ?? 2, slot_minutes: a.slotMinutes || 120 },
    contact: { phone: c.phone || user?.phone || null, whatsapp: c.whatsapp || null, email: c.email || null },
    services: services.map((s) => serviceShape(s)),
    reviews, member_since: b.publishedAt || b.createdAt,
  };
}

module.exports = {
  businessSchema, availabilitySchema, serviceCreateSchema, serviceUpdateSchema, businessToModel, availabilityToModel, serviceToModel,
  lineFor, round2, validDate, slotsOn, bookableSlot, coversAddress, startsAt, todayIST, serviceShape, ownerBusinessShape, publishBlockers, card, publicBusiness, dateText, ratingOf,
};
