const mongoose = require('mongoose');

const REASONS = ['spam', 'misleading', 'fraud', 'discriminatory', 'inappropriate', 'other'];

/** A visitor's report that a requirement breaks the rules. Reviewed by an admin; nothing happens to the requirement automatically. */
const jobReportSchema = new mongoose.Schema(
  {
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'JobRequirement', required: true },
    reason: { type: String, enum: REASONS, required: true },
    details: { type: String, trim: true, maxlength: 1000 },
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // a hash of the address, so one person cannot file the same report over and over; the address itself is not kept
    reporterKey: { type: String, required: true },
    status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open' },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolvedAt: { type: Date },
    resolution: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

jobReportSchema.index({ jobId: 1, reporterKey: 1 }, { unique: true });
jobReportSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('JobReport', jobReportSchema);
module.exports.REASONS = REASONS;
