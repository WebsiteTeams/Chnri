const mongoose = require('mongoose');

// A customer's cart: services of ONE home service business. Expires if left alone.
const serviceCartSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeServiceBusiness', required: true },
    items: { type: [new mongoose.Schema({ service: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeService', required: true }, qty: { type: Number, min: 1, max: 100, default: 1 } }, { _id: false })], default: [] },
    updatedAt: { type: Date, default: Date.now },
  },
  { timestamps: false }
);
serviceCartSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 14 * 24 * 3600 });

module.exports = mongoose.model('ServiceCart', serviceCartSchema);
