// Rental management (PG, hostel, apartment, flat, co-living).
// Organization → RentalProperty → Floor → Room → Bed. Every record carries its
// organization and property, so each query can be scoped by both.
//
// These are deliberately separate from the marketplace `Property`: a listing is
// public once published and goes through verification; nothing here is public.
const mongoose = require('mongoose');

const { Schema, model } = mongoose;
const ref = (to, extra = {}) => ({ type: Schema.Types.ObjectId, ref: to, ...extra });
const text = (maxlength, extra = {}) => ({ type: String, trim: true, maxlength, ...extra });
const amount = { type: Number, min: 0, max: 100000000 };

const STAFF_ROLES = ['manager', 'warden', 'accountant', 'receptionist', 'maintenance', 'security'];
const PROPERTY_TYPES = ['pg', 'hostel', 'apartment', 'flat', 'coliving'];
const PROPERTY_STATUSES = ['active', 'inactive', 'maintenance'];
const SHARING = ['single', 'double', 'triple', 'dormitory'];
// 'occupied' and 'reserved' are written only by tenant allocation and booking,
// never by hand, so a bed cannot claim a tenant that does not exist.
const BED_STATUSES = ['available', 'occupied', 'reserved', 'blocked', 'maintenance'];
const MANUAL_BED_STATUSES = ['available', 'blocked', 'maintenance'];
const HELD_BED_STATUSES = ['occupied', 'reserved'];

const organization = new Schema({
  name: text(160, { required: true }),
  owner: ref('User', { required: true, unique: true }),
  phone: text(20),
  email: text(160, { lowercase: true }),
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },
}, { timestamps: true });

// An invitation is addressed to an email address and joins an account only when
// the person signed in with that address accepts it.
const member = new Schema({
  organization: ref('Organization', { required: true }),
  email: text(160, { required: true, lowercase: true }),
  user: ref('User'),
  role: { type: String, enum: STAFF_ROLES, required: true },
  allProperties: { type: Boolean, default: false },
  properties: [ref('RentalProperty')],
  status: { type: String, enum: ['invited', 'active', 'disabled'], default: 'invited' },
  invitedBy: ref('User', { required: true }),
  acceptedAt: Date,
}, { timestamps: true });
member.index({ organization: 1, email: 1 }, { unique: true });
member.index({ user: 1, status: 1 });
member.index({ email: 1, status: 1 });

const rentalProperty = new Schema({
  organization: ref('Organization', { required: true }),
  name: text(160, { required: true }),
  type: { type: String, enum: PROPERTY_TYPES, required: true },
  description: text(4000),
  address: { line1: text(255), locality: text(120), city: text(80), state: text(80), pincode: text(10) },
  latitude: { type: Number, min: -90, max: 90 },
  longitude: { type: Number, min: -180, max: 180 },
  contact: { name: text(120), phone: text(20), email: text(160, { lowercase: true }) },
  amenities: [text(60)],
  images: [text(400)],
  // only the fields that apply to the type are kept (services/rental/input.js)
  details: {
    genderPolicy: { type: String, enum: ['male', 'female', 'any'] },
    foodIncluded: Boolean,
    gateClosingTime: text(5),
    noticePeriodDays: { type: Number, min: 0, max: 365 },
    totalUnits: { type: Number, min: 0, max: 2000 },
    parkingSlots: { type: Number, min: 0, max: 2000 },
  },
  status: { type: String, enum: PROPERTY_STATUSES, default: 'active' },
  archivedAt: Date,
  listing: ref('Property'), // the marketplace listing it was started from, if any
  createdBy: ref('User', { required: true }),
}, { timestamps: true });
rentalProperty.index({ organization: 1, archivedAt: 1, name: 1 });

const floor = new Schema({
  organization: ref('Organization', { required: true }),
  property: ref('RentalProperty', { required: true }),
  number: { type: Number, required: true, min: -5, max: 100 },
  name: text(60),
  description: text(500),
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
  roomCount: { type: Number, default: 0, min: 0 },
}, { timestamps: true });
floor.index({ property: 1, number: 1 }, { unique: true });

const room = new Schema({
  organization: ref('Organization', { required: true }),
  property: ref('RentalProperty', { required: true }),
  floor: ref('Floor', { required: true }),
  number: text(20, { required: true }),
  key: text(20, { required: true }),
  category: text(60),
  sharing: { type: String, enum: SHARING, required: true },
  capacity: { type: Number, required: true, min: 1, max: 40 },
  bedCount: { type: Number, default: 0, min: 0 },
  ac: { type: Boolean, default: false },
  facilities: [text(60)],
  images: [text(400)],
  rent: amount, // monthly, per bed
  deposit: amount,
  status: { type: String, enum: ['active', 'inactive'], default: 'active' },
}, { timestamps: true });
room.index({ property: 1, key: 1 }, { unique: true });
room.index({ floor: 1 });

const bed = new Schema({
  organization: ref('Organization', { required: true }),
  property: ref('RentalProperty', { required: true }),
  floor: ref('Floor', { required: true }),
  room: ref('Room', { required: true }),
  number: text(20, { required: true }),
  key: text(20, { required: true }),
  category: text(60),
  rent: amount, // empty = the room's
  deposit: amount,
  status: { type: String, enum: BED_STATUSES, default: 'available' },
  availableFrom: Date,
  statusNote: text(300),
  // who holds it, written only by services/rental/allocation.js
  booking: ref('RentalBooking'), // an open booking, possibly ahead of the current tenant
  stay: ref('RentalStay'), // the tenant in it now
  vacatingOn: Date, // set while that tenant is under notice
}, { timestamps: true });
bed.index({ room: 1, key: 1 }, { unique: true });
bed.index({ property: 1, status: 1 });
bed.index({ organization: 1, status: 1 });

const activity = new Schema({
  organization: ref('Organization', { required: true }),
  property: ref('RentalProperty'),
  tenant: ref('RentalTenant'),
  actor: ref('User', { required: true }),
  action: text(60, { required: true }),
  summary: text(300, { required: true }),
  changes: Schema.Types.Mixed, // [{ field, from, to }]
}, { timestamps: true });
activity.index({ property: 1, createdAt: -1 });
activity.index({ organization: 1, createdAt: -1 });
activity.index({ tenant: 1, createdAt: -1 });

module.exports = {
  Organization: model('Organization', organization),
  OrganizationMember: model('OrganizationMember', member),
  RentalProperty: model('RentalProperty', rentalProperty),
  Floor: model('Floor', floor),
  Room: model('Room', room),
  Bed: model('Bed', bed),
  RentalActivity: model('RentalActivity', activity),
  STAFF_ROLES, PROPERTY_TYPES, PROPERTY_STATUSES, SHARING, BED_STATUSES, MANUAL_BED_STATUSES, HELD_BED_STATUSES,
};
