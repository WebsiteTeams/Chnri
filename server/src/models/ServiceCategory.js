const mongoose = require('mongoose');

// Admin-managed categories for the two service divisions. What each profession
// must prove (config/serviceCategoryRules.js) stays in code; this is only what
// the public browses by.
const serviceCategorySchema = new mongoose.Schema(
  {
    division: { type: String, enum: ['professional', 'home'], required: true },
    key: { type: String, required: true, trim: true, lowercase: true, maxlength: 60, match: /^[a-z0-9_]+$/ },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 300 },
    icon: { type: String, trim: true, maxlength: 40 },
    order: { type: Number, default: 100 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

serviceCategorySchema.index({ division: 1, key: 1 }, { unique: true });
serviceCategorySchema.index({ division: 1, active: 1, order: 1 });

module.exports = mongoose.model('ServiceCategory', serviceCategorySchema);
