const mongoose = require('mongoose');

// RNI's own telecalling pipeline, kept apart from the lister's `status` and
// `assignedTo` (services/telecalling).
const TELECALLING_STATUSES = ['new', 'assigned', 'contacted', 'interested', 'not-interested', 'follow-up',
  'site-visit-requested', 'site-visit-scheduled', 'converted', 'lost'];
const telecallingSchema = new mongoose.Schema({
  status: { type: String, enum: TELECALLING_STATUSES },
  channel: { type: String, enum: ['website', 'microsite', 'chatbot', 'admin'] },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'TelecallingEmployee' },
  queuedAt: { type: Date },
  assignedAt: { type: Date },
  lastContactedAt: { type: Date },
  nextFollowUpAt: { type: Date },
  // its telecaller was terminated and nobody else has taken it yet
  handover: { type: Boolean },
}, { _id: false });

const leadSchema = new mongoose.Schema(
  {
    receiver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', index: true },
    project: { type: mongoose.Schema.Types.ObjectId, ref: 'Project', index: true },
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceOffering', index: true },
    bankAuction: { type: mongoose.Schema.Types.ObjectId, ref: 'BankAuctionProperty', index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    message: { type: String },
    consentAt: { type: Date },
    source: { type: String, enum: ['property', 'project', 'service', 'bank-auction', 'contact'], default: 'property' },
    status: {
      type: String,
      enum: ['new', 'contacted', 'visit-scheduled', 'nurturing', 'negotiation', 'booked', 'closed', 'lost'],
      default: 'new',
    },
    score: { type: Number, default: 0, min: 0, max: 100 },
    temperature: { type: String, enum: ['hot', 'warm', 'cold'], default: 'cold' },
    scoreReasons: { type: [String], default: [] },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    assignReason: { type: String, trim: true, maxlength: 200 },
    budgetMin: { type: Number, min: 0 },
    budgetMax: { type: Number, min: 0 },
    prefBhk: { type: String, trim: true, maxlength: 20 },
    prefCity: { type: String, trim: true, maxlength: 80 },
    prefLocality: { type: String, trim: true, maxlength: 120 },
    prefPurpose: { type: String, enum: ['sale', 'rent', 'pg', 'lease'] },
    timeline: { type: String, enum: ['immediate', '1-3-months', '3-6-months', 'just-looking'] },
    finance: { type: String, enum: ['loan', 'self', 'not-sure'] },
    lastFollowupAt: { type: Date },
    followupCount: { type: Number, default: 0, min: 0 },
    bookingAmount: { type: Number, min: 0 },
    bookingDate: { type: Date },
    bookingUnit: { type: String, trim: true, maxlength: 120 },
    bookingNotes: { type: String, trim: true, maxlength: 500 },
    bookedAt: { type: Date },
    // phone|source|listing while this is the person's open lead on that listing
    // (services/enquiry.js); removed once the lead is closed or a day old.
    dedupeKey: { type: String, select: false },
    // present only on leads in RNI's telecalling queue; never sent to listers or buyers
    telecalling: { type: telecallingSchema, select: false },
    notes: {
      type: [{
        text: { type: String, required: true, trim: true, maxlength: 1000 },
        author: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        temperature: { type: String, enum: ['hot', 'warm', 'cold'] },
        statusAfter: { type: String },
        createdAt: { type: Date, default: Date.now },
      }],
      default: [],
    },
  },
  { timestamps: true }
);

leadSchema.index({ receiver: 1, status: 1 });
leadSchema.index({ receiver: 1, temperature: 1 });
leadSchema.index({ assignedTo: 1, status: 1 });
leadSchema.index({ phone: 1 });
// At most one lead may hold a given dedupeKey — this is what stops two
// identical enquiries, on any number of server instances, becoming two leads.
leadSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

leadSchema.index({ 'telecalling.assignee': 1, 'telecalling.status': 1 });
leadSchema.index({ 'telecalling.status': 1, 'telecalling.queuedAt': -1 });

module.exports = mongoose.model('Lead', leadSchema);
module.exports.TELECALLING_STATUSES = TELECALLING_STATUSES;
