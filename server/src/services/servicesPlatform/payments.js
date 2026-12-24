// The payment ledger of a booking. Entries are only added. The running totals
// on the booking move with a conditional update, so two simultaneous payments
// cannot together exceed the price, and a refund cannot exceed what was paid.
const ServiceBooking = require('../../models/ServiceBooking');
const ServicePayment = require('../../models/ServicePayment');
const { HttpError } = require('../../utils/helpers');
const { round2 } = require('./home');

const EPS = 0.005;

function statusFor({ charged = 0, refunded = 0 }, total) {
  if (refunded > 0 && refunded + EPS >= charged) return 'refunded';
  if (refunded > 0) return 'partially_refunded';
  if (charged + EPS >= total) return 'paid';
  return charged > 0 ? 'partial' : 'unpaid';
}

/** Charges can be taken once a booking is accepted, and while it is still live or just done. */
const CHARGEABLE = ['accepted', 'assigned', 'in_progress', 'completed'];

async function settle(bookingId) {
  const b = await ServiceBooking.findById(bookingId).select('ledger totals').lean();
  const paymentStatus = statusFor(b.ledger, b.totals.total);
  return ServiceBooking.findByIdAndUpdate(bookingId, { paymentStatus }, { new: true });
}

async function record(booking, { kind, amount, method, reference, note, by, role }) {
  const value = round2(amount);
  const field = kind === 'charge' ? 'charged' : 'refunded';
  const guard = kind === 'charge'
    ? { status: { $in: CHARGEABLE }, $expr: { $lte: [{ $subtract: [{ $add: ['$ledger.charged', value] }, '$totals.total'] }, EPS] } }
    : { $expr: { $lte: [{ $subtract: [{ $add: ['$ledger.refunded', value] }, '$ledger.charged'] }, EPS] } };
  const moved = await ServiceBooking.findOneAndUpdate({ _id: booking._id, ...guard }, { $inc: { [`ledger.${field}`]: value } }, { new: true });
  if (!moved) {
    if (kind === 'charge' && !CHARGEABLE.includes(booking.status)) throw new HttpError(409, 'Payments can be recorded once the booking is accepted');
    throw new HttpError(422, kind === 'charge' ? 'That is more than is left to pay' : 'That is more than was paid');
  }
  try {
    const entry = await ServicePayment.create({
      booking: booking._id, customer: booking.customer, provider: booking.provider, kind, amount: value, method,
      reference, note, recordedBy: by, recordedRole: role, status: 'succeeded',
    });
    return { entry, booking: await settle(booking._id) };
  } catch (e) {
    await ServiceBooking.updateOne({ _id: booking._id }, { $inc: { [`ledger.${field}`]: -value } }); // the entry was not written, so neither is the total
    throw e;
  }
}

const shape = (p) => ({
  id: String(p._id), kind: p.kind, amount: p.amount, method: p.method, status: p.status, reference: p.reference || null, note: p.note || null,
  recorded_role: p.recordedRole || null, created_at: p.createdAt,
});

module.exports = { statusFor, record, shape, CHARGEABLE };
