// The grouped parts of a property record (see Property.js). Every field is
// optional: listings saved before these existed simply do not have them.
// Which of them are public is decided in one place: services/propertyView.js.
const mongoose = require('mongoose');

const { Schema } = mongoose;
const sub = (fields) => new Schema(fields, { _id: false });
const text = (maxlength) => ({ type: String, trim: true, maxlength });
const count = (max) => ({ type: Number, min: 0, max });
const choice = (...values) => ({ type: String, enum: values });

// `address`, `latitude` and `longitude` on the property itself are the exact,
// restricted location. Only the approximate pin here is ever public.
const location = sub({
  country: text(60),
  district: text(80),
  street: text(160),
  showStreet: Boolean,
  doorNumber: text(40), // private
  surveyNumber: text(80), // private
  mapUrl: text(600), // private: a map link points at the exact place
  landmark: text(160),
  approxLatitude: { type: Number, min: -90, max: 90 },
  approxLongitude: { type: Number, min: -180, max: 180 },
});

const specs = sub({
  totalArea: { type: Number, min: 0 },
  plotArea: { type: Number, min: 0 },
  roadWidth: count(1000), // feet
  coveredParking: count(500),
  openParking: count(500),
  water: text(120),
  electricity: text(120),
});

const residential = sub({
  buildingName: text(120),
  lift: Boolean,
  floors: count(200),
  garden: Boolean,
  waterSource: text(120),
});

const land = sub({
  length: { type: Number, min: 0 }, // feet
  width: { type: Number, min: 0 }, // feet
  cornerPlot: Boolean,
  classification: text(80),
  layoutApproval: choice('approved', 'applied', 'not-approved'),
});

const commercial = sub({
  subtype: text(80),
  powerCapacity: text(60),
  washroom: Boolean,
  roadAccess: text(120),
});

const warehouse = sub({
  ceilingHeight: count(500), // feet
  loadingAccess: text(160),
  truckAccess: Boolean,
  officeSpace: Boolean,
  storage: text(200),
});

const pg = sub({
  sharingType: choice('single', 'double', 'triple', 'four-plus'),
  totalRooms: count(1000),
  availableBeds: count(5000),
  food: choice('included', 'optional', 'not-available'),
  genderPreference: choice('any', 'male', 'female'),
});

// `price` on the property is the expected selling price or monthly rent.
const pricing = sub({
  areaBasis: choice('built-up', 'carpet', 'plot', 'total'),
  advance: { type: Number, min: 0 },
  securityDeposit: { type: Number, min: 0 },
  brokerage: text(120),
  paymentTerms: text(500),
  ownerMinPrice: { type: Number, min: 0 }, // private
});

// Private. The home address and joint owners are stored encrypted.
const sealed = sub({ data: String, iv: String, authTag: String });
const ownerInfo = sub({
  name: text(120),
  mobile: text(20),
  email: text(160),
  ownershipType: choice('single', 'joint'),
  addressEnc: sealed,
  jointOwnersEnc: sealed,
  declaredAt: Date,
});

const historyEntry = new Schema({
  action: { type: String, required: true, maxlength: 60 },
  from: String,
  to: String,
  note: text(1000), // shown to the owner
  by: { type: Schema.Types.ObjectId, ref: 'User' },
  byRole: String,
  at: { type: Date, default: Date.now },
});

const verification = sub({
  // set on listings submitted since mandatory checks exist; older ones are
  // approved the way they always were
  checklist: Boolean,
  contentRevision: Number, // goes up when what a reviewer judges changes
  status: choice('pending', 'in_review', 'reverification_required'),
  submittedAt: Date,
  reviewer: { type: Schema.Types.ObjectId, ref: 'User' },
  assignedAt: Date,
  locationStatus: { ...choice('pending', 'verified', 'failed'), default: 'pending' },
  legalStatus: { ...choice('pending', 'verified', 'failed'), default: 'pending' },
  ownershipStatus: { ...choice('pending', 'verified', 'failed'), default: 'pending' },
  infoRequest: { message: text(1000), at: Date, by: { type: Schema.Types.ObjectId, ref: 'User' } },
  // what the last approval covered, for an accurate public badge
  approvedAt: Date,
  checkedLocation: Boolean,
  checkedDocuments: { type: [String], default: undefined },
  overrideReason: text(500),
  internalNotes: [{ text: text(1000), by: { type: Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now } }],
  history: [historyEntry],
});

module.exports = { location, specs, residential, land, commercial, warehouse, pg, pricing, ownerInfo, verification };
