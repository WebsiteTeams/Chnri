const mongoose = require('mongoose');

// How many bookings hold one time slot of a business. Reserved with a
// conditional increment, so two customers cannot both take the last place.
const serviceSlotSchema = new mongoose.Schema({
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeServiceBusiness', required: true },
  date: { type: String, required: true }, // YYYY-MM-DD
  start: { type: String, required: true }, // HH:MM
  count: { type: Number, default: 0, min: 0 },
});
serviceSlotSchema.index({ business: 1, date: 1, start: 1 }, { unique: true });

module.exports = mongoose.model('ServiceSlot', serviceSlotSchema);
