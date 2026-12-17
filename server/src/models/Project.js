const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema(
  {
    // set by an administrator: enquiries on it go to RNI's telecallers (services/telecalling)
    rniManaged: { type: Boolean, default: false, select: false },
    builder: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, unique: true, trim: true, maxlength: 240 },
    tagline: { type: String, trim: true, maxlength: 200 },
    description: { type: String },
    projectType: { type: String, enum: ['apartment', 'villa', 'plot', 'commercial', 'township'], default: 'apartment' },
    configuration: { type: String, trim: true, maxlength: 120 },
    minPrice: { type: Number, min: 0 },
    maxPrice: { type: Number, min: 0 },
    minArea: { type: Number, min: 0 },
    maxArea: { type: Number, min: 0 },
    totalUnits: { type: Number, min: 0 },
    towers: { type: Number, min: 0 },
    locality: { type: String, required: true, trim: true, maxlength: 120 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    address: { type: String, trim: true, maxlength: 255 },
    reraNo: { type: String, trim: true, maxlength: 80 },
    possessionOn: { type: Date },
    amenities: { type: [String], default: [] },
    coverImage: { type: String, trim: true, maxlength: 400 },
    status: { type: String, enum: ['upcoming', 'ongoing', 'completed'], default: 'ongoing' },
    isFeatured: { type: Boolean, default: false },
    featuredAt: { type: Date },
    isTrending: { type: Boolean, default: false },
    trendingAt: { type: Date },
    views: { type: Number, default: 0 },
    aiSummary: { type: String },
    aiSummaryAt: { type: Date },
    aiSummarySource: { type: String, enum: ['ai', 'template'] },

    // Compliance verification — separate from `status` (construction stage) and
    // from `reraNo` (freeform, shown on the public listing). This is the
    // document-backed admin review gate: RERA promoter identity, land rights,
    // government approvals. See server/src/routes/admin.routes.js.
    verificationStatus: { type: String, enum: ['not_submitted', 'submitted', 'under_review', 'verified', 'rejected'], default: 'not_submitted' },
    reraPromoterName: { type: String, trim: true, maxlength: 200 },
    surveyNumbers: { type: [String], default: [] },
    village: { type: String, trim: true, maxlength: 120 },
    taluk: { type: String, trim: true, maxlength: 120 },
    district: { type: String, trim: true, maxlength: 120 },
    landOwnershipType: { type: String, enum: ['owned', 'jda_poa'] },
    landownerName: { type: String, trim: true, maxlength: 200 },
    // When a legally relevant detail last changed. A reviewer's approval must
    // quote this value, so nobody approves details they have not seen.
    materialChangedAt: { type: Date },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    reviewNote: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

projectSchema.index({ city: 1, status: 1 });
projectSchema.index({ status: 1 });

projectSchema.virtual('images', {
  ref: 'ProjectImage',
  localField: '_id',
  foreignField: 'project',
});

module.exports = mongoose.model('Project', projectSchema);
