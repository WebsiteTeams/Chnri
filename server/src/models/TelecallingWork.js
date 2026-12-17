// What telecallers record while working a lead. Kept out of `Lead.notes`,
// which the lister who received the enquiry can read.
const mongoose = require('mongoose');

const ref = (model, required = false) => ({ type: mongoose.Schema.Types.ObjectId, ref: model, required });

/** What happened on a call. Separate from the lead's status. */
const DISPOSITIONS = ['answered', 'no-answer', 'busy', 'switched-off', 'wrong-number', 'callback-requested', 'not-interested', 'interested'];
/** Outcomes that mean the customer was actually spoken to. */
const REACHED = ['answered', 'callback-requested', 'not-interested', 'interested'];

// One phone call (services/telecalling/calls.js). `manual`: only the telecaller's
// word. `superfone`: started from here or reported by Superfone, and confirmed
// once it has a `providerKey`. A call from the phone system may match no lead or
// no telecaller.
const callSchema = new mongoose.Schema({
  lead: ref('Lead'),
  employee: ref('TelecallingEmployee'),
  source: { type: String, enum: ['manual', 'superfone'], default: 'manual' },
  disposition: { type: String, enum: DISPOSITIONS }, // as the telecaller saw it
  note: { type: String, trim: true, maxlength: 1000 },
  calledAt: { type: Date, default: Date.now }, // the provider's start time once known
  direction: { type: String, enum: ['inbound', 'outbound'] },
  customerPhone: { type: String, maxlength: 20 },
  providerKey: { type: String }, // Superfone's id for the call
  requestUuid: { type: String }, // returned by click-to-call
  providerDisposition: { type: String, maxlength: 40 },
  duration: { type: Number }, // talk time, seconds
  startedAt: { type: Date },
  answeredAt: { type: Date },
  endedAt: { type: Date },
  // a temporary link that opens the recording: never returned by ordinary reads
  recordingUrl: { type: String, select: false },
  recordingUrlExpiresAt: { type: Date },
  recordingDeletesAt: { type: Date },
  open: { type: Boolean }, // started here and not yet heard about
  noted: { type: Boolean }, // already written to the lead's history
}, { timestamps: true });
callSchema.index({ providerKey: 1 }, { unique: true, partialFilterExpression: { providerKey: { $type: 'string' } } });
// one call at a time for each telecaller
callSchema.index({ employee: 1 }, { unique: true, partialFilterExpression: { open: true } });
callSchema.index({ requestUuid: 1 });
callSchema.index({ employee: 1, calledAt: -1 });
callSchema.index({ lead: 1, calledAt: -1 });
callSchema.index({ calledAt: -1 });

const FOLLOWUP_STATES = ['scheduled', 'completed', 'cancelled'];
const followUpSchema = new mongoose.Schema({
  lead: ref('Lead', true),
  employee: ref('TelecallingEmployee'), // empty while the lead waits in the queue
  dueAt: { type: Date, required: true },
  note: { type: String, trim: true, maxlength: 500 },
  state: { type: String, enum: FOLLOWUP_STATES, default: 'scheduled' },
  closedAt: { type: Date },
  reminderSentAt: { type: Date }, // claimed before the notice is sent, so it is sent once
}, { timestamps: true });
// one pending follow-up per lead: nobody is reminded twice about the same call
followUpSchema.index({ lead: 1 }, { unique: true, partialFilterExpression: { state: 'scheduled' } });
followUpSchema.index({ employee: 1, state: 1, dueAt: 1 });
followUpSchema.index({ state: 1, dueAt: 1 });

// The telecalling timeline of a lead. Never edited or deleted.
const activitySchema = new mongoose.Schema({
  lead: ref('Lead', true),
  by: ref('User'),
  type: { type: String, enum: ['note', 'status', 'call', 'followup'], required: true },
  text: { type: String, trim: true, maxlength: 1200 },
  from: { type: String }, // for a status change
  to: { type: String },
}, { timestamps: true });
activitySchema.index({ lead: 1, createdAt: -1 });
activitySchema.index({ to: 1, createdAt: -1 });
activitySchema.index({ by: 1, createdAt: -1 });

// What a telecaller said they were doing, and when they changed it.
const statusLogSchema = new mongoose.Schema({
  employee: ref('TelecallingEmployee', true),
  status: { type: String, required: true },
}, { timestamps: true });
statusLogSchema.index({ employee: 1, createdAt: -1 });

module.exports = {
  DISPOSITIONS,
  REACHED,
  CallLog: mongoose.model('TelecallingCall', callSchema),
  FollowUp: mongoose.model('TelecallingFollowUp', followUpSchema),
  Activity: mongoose.model('TelecallingActivity', activitySchema),
  StatusLog: mongoose.model('TelecallingStatusLog', statusLogSchema),
};
