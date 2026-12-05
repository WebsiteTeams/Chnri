const mongoose = require('mongoose');

const propertyImageSchema = new mongoose.Schema(
  {
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    category: { type: String, enum: ['gallery', 'interior', 'exterior', 'drone', 'panorama', 'floor-plan', 'layout-plan'] },
    caption: { type: String, trim: true, maxlength: 160 },
    alt: { type: String, trim: true, maxlength: 160 },
    url: { type: String, required: true, trim: true, maxlength: 400 },
    sortOrder: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PropertyImage', propertyImageSchema);
