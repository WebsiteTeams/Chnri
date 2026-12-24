const mongoose = require('mongoose');

const text = (max) => ({ type: String, trim: true, maxlength: max });
const area = new mongoose.Schema({ city: text(80), localities: { type: [String], default: undefined }, pincodes: { type: [String], default: undefined } }, { _id: false });
const day = new mongoose.Schema({ day: { type: Number, min: 0, max: 6 }, closed: { type: Boolean, default: false }, open: text(5), close: text(5) }, { _id: false });

// A home service provider's business: the public page, where they work, and when.
const homeServiceBusinessSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 160 },
    businessName: text(160),
    tagline: text(200),
    about: { type: String, trim: true, maxlength: 4000 },
    logo: text(400),
    coverImage: text(400),
    images: { type: [String], default: [] },
    categoryKeys: { type: [String], default: [] },
    serviceAreas: { type: [area], default: [] },
    // 0 = Sunday … 6 = Saturday, times "HH:MM" (India time)
    workingHours: { type: [day], default: [] },
    availability: {
      acceptingBookings: { type: Boolean, default: true },
      leadTimeHours: { type: Number, default: 2, min: 0, max: 720 },
      slotMinutes: { type: Number, default: 120, min: 30, max: 480 },
      maxPerSlot: { type: Number, default: 1, min: 1, max: 50 },
      blockedDates: { type: [String], default: [] },
    },
    contact: { phone: text(20), whatsapp: text(20), email: text(160) },
    status: { type: String, enum: ['draft', 'published', 'hidden'], default: 'draft' },
    publishedAt: { type: Date },
    rating: { avg: { type: Number, min: 0, max: 5 }, count: { type: Number, default: 0, min: 0 } },
    completedCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

homeServiceBusinessSchema.index({ status: 1, categoryKeys: 1 });
homeServiceBusinessSchema.index({ status: 1, 'serviceAreas.city': 1 });
homeServiceBusinessSchema.index({ status: 1, publishedAt: -1 });

module.exports = mongoose.model('HomeServiceBusiness', homeServiceBusinessSchema);
