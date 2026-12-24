const mongoose = require('mongoose');

// One piece of a professional's portfolio.
const professionalProjectSchema = new mongoose.Schema(
  {
    profile: { type: mongoose.Schema.Types.ObjectId, ref: 'ProfessionalProfile', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, trim: true, maxlength: 3000 },
    location: { type: String, trim: true, maxlength: 120 },
    year: { type: Number, min: 1950, max: 2100 },
    categoryKey: { type: String, trim: true, maxlength: 60 },
    coverImage: { type: String, trim: true, maxlength: 400 },
    images: { type: [String], default: [] },
    order: { type: Number, default: 0 },
    status: { type: String, enum: ['draft', 'published'], default: 'published' },
  },
  { timestamps: true }
);

professionalProjectSchema.index({ profile: 1, status: 1, order: 1, createdAt: -1 });

module.exports = mongoose.model('ProfessionalProject', professionalProjectSchema);
