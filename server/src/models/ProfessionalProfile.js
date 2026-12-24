const mongoose = require('mongoose');

const text = (max) => ({ type: String, trim: true, maxlength: max });
const service = new mongoose.Schema({ title: text(120), description: text(600), feeFrom: { type: Number, min: 0 }, feeUnit: text(40) }, { _id: false });
const qualification = new mongoose.Schema({ title: text(120), institution: text(120), year: { type: Number, min: 1900, max: 2100 }, credentialNo: text(60) }, { _id: false });
const experience = new mongoose.Schema({ role: text(120), organisation: text(120), fromYear: { type: Number, min: 1950, max: 2100 }, toYear: { type: Number, min: 1950, max: 2100 }, summary: text(600) }, { _id: false });
const location = new mongoose.Schema({ city: text(80), localities: { type: [String], default: undefined } }, { _id: false });

// The public, portfolio-style profile of a professional service provider.
// One per provider account; whether the public sees it is decided in
// services/servicesPlatform/divisions.js (verified + published + not suspended).
const professionalProfileSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 160 },
    displayName: text(120),
    designation: text(120),
    headline: text(200),
    about: { type: String, trim: true, maxlength: 5000 },
    coverImage: text(400),
    photo: text(400),
    categoryKeys: { type: [String], default: [] },
    expertise: { type: [String], default: [] },
    services: { type: [service], default: [] },
    qualifications: { type: [qualification], default: [] },
    experience: { type: [experience], default: [] },
    experienceYears: { type: Number, min: 0, max: 70 },
    serviceLocations: { type: [location], default: [] },
    consultation: {
      modes: { type: [{ type: String, enum: ['call', 'video', 'visit', 'chat'] }], default: [] },
      availabilityText: text(300),
      fee: { type: Number, min: 0 },
      feeUnit: text(40),
      freeFirstCall: { type: Boolean, default: false },
    },
    pricingNote: text(1000),
    contact: { phone: text(20), whatsapp: text(20), email: text(160), hidePhone: { type: Boolean, default: false } },
    social: { website: text(300), linkedin: text(300), instagram: text(300), youtube: text(300) },
    brandColor: text(7),
    status: { type: String, enum: ['draft', 'published', 'hidden'], default: 'draft' },
    publishedAt: { type: Date },
    // filled in by the review system (a later phase)
    rating: { avg: { type: Number, min: 0, max: 5 }, count: { type: Number, default: 0, min: 0 } },
  },
  { timestamps: true }
);

professionalProfileSchema.index({ status: 1, categoryKeys: 1 });
professionalProfileSchema.index({ status: 1, 'serviceLocations.city': 1 });
professionalProfileSchema.index({ status: 1, publishedAt: -1 });

module.exports = mongoose.model('ProfessionalProfile', professionalProfileSchema);
