const mongoose = require('mongoose');

const STATUSES = ['pending', 'accepted', 'rejected', 'assigned', 'in_progress', 'completed', 'cancelled'];
const text = (max) => ({ type: String, trim: true, maxlength: max });

const item = new mongoose.Schema({
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeService' },
  title: text(140), pricingModel: { type: String, enum: ['fixed', 'hourly', 'per_unit'] }, unitLabel: text(40),
  qty: { type: Number, min: 1 }, unitPrice: { type: Number, min: 0 }, lineTotal: { type: Number, min: 0 },
}, { _id: false });

const history = new mongoose.Schema({
  from: { type: String }, to: { type: String, required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, role: text(20), note: text(500), at: { type: Date, default: Date.now },
}, { _id: false });

// A home service booking. Prices are copied in when it is made and never recomputed.
const serviceBookingSchema = new mongoose.Schema(
  {
    bookingNo: { type: String, required: true, unique: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeServiceBusiness', required: true },
    items: { type: [item], default: [] },
    address: { name: text(120), phone: text(20), line1: text(200), locality: text(120), city: text(80), pincode: text(10) },
    schedule: { date: { type: String, required: true }, slotStart: { type: String, required: true }, slotEnd: text(5), startsAt: { type: Date } },
    notes: text(600),
    totals: { subtotal: { type: Number, min: 0 }, fee: { type: Number, min: 0, default: 0 }, total: { type: Number, min: 0 } },
    status: { type: String, enum: STATUSES, default: 'pending' },
    statusHistory: { type: [history], default: [] },
    technician: { name: text(120), phone: text(20) },
    rejectionReason: text(500),
    cancellation: { by: text(20), reason: text(500), at: { type: Date } },
    paymentMode: { type: String, enum: ['pay_after_service', 'online'], default: 'pay_after_service' },
    paymentStatus: { type: String, enum: ['unpaid', 'partial', 'paid', 'partially_refunded', 'refunded'], default: 'unpaid' },
    ledger: { charged: { type: Number, default: 0, min: 0 }, refunded: { type: Number, default: 0, min: 0 } },
    reviewedAt: { type: Date },
    dispute: {
      status: { type: String, enum: ['none', 'open', 'resolved'], default: 'none' },
      reason: text(1000), openedAt: { type: Date }, resolution: text(1000), resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, resolvedAt: { type: Date },
    },
  },
  { timestamps: true }
);

serviceBookingSchema.index({ customer: 1, createdAt: -1 });
serviceBookingSchema.index({ provider: 1, status: 1, 'schedule.date': 1 });
serviceBookingSchema.index({ business: 1, 'schedule.date': 1 });
serviceBookingSchema.index({ status: 1, createdAt: 1 });

module.exports = mongoose.model('ServiceBooking', serviceBookingSchema);
module.exports.STATUSES = STATUSES;
