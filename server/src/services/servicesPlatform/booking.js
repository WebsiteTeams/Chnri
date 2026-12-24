// Home service bookings: making one, the slot it holds, and every status change.
// Each change is one conditional update, so a double click or two people acting
// at once cannot apply the same step twice.
const crypto = require('crypto');
const ServiceBooking = require('../../models/ServiceBooking');
const ServiceSlot = require('../../models/ServiceSlot');
const HomeService = require('../../models/HomeService');
const HomeServiceBusiness = require('../../models/HomeServiceBusiness');
const Notification = require('../../models/Notification');
const home = require('./home');
const { managesUserId } = require('../staffScope');
const { HttpError } = require('../../utils/helpers');

const LIVE = ['pending', 'accepted', 'assigned', 'in_progress'];
const STALE_AFTER_MS = 24 * 3600 * 1000;
const DISPUTE_WINDOW_MS = 7 * 24 * 3600 * 1000;

/* ------------------------------------------------------------------- slots */

/** Takes one place in a slot, or says it is full. */
async function reserveSlot(business, date, start) {
  const max = business.availability?.maxPerSlot || 1;
  const key = { business: business._id, date, start };
  const take = () => ServiceSlot.updateOne({ ...key, count: { $lt: max } }, { $inc: { count: 1 } });
  if ((await take()).modifiedCount) return;
  try {
    await ServiceSlot.create({ ...key, count: 1 });
    return;
  } catch (e) {
    if (e.code !== 11000) throw e;
  }
  if ((await take()).modifiedCount) return; // the row appeared while we looked
  throw new HttpError(409, 'That slot has just been taken. Please choose another.');
}

const releaseSlot = (b) => ServiceSlot.updateOne({ business: b.business, date: b.schedule.date, start: b.schedule.slotStart, count: { $gt: 0 } }, { $inc: { count: -1 } });

/** The slots of a day with how many places are left. */
async function availability(business, date, now = new Date()) {
  const slots = home.slotsOn(business, date);
  if (!slots.length) return [];
  const held = await ServiceSlot.find({ business: business._id, date }).lean();
  const byStart = new Map(held.map((s) => [s.start, s.count]));
  const max = business.availability?.maxPerSlot || 1;
  const earliest = now.getTime() + (business.availability?.leadTimeHours ?? 2) * 3600 * 1000;
  return slots.map((s) => {
    const left = Math.max(0, max - (byStart.get(s.start) || 0));
    return { start: s.start, end: s.end, places_left: left, available: left > 0 && home.startsAt(date, s.start).getTime() >= earliest };
  });
}

/* ------------------------------------------------------------------ create */

/** Prices requested services (of one business) at today's rates. */
async function priceItems(business, requested) {
  if (!requested?.length) throw new HttpError(422, 'Choose at least one service');
  const ids = [...new Set(requested.map((r) => String(r.service_id)))];
  if (ids.length !== requested.length) throw new HttpError(422, 'List each service once');
  const services = await HomeService.find({ _id: { $in: ids }, business: business._id, status: 'active' }).lean();
  const byId = new Map(services.map((s) => [String(s._id), s]));
  const items = requested.map((r) => {
    const s = byId.get(String(r.service_id));
    if (!s) throw new HttpError(422, 'One of the services is no longer available');
    return home.lineFor(s, r.qty ?? 1);
  });
  const subtotal = home.round2(items.reduce((n, i) => n + i.lineTotal, 0));
  return { items, totals: { subtotal, fee: 0, total: subtotal } };
}

function newNumber() {
  return `HB-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

async function create({ customer, business, requested, address, date, slotStart, notes, paymentMode }) {
  if (String(business.user) === String(customer._id)) throw new HttpError(422, 'You cannot book your own business');
  if (business.availability?.acceptingBookings === false) throw new HttpError(409, 'This business is not taking bookings right now');
  if (!home.coversAddress(business, address)) throw new HttpError(422, 'This business does not serve that area');
  const slot = home.bookableSlot(business, date, slotStart);
  const { items, totals } = await priceItems(business, requested);

  await reserveSlot(business, date, slotStart);
  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const booking = await ServiceBooking.create({
          bookingNo: newNumber(), customer: customer._id, provider: business.user, business: business._id, items, totals,
          address, notes, paymentMode: paymentMode || 'pay_after_service',
          schedule: { date, slotStart, slotEnd: slot.end, startsAt: home.startsAt(date, slotStart) },
          statusHistory: [{ to: 'pending', by: customer._id, role: 'customer', at: new Date() }],
        });
        await tell(booking.provider, 'New booking request', `${address.name} booked ${items.map((i) => i.title).join(', ')} for ${date} at ${slotStart}.`, `/dashboard/provider/bookings/${booking._id}`);
        return booking;
      } catch (e) {
        if (e.code !== 11000 || attempt > 3) throw e; // a booking number clash: draw another
      }
    }
  } catch (e) {
    await ServiceSlot.updateOne({ business: business._id, date, start: slotStart, count: { $gt: 0 } }, { $inc: { count: -1 } });
    throw e;
  }
}

/* ------------------------------------------------------------- status moves */

const PROVIDER = ['provider', 'staff'];
const ACTIONS = {
  accept: { from: ['pending'], to: 'accepted', roles: PROVIDER },
  reject: { from: ['pending'], to: 'rejected', roles: PROVIDER, reason: true },
  assign: { from: ['accepted', 'assigned'], to: 'assigned', roles: PROVIDER, technician: true },
  start: { from: ['accepted', 'assigned'], to: 'in_progress', roles: PROVIDER },
  complete: { from: ['in_progress'], to: 'completed', roles: PROVIDER },
  cancel: { from: LIVE, to: 'cancelled', roles: ['customer', 'provider', 'staff', 'system'], reason: true },
};
const TELL = {
  accepted: ['Booking accepted', 'The provider accepted your booking.'],
  rejected: ['Booking declined', 'The provider could not take this booking.'],
  assigned: ['Technician assigned', 'A technician has been assigned to your booking.'],
  in_progress: ['Service started', 'Your service has started.'],
  completed: ['Service completed', 'Your service is complete. Tell others how it went.'],
  cancelled: ['Booking cancelled', 'This booking was cancelled.'],
};

const tell = (user, title, body, link) => Notification.create({ user, kind: 'service', title: title.slice(0, 200), body: body?.slice(0, 600), link }).catch(() => {});

/** Who is this person in relation to the booking? */
async function roleOf(booking, user) {
  if (!user) return null;
  if (String(booking.customer) === String(user._id)) return 'customer';
  if (String(booking.provider) === String(user._id)) return 'provider';
  return (await managesUserId(user, booking.provider)) ? 'staff' : null;
}

async function transition(booking, action, actor, { reason, technician } = {}) {
  const rule = ACTIONS[action];
  if (!rule) throw new HttpError(404, 'Unknown action');
  const role = actor.role;
  if (!rule.roles.includes(role)) throw new HttpError(403, 'You cannot do this to this booking');
  if (rule.reason && !reason) throw new HttpError(422, 'Add a reason');
  if (rule.technician && !technician?.name) throw new HttpError(422, 'Enter the technician\'s name');
  // once the work has started only the platform's staff can stop it
  if (action === 'cancel' && booking.status === 'in_progress' && role !== 'staff') throw new HttpError(409, 'The service has started, so it can only be cancelled by RNI support');
  if (!rule.from.includes(booking.status)) throw new HttpError(409, `This booking is ${booking.status.replace('_', ' ')}, so it cannot be ${rule.to.replace('_', ' ')}`);

  const set = { status: rule.to };
  if (technician) set.technician = { name: technician.name, phone: technician.phone || undefined };
  if (rule.to === 'rejected') set.rejectionReason = reason;
  if (rule.to === 'cancelled') set.cancellation = { by: role, reason, at: new Date() };
  const saved = await ServiceBooking.findOneAndUpdate(
    { _id: booking._id, status: booking.status },
    { $set: set, $push: { statusHistory: { from: booking.status, to: rule.to, by: actor.user?._id, role, note: reason, at: new Date() } } },
    { new: true });
  if (!saved) throw new HttpError(409, 'Its status has just changed. Reload and try again.');

  if (rule.to === 'rejected' || rule.to === 'cancelled') await releaseSlot(saved);
  if (rule.to === 'completed') await HomeServiceBusiness.updateOne({ _id: saved.business }, { $inc: { completedCount: 1 } });

  // tell the other side
  const [title, body] = TELL[rule.to];
  const why = reason ? ` Reason: ${reason}` : '';
  if (role === 'customer') await tell(saved.provider, title, `${saved.address?.name || 'The customer'} cancelled booking ${saved.bookingNo}.${why}`, `/dashboard/provider/bookings/${saved._id}`);
  else await tell(saved.customer, title, `${body}${why}`, `/dashboard/my-bookings/${saved._id}`);
  if (role === 'staff' || role === 'system') await tell(saved.provider, title, `Booking ${saved.bookingNo}: ${body}${why}`, `/dashboard/provider/bookings/${saved._id}`);
  return saved;
}

/** Bookings nobody answered for a day, or whose time has passed, are closed. */
async function expireStale({ now = new Date(), limit = 200 } = {}) {
  const stale = await ServiceBooking.find({ status: 'pending', $or: [{ createdAt: { $lt: new Date(now - STALE_AFTER_MS) } }, { 'schedule.startsAt': { $lt: now } }] }).limit(limit).lean();
  let closed = 0;
  for (const b of stale) {
    try { await transition(b, 'cancel', { role: 'system' }, { reason: 'The provider did not respond in time' }); closed += 1; } catch (e) { if (e.status !== 409) throw e; }
  }
  return closed;
}

function startScheduler(everyMs = 10 * 60 * 1000) {
  const run = () => expireStale().catch((e) => console.error('[services] booking expiry failed:', e.message));
  run();
  return setInterval(run, everyMs).unref();
}

/* ------------------------------------------------------------------ shapes */

const person = (u) => (u ? { name: u.name, phone: u.phone } : null);

/** What each side of a booking is shown. Provider sees the customer's details; the customer sees the provider's once it is accepted. */
function shape(b, audience, { provider, business, payments } = {}) {
  const base = {
    id: String(b._id), booking_no: b.bookingNo, status: b.status, items: b.items.map((i) => ({ title: i.title, pricing_model: i.pricingModel, unit_label: i.unitLabel || null, qty: i.qty, unit_price: i.unitPrice, line_total: i.lineTotal })),
    totals: b.totals, schedule: { date: b.schedule.date, slot_start: b.schedule.slotStart, slot_end: b.schedule.slotEnd }, address: b.address, notes: b.notes || null,
    payment: { mode: b.paymentMode, status: b.paymentStatus, paid: b.ledger?.charged || 0, refunded: b.ledger?.refunded || 0 },
    technician: b.technician?.name ? { name: b.technician.name, phone: b.technician.phone || null } : null,
    rejection_reason: b.rejectionReason || null, cancellation: b.cancellation?.at ? { by: b.cancellation.by, reason: b.cancellation.reason || null, at: b.cancellation.at } : null,
    dispute: b.dispute?.status && b.dispute.status !== 'none' ? { status: b.dispute.status, reason: b.dispute.reason, resolution: b.dispute.resolution || null, opened_at: b.dispute.openedAt } : null,
    reviewed: !!b.reviewedAt, history: (b.statusHistory || []).map((h) => ({ from: h.from || null, to: h.to, role: h.role, note: h.note || null, at: h.at })),
    created_at: b.createdAt,
    business: business ? { id: String(business._id), slug: business.slug, name: business.businessName, logo: business.logo || null } : { id: String(b.business) },
  };
  if (audience === 'customer') {
    const shown = ['accepted', 'assigned', 'in_progress', 'completed'].includes(b.status);
    return { ...base, provider: shown ? { phone: business?.contact?.phone || provider?.phone || null } : null };
  }
  return { ...base, customer: { name: b.address?.name, phone: b.address?.phone } };
}

module.exports = {
  LIVE, ACTIONS, DISPUTE_WINDOW_MS, reserveSlot, releaseSlot, availability, priceItems, create, roleOf, transition, expireStale, startScheduler, shape, tell, person,
};
