const mongoose = require('mongoose');

// One document. `lockedUntil` lets only one server hand out leads at a time,
// so round-robin order and capacity hold across instances.
const telecallingSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'default' },
    autoAssign: { type: Boolean, default: false },
    lockedUntil: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('TelecallingSettings', telecallingSettingsSchema);
