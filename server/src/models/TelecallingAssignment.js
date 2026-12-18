const mongoose = require('mongoose');

// Who a queued lead was handed to, by whom and why. Never edited or deleted.
const telecallingAssignmentSchema = new mongoose.Schema(
  {
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', required: true },
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'TelecallingEmployee' },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'TelecallingEmployee' }, // empty = returned to the queue
    method: { type: String, enum: ['manual', 'round-robin', 'released'], required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // empty = the system
    reason: { type: String, trim: true, maxlength: 500 },
    trigger: { type: String }, // why the lead was in the queue at the time (models/Lead.js)
  },
  { timestamps: true }
);

telecallingAssignmentSchema.index({ lead: 1, createdAt: -1 });
telecallingAssignmentSchema.index({ to: 1, createdAt: -1 });

module.exports = mongoose.model('TelecallingAssignment', telecallingAssignmentSchema);
