// An event notification as Superfone sent it. Stored before it is acknowledged,
// because Superfone does not send it again, and processed afterwards.
const mongoose = require('mongoose');

const STATES = ['received', 'processing', 'processed', 'failed', 'dead', 'ignored'];

const eventSchema = new mongoose.Schema({
  // a hash of the body, so a repeated delivery is stored once
  dedupeKey: { type: String, required: true, unique: true },
  event: { type: String, required: true, maxlength: 60 },
  // the body, with the recording link taken out
  payload: { type: mongoose.Schema.Types.Mixed },
  // that link gives access to the recording, so it is kept apart and removed
  // once the call has it
  recordingUrl: { type: String, select: false },
  state: { type: String, enum: STATES, default: 'received' },
  attempts: { type: Number, default: 0 },
  lastError: { type: String, maxlength: 500 },
  nextAttemptAt: { type: Date, default: Date.now },
  lockedAt: { type: Date },
  call: { type: mongoose.Schema.Types.ObjectId, ref: 'TelecallingCall' },
}, { timestamps: true, minimize: false });
eventSchema.index({ state: 1, nextAttemptAt: 1 });

module.exports = mongoose.model('TelecallingCallEvent', eventSchema);
module.exports.STATES = STATES;
