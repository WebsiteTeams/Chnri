const mongoose = require('mongoose');

// One bookable service of a home service business, with its price.
const homeServiceSchema = new mongoose.Schema(
  {
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeServiceBusiness', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    categoryKey: { type: String, required: true, trim: true, maxlength: 60 },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 180 },
    description: { type: String, trim: true, maxlength: 3000 },
    inclusions: { type: [String], default: [] },
    images: { type: [String], default: [] },
    pricing: {
      model: { type: String, enum: ['fixed', 'hourly', 'per_unit'], required: true },
      amount: { type: Number, required: true, min: 0 },
      unitLabel: { type: String, trim: true, maxlength: 40 },
      minQty: { type: Number, min: 1, default: 1 },
      maxQty: { type: Number, min: 1, default: 20 },
    },
    durationMinutes: { type: Number, min: 15, max: 1440, default: 60 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true }
);

homeServiceSchema.index({ business: 1, status: 1 });
homeServiceSchema.index({ status: 1, categoryKey: 1 });

module.exports = mongoose.model('HomeService', homeServiceSchema);
