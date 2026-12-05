const mongoose = require('mongoose');

const block = new mongoose.Schema({ title: { type: String, trim: true, maxlength: 80 }, text: { type: String, trim: true, maxlength: 300 } }, { _id: false });
const text = (max) => ({ type: String, trim: true, maxlength: max });
const pack = new mongoose.Schema({ name: { type: String, trim: true, maxlength: 60 }, price: { type: Number, min: 0 }, unit: { type: String, trim: true, maxlength: 40 }, text: { type: String, trim: true, maxlength: 600 } }, { _id: false });
const faq = new mongoose.Schema({ question: { type: String, trim: true, maxlength: 160 }, answer: { type: String, trim: true, maxlength: 600 } }, { _id: false });

const serviceOfferingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 180 },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 220 },
    category: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String },
    priceFrom: { type: Number, min: 0 },
    priceUnit: { type: String, trim: true, maxlength: 40 },
    city: { type: String, trim: true, maxlength: 80 },
    coverImage: { type: String, trim: true, maxlength: 400 },
    // no default: there is no review system, so a new listing has no rating
    rating: { type: Number, min: 0, max: 5 },

    // what the listing's own public website (microsite) shows; all optional
    tagline: text(160),
    gallery: { type: [String], default: undefined },
    features: { type: [block], default: undefined },
    processSteps: { type: [block], default: undefined },
    inclusions: { type: [String], default: undefined },
    serviceAreas: { type: [String], default: undefined },
    workingHours: text(120),
    packages: { type: [pack], default: undefined },
    faqs: { type: [faq], default: undefined },
    providerName: text(160),
    logo: text(400),
    experienceYears: { type: Number, min: 0, max: 70 },
    pricingNote: text(1000),
    brandColor: text(7),
    contact: { phone: text(20), whatsapp: text(20), email: text(160), website: text(300), location: text(200), hideAccountPhone: Boolean },
    social: { facebook: text(300), instagram: text(300), linkedin: text(300), youtube: text(300) },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  },
  { timestamps: true }
);

serviceOfferingSchema.index({ category: 1, status: 1 });

module.exports = mongoose.model('ServiceOffering', serviceOfferingSchema);
