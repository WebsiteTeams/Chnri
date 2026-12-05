// A flat or unit inside one listing (an apartment building with many homes).
// The building is the listing: verification, publishing, ownership and the
// microsite stay on Property. Plot map shapes (PlotMapUnit) are separate.
const mongoose = require('mongoose');

const UNIT_AVAILABILITY = ['available', 'reserved', 'booked', 'sold', 'unavailable'];
const AREA_UNITS = ['sqft', 'sqyd', 'acre', 'cent', 'sqm'];

/** "a-301", "A - 301" and "A301" are one unit number. */
const unitKey = (value) => String(value ?? '').toUpperCase().replace(/[^\p{L}\p{N}/]/gu, '');

const image = new mongoose.Schema(
  { url: { type: String, required: true, trim: true, maxlength: 400 }, caption: { type: String, trim: true, maxlength: 160 }, category: { type: String, trim: true, maxlength: 30 } },
  { _id: false }
);

const propertyUnitSchema = new mongoose.Schema(
  {
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', required: true, index: true },
    unitNumber: { type: String, required: true, trim: true, maxlength: 40 },
    unitKey: { type: String, required: true, maxlength: 40 },
    unitType: { type: String, trim: true, maxlength: 60 },
    bhk: { type: Number, required: true, min: 0, max: 20 },
    bathrooms: { type: Number, min: 0, max: 20 },
    balconies: { type: Number, min: 0, max: 20 },
    floorNo: { type: Number, min: -5, max: 200 },
    totalFloors: { type: Number, min: 0, max: 200 },
    builtUpArea: { type: Number, required: true, min: 1 },
    areaUnit: { type: String, enum: AREA_UNITS, default: 'sqft' },
    facing: { type: String, trim: true, maxlength: 30 },
    price: { type: Number, min: 0 }, // selling price
    rent: { type: Number, min: 0 }, // monthly
    advance: { type: Number, min: 0 },
    maintenance: { type: Number, min: 0 },
    availability: { type: String, enum: UNIT_AVAILABILITY, default: 'available' },
    description: { type: String, trim: true, maxlength: 2000 },
    amenities: { type: [String], default: [] },
    images: { type: [image], default: [] },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    importBatch: { type: mongoose.Schema.Types.ObjectId, ref: 'PropertyImport' },
  },
  { timestamps: true }
);

propertyUnitSchema.index({ property: 1, unitKey: 1 }, { unique: true });

module.exports = mongoose.model('PropertyUnit', propertyUnitSchema);
module.exports.UNIT_AVAILABILITY = UNIT_AVAILABILITY;
module.exports.AREA_UNITS = AREA_UNITS;
module.exports.unitKey = unitKey;
