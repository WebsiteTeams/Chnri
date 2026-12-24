const mongoose = require('mongoose');

// The payment ledger of a booking. Entries are only ever added; a refund is its own entry.
const servicePaymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceBooking', required: true, index: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['charge', 'refund'], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    method: { type: String, enum: ['cash', 'upi', 'card', 'bank', 'gateway', 'other'], required: true },
    status: { type: String, enum: ['pending', 'succeeded', 'failed'], default: 'succeeded' },
    reference: { type: String, trim: true, maxlength: 80 },
    note: { type: String, trim: true, maxlength: 300 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    recordedRole: { type: String, trim: true, maxlength: 20 },
    // reserved for the online-payment adapter; unused until a gateway is chosen
    gateway: { name: String, orderId: String, paymentId: String },
  },
  { timestamps: true }
);
servicePaymentSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ServicePayment', servicePaymentSchema);
