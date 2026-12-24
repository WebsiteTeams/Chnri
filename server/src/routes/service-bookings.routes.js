// Home service bookings: the customer's, the provider's and the platform's side.
// Professional enquiries are a different workflow (service-enquiries.routes.js).
const router = require('express').Router();
const { z } = require('zod');
const ServiceBooking = require('../models/ServiceBooking');
const ServicePayment = require('../models/ServicePayment');
const ServiceReview = require('../models/ServiceReview');
const ServiceCart = require('../models/ServiceCart');
const HomeServiceBusiness = require('../models/HomeServiceBusiness');
const User = require('../models/User');
const booking = require('../services/servicesPlatform/booking');
const payments = require('../services/servicesPlatform/payments');
const reviews = require('../services/servicesPlatform/reviews');
const { bookable } = require('./home-services.routes');
const { managedUserIds, assertPortalAccess } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { requireAuth, requireRole } = require('../middleware/auth');
const { servicesLimit } = require('../middleware/rateLimits');
const { asyncHandler, paginate, HttpError, escapeRegex } = require('../utils/helpers');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 40) : '');
const STATUSES = ServiceBooking.STATUSES;

router.use(requireAuth);

/** Admin, or an employee in charge of service providers. */
async function staffScope(req) {
  if (!['admin', 'employee'].includes(req.user.role)) throw new HttpError(403, 'Not allowed');
  await assertPortalAccess(req.user, 'service');
  return managedUserIds(req.user, 'service');
}

const phone10 = z.string().regex(/^[0-9]{10}$/, 'Enter a valid 10 digit mobile number');
const createBody = z.object({
  business_id: z.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  items: z.array(z.object({ service_id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid service'), qty: z.coerce.number().int().min(1).max(100).optional() })).max(20).optional(),
  address: z.object({
    name: z.string().trim().min(2, 'Enter the name for the visit').max(120),
    phone: phone10,
    line1: z.string().trim().min(5, 'Enter the address').max(200),
    locality: z.string().trim().max(120).optional(),
    city: z.string().trim().min(2, 'Enter the city').max(80),
    pincode: z.string().regex(/^\d{6}$/, 'A pincode has 6 digits'),
  }),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date'),
  slot_start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Choose a time slot'),
  notes: z.string().trim().max(600).optional(),
  payment_mode: z.enum(['pay_after_service', 'online']).optional(),
});

router.post('/', servicesLimit.booking, asyncHandler(async (req, res) => {
  const d = createBody.parse(req.body);
  if (d.payment_mode === 'online') throw new HttpError(422, 'Online payment is not available yet. Choose pay after service.');

  let requested = d.items;
  let fromCart = false;
  let businessId = d.business_id;
  if (requested && !requested.length) throw new HttpError(422, 'Choose at least one service');
  if (!requested) {
    const cart = await ServiceCart.findOne({ customer: req.user._id }).lean();
    if (!cart?.items.length) throw new HttpError(422, 'Your cart is empty');
    requested = cart.items.map((i) => ({ service_id: String(i.service), qty: i.qty }));
    businessId = String(cart.business);
    fromCart = true;
  }
  if (!businessId) {
    // direct booking: the services say which business
    const HomeService = require('../models/HomeService');
    const first = await HomeService.findById(requested[0]?.service_id).select('business').lean();
    businessId = first && String(first.business);
  }
  const business = isId(businessId) ? await HomeServiceBusiness.findById(businessId).lean() : null;
  if (!business || !await bookable(business)) throw new HttpError(404, 'Business not found');

  const created = await booking.create({ customer: req.user, business, requested, address: d.address, date: d.date, slotStart: d.slot_start, notes: d.notes, paymentMode: d.payment_mode });
  if (fromCart) await ServiceCart.deleteOne({ customer: req.user._id });
  res.status(201).json({ data: booking.shape(created.toObject(), 'customer', { business }) });
}));

async function page(req, res, filter) {
  const { page: p, limit, offset } = paginate(req.query);
  if (STATUSES.includes(req.query.status)) filter.status = req.query.status;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date || ''))) filter['schedule.date'] = req.query.date;
  const [rows, total] = await Promise.all([
    ServiceBooking.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    ServiceBooking.countDocuments(filter),
  ]);
  const businesses = new Map((await HomeServiceBusiness.find({ _id: { $in: rows.map((r) => r.business) } }).select('slug businessName logo contact').lean()).map((b) => [String(b._id), b]));
  return { rows, businesses, page: p, limit, total, pages: Math.ceil(total / limit) };
}

router.get('/mine', asyncHandler(async (req, res) => {
  const r = await page(req, res, { customer: req.user._id });
  res.json({ data: r.rows.map((b) => booking.shape(b, 'customer', { business: r.businesses.get(String(b.business)) })), page: r.page, limit: r.limit, total: r.total, pages: r.pages });
}));

router.get('/received', requireRole('service'), asyncHandler(async (req, res) => {
  const [r, counts] = await Promise.all([
    page(req, res, { provider: req.user._id }),
    ServiceBooking.aggregate([{ $match: { provider: req.user._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  res.json({
    data: r.rows.map((b) => booking.shape(b, 'provider', { business: r.businesses.get(String(b.business)) })), page: r.page, limit: r.limit, total: r.total, pages: r.pages,
    counts: Object.fromEntries(STATUSES.map((s) => [s, counts.find((c) => c._id === s)?.n || 0])),
  });
}));

router.get('/admin', asyncHandler(async (req, res) => {
  const scope = await staffScope(req);
  const filter = { provider: { $in: scope } };
  if (req.query.dispute === 'open') filter['dispute.status'] = 'open';
  if (text(req.query.q)) filter.bookingNo = { $regex: `^${escapeRegex(text(req.query.q))}`, $options: 'i' };
  const r = await page(req, res, filter);
  res.json({ data: r.rows.map((b) => booking.shape(b, 'provider', { business: r.businesses.get(String(b.business)) })), page: r.page, limit: r.limit, total: r.total, pages: r.pages });
}));

/** The booking, and who the signed-in person is to it. A stranger gets a plain 404. */
async function load(req) {
  const b = isId(req.params.id) ? await ServiceBooking.findById(req.params.id) : null;
  const role = b && await booking.roleOf(b, req.user);
  if (!b || !role) throw new HttpError(404, 'Booking not found');
  return { b, role };
}

router.get('/:id', asyncHandler(async (req, res) => {
  const { b, role } = await load(req);
  const business = await HomeServiceBusiness.findById(b.business).select('slug businessName logo contact').lean();
  res.json({ data: booking.shape(b.toObject(), role === 'customer' ? 'customer' : 'provider', { business, payments }) });
}));

const technician = z.object({ name: z.string().trim().min(2).max(120), phone: z.string().regex(/^(|\+?[0-9][0-9 -]{6,18})$/, 'Enter a valid phone number').optional() });
const actionBody = z.object({ reason: z.string().trim().min(3, 'Add a reason').max(500).optional(), technician: technician.optional() });

router.post('/:id/:action(accept|reject|assign|start|complete|cancel)', asyncHandler(async (req, res) => {
  const d = actionBody.parse(req.body || {});
  const { b, role } = await load(req);
  const saved = await booking.transition(b, req.params.action, { role, user: req.user }, { reason: d.reason, technician: d.technician });
  if (role === 'staff') await writeAudit(req, { targetUser: saved.provider, action: `service_booking_${req.params.action}`, previousStatus: b.status, newStatus: saved.status, reason: d.reason });
  res.json({ data: booking.shape(saved.toObject(), role === 'customer' ? 'customer' : 'provider') });
}));

/* ---------------------------------------------------------------- payments */

router.get('/:id/payments', asyncHandler(async (req, res) => {
  const { b } = await load(req);
  const rows = await ServicePayment.find({ booking: b._id }).sort({ createdAt: 1, _id: 1 }).lean();
  res.json({ data: rows.map(payments.shape), summary: { total: b.totals.total, paid: b.ledger.charged, refunded: b.ledger.refunded, status: b.paymentStatus } });
}));

const money = z.coerce.number().min(0.01, 'Enter an amount').max(1e8).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use at most two decimal places');
const METHODS = ['cash', 'upi', 'card', 'bank', 'other'];

router.post('/:id/payments', asyncHandler(async (req, res) => {
  const d = z.object({ amount: money, method: z.enum(METHODS), reference: z.string().trim().max(80).optional(), note: z.string().trim().max(300).optional() }).parse(req.body);
  const { b, role } = await load(req);
  if (!['provider', 'staff'].includes(role)) throw new HttpError(403, 'Only the provider can record a payment');
  const out = await payments.record(b, { kind: 'charge', ...d, by: req.user._id, role });
  if (role === 'staff') await writeAudit(req, { targetUser: b.provider, action: 'service_booking_payment', newStatus: out.booking.paymentStatus, reason: `${d.amount} ${d.method}` });
  res.status(201).json({ data: payments.shape(out.entry), summary: { paid: out.booking.ledger.charged, status: out.booking.paymentStatus } });
}));

router.post('/:id/refund', asyncHandler(async (req, res) => {
  const d = z.object({ amount: money, method: z.enum(METHODS), reason: z.string().trim().min(3, 'Add a reason').max(300) }).parse(req.body);
  const { b, role } = await load(req);
  if (role !== 'staff') throw new HttpError(403, 'Only RNI support can refund a payment');
  const out = await payments.record(b, { kind: 'refund', amount: d.amount, method: d.method, note: d.reason, by: req.user._id, role });
  await writeAudit(req, { targetUser: b.provider, action: 'service_booking_refund', newStatus: out.booking.paymentStatus, reason: `${d.amount}: ${d.reason}` });
  await booking.tell(b.customer, 'Refund recorded', `A refund of ₹${d.amount} was recorded for booking ${b.bookingNo}.`, `/dashboard/my-bookings/${b._id}`);
  res.status(201).json({ data: payments.shape(out.entry), summary: { paid: out.booking.ledger.charged, refunded: out.booking.ledger.refunded, status: out.booking.paymentStatus } });
}));

/* ---------------------------------------------------------------- disputes */

router.post('/:id/dispute', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(10, 'Tell us what went wrong').max(1000) }).parse(req.body);
  const { b, role } = await load(req);
  if (role !== 'customer') throw new HttpError(403, 'Only the customer can raise a dispute');
  if (!['completed', 'cancelled'].includes(b.status)) throw new HttpError(409, 'A dispute can be raised once the booking is completed or cancelled');
  const closedAt = b.statusHistory[b.statusHistory.length - 1]?.at || b.updatedAt;
  if (Date.now() - new Date(closedAt).getTime() > booking.DISPUTE_WINDOW_MS) throw new HttpError(409, 'The 7 days for raising a dispute have passed');
  const saved = await ServiceBooking.findOneAndUpdate({ _id: b._id, 'dispute.status': { $in: [null, 'none'] } }, { $set: { dispute: { status: 'open', reason, openedAt: new Date() } } }, { new: true });
  if (!saved) throw new HttpError(409, 'A dispute is already open on this booking');
  await booking.tell(saved.provider, 'A customer raised a dispute', `Booking ${saved.bookingNo}: ${reason}`.slice(0, 600), `/dashboard/provider/bookings/${saved._id}`);
  res.json({ data: booking.shape(saved.toObject(), 'customer') });
}));

router.post('/:id/resolve-dispute', asyncHandler(async (req, res) => {
  const { resolution } = z.object({ resolution: z.string().trim().min(5, 'Write the outcome').max(1000) }).parse(req.body);
  const { b, role } = await load(req);
  if (role !== 'staff') throw new HttpError(403, 'Only RNI support can resolve a dispute');
  const saved = await ServiceBooking.findOneAndUpdate({ _id: b._id, 'dispute.status': 'open' }, { $set: { 'dispute.status': 'resolved', 'dispute.resolution': resolution, 'dispute.resolvedBy': req.user._id, 'dispute.resolvedAt': new Date() } }, { new: true });
  if (!saved) throw new HttpError(409, 'There is no open dispute on this booking');
  await writeAudit(req, { targetUser: b.provider, action: 'service_booking_dispute_resolved', reason: resolution });
  await Promise.all([saved.customer, saved.provider].map((u) => booking.tell(u, 'Dispute resolved', resolution.slice(0, 300), String(u) === String(saved.customer) ? `/dashboard/my-bookings/${saved._id}` : `/dashboard/provider/bookings/${saved._id}`)));
  res.json({ data: booking.shape(saved.toObject(), 'provider') });
}));

/* ------------------------------------------------------------------ review */

router.post('/:id/review', servicesLimit.review, asyncHandler(async (req, res) => {
  const d = z.object({ rating: z.coerce.number().int().min(1).max(5), title: z.string().trim().max(100).optional(), comment: z.string().trim().max(1500).optional() }).parse(req.body);
  const { b, role } = await load(req);
  if (role !== 'customer') throw new HttpError(403, 'Only the customer can review a booking');
  if (b.status !== 'completed') throw new HttpError(409, 'You can review a booking once the service is completed');
  let review;
  try {
    review = await ServiceReview.create({ division: 'home', booking: b._id, customer: req.user._id, provider: b.provider, business: b.business, rating: d.rating, title: d.title, comment: d.comment });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'You have already reviewed this booking');
    throw e;
  }
  await ServiceBooking.updateOne({ _id: b._id }, { reviewedAt: new Date() });
  await reviews.recalculate({ business: b.business });
  await booking.tell(b.provider, 'New review', `${d.rating} star${d.rating === 1 ? '' : 's'} for booking ${b.bookingNo}.`, '/dashboard/provider/reviews');
  res.status(201).json({ data: reviews.publicShape(review.toObject(), req.user.name) });
}));

module.exports = router;
