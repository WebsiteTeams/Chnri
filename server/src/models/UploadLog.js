const mongoose = require('mongoose');

// One row per accepted upload request, kept for a day: the per-user upload
// quota (routes/upload.routes.js) is counted from these, so it holds across
// restarts and across server instances.
const uploadLogSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  files: { type: Number, required: true, min: 1 },
  bytes: { type: Number, required: true, min: 0 },
  createdAt: { type: Date, default: Date.now, expires: 24 * 60 * 60 },
});

module.exports = mongoose.model('UploadLog', uploadLogSchema);
