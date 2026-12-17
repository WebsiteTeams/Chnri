const mongoose = require('mongoose');
const parts = require('./PropertyFields');

const propertyImageSchema = new mongoose.Schema(
  {
    url: { type: String, required: true, trim: true, maxlength: 400 },
    sortOrder: { type: Number, default: 0 },
  },
  { _id: false }
);

const propertySchema = new mongoose.Schema(
  {
    // set by an administrator: enquiries on it go to RNI's telecallers (services/telecalling)
    rniManaged: { type: Boolean, default: false, select: false },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 240 },
    description: { type: String },
    purpose: { type: String, enum: ['sale', 'rent', 'pg', 'lease'], default: 'sale' },
    propertyType: { type: String, enum: ['apartment', 'villa', 'independent-house', 'plot', 'office', 'shop', 'warehouse', 'farmhouse'], default: 'apartment' },
    bhk: { type: Number, min: 0, max: 20 },
    bathrooms: { type: Number, min: 0, max: 20 },
    balconies: { type: Number, min: 0, max: 20 },
    furnishing: { type: String, enum: ['unfurnished', 'semi-furnished', 'fully-furnished'] },
    facing: { type: String, trim: true, maxlength: 30 },
    floorNo: { type: Number, min: -5, max: 200 },
    totalFloors: { type: Number, min: 0, max: 200 },
    ageYears: { type: Number, min: 0, max: 100 },
    possession: { type: String, enum: ['ready-to-move', 'under-construction'] },
    builtUpArea: { type: Number, min: 1 },
    carpetArea: { type: Number, min: 0 },
    areaUnit: { type: String, enum: ['sqft', 'sqyd', 'acre', 'cent', 'sqm'], default: 'sqft' },
    price: { type: Number, required: true, min: 1 },
    priceNegotiable: { type: Boolean, default: false },
    maintenance: { type: Number, min: 0 },
    address: { type: String, trim: true, maxlength: 255 },
    locality: { type: String, required: true, trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, trim: true, maxlength: 80 },
    pincode: { type: String, trim: true, maxlength: 10 },
    latitude: { type: Number },
    longitude: { type: Number },
    amenities: { type: [String], default: [] },
    coverImage: { type: String, trim: true, maxlength: 400 },
    tourUrl: { type: String, trim: true, maxlength: 600 },
    tourProvider: { type: String, trim: true, maxlength: 40 },
    videoUrl: { type: String, trim: true, maxlength: 600 },
    floorPlanUrl: { type: String, trim: true, maxlength: 400 },
    aiSummary: { type: String },
    aiSummaryAt: { type: Date },
    aiSummarySource: { type: String, enum: ['ai', 'template'] },
    isFeatured: { type: Boolean, default: false },
    // chosen by an administrator for "Elite properties" on the home page
    isElite: { type: Boolean, default: false },
    eliteAt: { type: Date },
    isVerified: { type: Boolean, default: false },
    // 'pending' = under verification, 'rejected' = turned down by the reviewer,
    // 'approved' = verified but not yet published by the lister; none is public.
    // 'active' and the rest exist only after publication.
    status: { type: String, enum: ['pending', 'rejected', 'approved', 'active', 'sold', 'rented', 'inactive'], default: 'active' },
    // Separate from `status`, which alone decides public visibility
    // (services/propertyLifecycle.js reads the other concepts out of both).
    availability: { type: String, enum: ['available', 'sold', 'rented', 'paused', 'under-construction', 'unavailable'] },
    availabilityDate: { type: Date },
    condition: { type: String, enum: ['new', 'excellent', 'good', 'needs-work'] },
    reraNumber: { type: String, trim: true, maxlength: 80 },
    location: parts.location,
    specs: parts.specs,
    residential: parts.residential,
    land: parts.land,
    commercial: parts.commercial,
    warehouse: parts.warehouse,
    pg: parts.pg,
    pricing: parts.pricing,
    ownerInfo: parts.ownerInfo,
    verification: parts.verification,
    // sent by the form so a double submit creates one listing
    submissionKey: { type: String, maxlength: 80 },
    // set by a bulk import; complete is false only while the import is writing it
    importSource: {
      type: new mongoose.Schema({ batch: { type: mongoose.Schema.Types.ObjectId, ref: 'PropertyImport' }, key: String, complete: Boolean }, { _id: false }),
    },
    aiSummaryView: { type: Number },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 500 },
    views: { type: Number, default: 0 },
  },
  { timestamps: true }
);

propertySchema.index({ city: 1, status: 1 });
propertySchema.index({ purpose: 1, status: 1 });
propertySchema.index({ propertyType: 1, status: 1 });
propertySchema.index({ price: 1, status: 1 });
propertySchema.index({ status: 1 });
propertySchema.index({ locality: 1 });
propertySchema.index({ isFeatured: -1, createdAt: -1 });
// The public listing page: status = 'active' sorted featured-first, newest-first. Without the status
// prefix the database read every active listing and sorted them in memory (about 107 ms at 30,000
// listings, growing with the catalogue); with it the first page is read straight off the index.
propertySchema.index({ status: 1, isFeatured: -1, createdAt: -1, _id: 1 });
propertySchema.index({ user: 1, submissionKey: 1 }, { unique: true, partialFilterExpression: { submissionKey: { $type: 'string' } } });
propertySchema.index({ 'verification.status': 1, status: 1 });

module.exports = mongoose.model('Property', propertySchema);
