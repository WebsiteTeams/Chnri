// Rental enquiries, visits, tenants, bookings and stays.
//
// Rental enquiries are not the marketplace `Lead`: that one is read by the
// platform's enquiry pages, its employees and its follow-up bot, and `SiteVisit`
// needs a public listing. These belong to one organization and nobody else.
const mongoose = require('mongoose');

const { Schema, model } = mongoose;
const ref = (to, extra = {}) => ({ type: Schema.Types.ObjectId, ref: to, ...extra });
const text = (maxlength, extra = {}) => ({ type: String, trim: true, maxlength, ...extra });
const amount = { type: Number, min: 0, max: 100000000 };
const oneOf = (values, fallback) => ({ type: String, enum: values, ...(fallback ? { default: fallback } : {}) });

const LEAD_STAGES = ['new', 'contacted', 'interested', 'visit_scheduled', 'visit_completed', 'token_paid', 'booked', 'lost'];
// 'booked' is written only by a booking
const MANUAL_STAGES = LEAD_STAGES.filter((s) => s !== 'booked');
const LEAD_SOURCES = ['walk_in', 'phone', 'whatsapp', 'website', 'listing', 'referral', 'other'];
const VISIT_STATUSES = ['scheduled', 'completed', 'cancelled', 'no_show'];
const TENANT_STATUSES = ['prospective', 'booked', 'active', 'moved_out'];
const KYC_STATUSES = ['pending', 'submitted', 'verified', 'rejected'];
const DOCUMENT_TYPES = ['id_proof', 'address_proof', 'photo', 'joining_form', 'agreement', 'police_verification', 'other'];
const BOOKING_STATUSES = ['confirmed', 'checked_in', 'cancelled'];

const base = { organization: ref('Organization', { required: true }) };

const lead = new Schema({
  ...base,
  property: ref('RentalProperty', { required: true }),
  name: text(120, { required: true }),
  phone: text(20, { required: true }),
  phoneKey: text(15, { required: true }),
  email: text(160, { lowercase: true }),
  source: oneOf(LEAD_SOURCES, 'phone'),
  sourceLead: ref('Lead'), // the marketplace enquiry it was imported from
  sharing: oneOf(['single', 'double', 'triple', 'dormitory']),
  roomCategory: text(60),
  budget: amount,
  moveInBy: Date,
  stage: oneOf(LEAD_STAGES, 'new'),
  assignedTo: ref('User'),
  followUpAt: Date,
  lostReason: text(300),
  tenant: ref('RentalTenant'),
  notes: [{ text: text(1000, { required: true }), author: ref('User'), at: { type: Date, default: Date.now } }],
  timeline: [{ _id: false, text: text(300), actor: ref('User'), at: { type: Date, default: Date.now } }],
  // property|phone while the enquiry is open, so it is not entered twice
  openKey: { type: String, select: false },
  createdBy: ref('User', { required: true }),
}, { timestamps: true });
lead.index({ organization: 1, stage: 1, createdAt: -1 });
lead.index({ organization: 1, property: 1, followUpAt: 1 });
lead.index({ openKey: 1 }, { unique: true, partialFilterExpression: { openKey: { $type: 'string' } } });
lead.index({ organization: 1, sourceLead: 1 }, { unique: true, partialFilterExpression: { sourceLead: { $type: 'objectId' } } });

const visit = new Schema({
  ...base,
  property: ref('RentalProperty', { required: true }),
  lead: ref('RentalLead', { required: true }),
  scheduledAt: { type: Date, required: true },
  status: oneOf(VISIT_STATUSES, 'scheduled'),
  notes: text(500),
  outcome: text(500),
  createdBy: ref('User', { required: true }),
}, { timestamps: true });
visit.index({ organization: 1, property: 1, scheduledAt: 1 });
visit.index({ lead: 1, scheduledAt: -1 });

const person = { name: text(120), relation: text(60), phone: text(20) };

const tenant = new Schema({
  ...base,
  // where the tenant lives or is booked now, else where they last stayed;
  // staff limited to some properties see only tenants of those
  properties: [ref('RentalProperty')],
  status: oneOf(TENANT_STATUSES, 'prospective'),
  name: text(120, { required: true }),
  phone: text(20, { required: true }),
  phoneKey: text(15, { required: true }),
  email: text(160, { lowercase: true }),
  gender: oneOf(['male', 'female', 'other']),
  dateOfBirth: Date,
  occupation: text(120),
  institution: text(160),
  permanentAddress: { data: String, iv: String, authTag: String }, // encrypted
  guardian: person,
  emergency: person,
  kyc: { status: oneOf(KYC_STATUSES, 'pending'), note: text(300), by: ref('User'), at: Date },
  lead: ref('RentalLead'),
  createdBy: ref('User', { required: true }),
}, { timestamps: true });
tenant.index({ organization: 1, phoneKey: 1 }, { unique: true });
tenant.index({ organization: 1, status: 1, name: 1 });

const tenantDocument = new Schema({
  ...base,
  tenant: ref('RentalTenant', { required: true }),
  type: oneOf(DOCUMENT_TYPES),
  fileKey: { type: String, required: true },
  iv: { type: String, required: true },
  authTag: { type: String, required: true },
  originalName: text(200),
  mimeType: text(80),
  sizeBytes: Number,
  uploadedBy: ref('User', { required: true }),
}, { timestamps: true });
tenantDocument.index({ tenant: 1, createdAt: -1 });

const booking = new Schema({
  ...base,
  property: ref('RentalProperty', { required: true }),
  room: ref('Room', { required: true }),
  bed: ref('Bed', { required: true }),
  tenant: ref('RentalTenant', { required: true }),
  lead: ref('RentalLead'),
  moveInDate: { type: Date, required: true },
  rent: amount,
  deposit: amount,
  // what staff say they received; payments are not processed or verified here
  tokenAmount: amount,
  tokenNote: text(200),
  status: oneOf(BOOKING_STATUSES, 'confirmed'),
  cancelReason: text(300),
  createdBy: ref('User', { required: true }),
}, { timestamps: true });
booking.index({ organization: 1, status: 1, moveInDate: 1 });
booking.index({ bed: 1 }, { unique: true, name: 'one_open_booking_per_bed', partialFilterExpression: { status: 'confirmed' } });
booking.index({ tenant: 1 }, { unique: true, name: 'one_open_booking_per_tenant', partialFilterExpression: { status: 'confirmed' } });

const stay = new Schema({
  ...base,
  property: ref('RentalProperty', { required: true }),
  room: ref('Room', { required: true }),
  bed: ref('Bed', { required: true }),
  tenant: ref('RentalTenant', { required: true }),
  booking: ref('RentalBooking'),
  // as they were at the time, so history survives renames and removals
  label: text(200),
  status: oneOf(['active', 'ended'], 'active'),
  startDate: { type: Date, required: true },
  endDate: Date,
  endReason: oneOf(['moved_out', 'transferred']),
  endNote: text(500),
  noticeGivenOn: Date,
  expectedMoveOut: Date,
  rent: amount,
  deposit: amount,
  agreement: { reference: text(80), startDate: Date, endDate: Date },
  transferredFrom: ref('RentalStay'),
  createdBy: ref('User', { required: true }),
}, { timestamps: true });
stay.index({ bed: 1 }, { unique: true, name: 'one_tenant_per_bed', partialFilterExpression: { status: 'active' } });
stay.index({ tenant: 1 }, { unique: true, name: 'one_bed_per_tenant', partialFilterExpression: { status: 'active' } });
stay.index({ tenant: 1, startDate: -1 });
stay.index({ bed: 1, startDate: -1 }, { name: 'bed_history' });
stay.index({ organization: 1, status: 1, expectedMoveOut: 1 });

module.exports = {
  RentalLead: model('RentalLead', lead),
  RentalVisit: model('RentalVisit', visit),
  RentalTenant: model('RentalTenant', tenant),
  TenantDocument: model('TenantDocument', tenantDocument),
  Booking: model('RentalBooking', booking),
  Stay: model('RentalStay', stay),
  LEAD_STAGES, MANUAL_STAGES, LEAD_SOURCES, VISIT_STATUSES, TENANT_STATUSES, KYC_STATUSES, DOCUMENT_TYPES, BOOKING_STATUSES,
};
