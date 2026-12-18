const mongoose = require('mongoose');

const STATUSES = ['new', 'viewed', 'contacted', 'shortlisted', 'interview_scheduled', 'hired', 'rejected'];
const text = (max) => ({ type: String, trim: true, maxlength: max });

/**
 * One candidate's application to one requirement. A guest has no account, so the
 * details they typed are kept as they were sent (a snapshot). A signed-in
 * candidate also has `applicantId`; their typed details are still stored, because
 * an application should read the same later even if the profile changes.
 *
 * Duplicates are stopped by two unique indexes (below), not by a check-then-insert,
 * so two simultaneous submissions cannot both succeed.
 */
const jobApplicationSchema = new mongoose.Schema(
  {
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'JobRequirement', required: true },
    // copied from the requirement when the application is made, never from the request
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    applicantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },

    applicantName: { ...text(120), required: true },
    mobile: { ...text(10), required: true },
    email: text(160),
    location: text(120),
    experienceLevel: text(30),
    totalExperience: { type: Number, min: 0, max: 60 },
    currentJobTitle: text(120),
    expectedSalary: { type: Number, min: 0, max: 1e9 },
    skills: { type: [{ type: String, trim: true, maxlength: 60 }], default: [] },
    education: text(200),
    coverMessage: text(2000),
    availability: text(120),
    consentAt: { type: Date, required: true },

    // the resume is encrypted and kept in private storage (utils/fileCrypto.js); it has no public address
    resume: {
      fileKey: String, iv: String, authTag: String,
      originalName: text(200), mimeType: text(100), sizeBytes: Number,
    },

    // up to three more files (PDF or image), kept the same way
    supportingDocuments: {
      type: [new mongoose.Schema({ fileKey: String, iv: String, authTag: String, originalName: text(200), mimeType: text(100), sizeBytes: Number }, { _id: false })],
      default: [],
    },

    status: { type: String, enum: STATUSES, default: 'new' },
    statusHistory: {
      type: [new mongoose.Schema({ status: String, at: { type: Date, default: Date.now }, by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' } }, { _id: false })],
      default: [],
    },
    interviewAt: { type: Date },
    interviewNote: text(500),
    ownerNotes: text(3000),
    appliedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// the same mobile number cannot apply twice to one requirement (guest or signed in)…
jobApplicationSchema.index({ jobId: 1, mobile: 1 }, { unique: true });
// …and neither can the same account, whatever number it types
jobApplicationSchema.index({ jobId: 1, applicantId: 1 }, { unique: true, partialFilterExpression: { applicantId: { $type: 'objectId' } } });
jobApplicationSchema.index({ jobId: 1, status: 1, appliedAt: -1 });
jobApplicationSchema.index({ ownerId: 1, appliedAt: -1 });
jobApplicationSchema.index({ ownerId: 1, status: 1 });
jobApplicationSchema.index({ applicantId: 1, appliedAt: -1 }, { partialFilterExpression: { applicantId: { $type: 'objectId' } } });

module.exports = mongoose.model('JobApplication', jobApplicationSchema);
module.exports.STATUSES = STATUSES;
