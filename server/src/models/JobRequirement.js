const mongoose = require('mongoose');

const CATEGORIES = [
  'Real Estate Sales', 'Telecalling', 'Marketing', 'Customer Support', 'Construction', 'Civil Engineering', 'Architecture',
  'Interior Design', 'Electrical', 'Plumbing', 'Property Management', 'Administration', 'Digital Marketing', 'Photography', 'Other',
];
const JOB_TYPES = ['full-time', 'part-time', 'contract', 'freelance', 'internship', 'temporary'];
const WORK_MODES = ['on-site', 'remote', 'hybrid'];
const EXPERIENCE_LEVELS = ['fresher', 'junior', 'mid', 'senior', 'lead'];
const SALARY_TYPES = ['fixed', 'range', 'commission', 'salary-commission', 'negotiable'];
const PAY_FREQUENCIES = ['hourly', 'daily', 'weekly', 'monthly', 'yearly', 'per-project'];
const CONTACT_PREFERENCES = ['call', 'whatsapp', 'email', 'any'];
const STATUSES = ['draft', 'published', 'paused', 'closed'];

const text = (max) => ({ type: String, trim: true, maxlength: max });
const list = (max, each) => ({ type: [{ type: String, trim: true, maxlength: each }], default: [], validate: [(v) => v.length <= max, `At most ${max} items`] });

/**
 * A hiring requirement posted by an owner, agent, builder or service provider.
 * There is no approval step: `published` means public at once. "Expired" is not
 * stored; it is a published requirement whose `expiresAt` has passed (see
 * services/jobs.js `stateOf`), so nothing needs a scheduled job to flip it.
 */
const jobRequirementSchema = new mongoose.Schema(
  {
    title: { ...text(160), required: true },
    slug: { ...text(220), required: true, unique: true },
    category: { type: String, enum: CATEGORIES, required: true },
    description: { ...text(8000), required: true },
    responsibilities: list(30, 300),
    qualifications: text(1000),
    skills: list(40, 60),
    benefits: list(30, 200),
    companyName: { ...text(160), required: true },

    // never taken from the request: the signed-in account that posted it
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    ownerRole: { type: String, enum: ['owner', 'agent', 'builder', 'service', 'admin'], required: true },

    location: {
      country: { ...text(80), default: 'India' },
      state: text(80),
      city: { ...text(80), required: true },
      area: text(120),
      address: text(300),
    },
    jobType: { type: String, enum: JOB_TYPES, required: true },
    workMode: { type: String, enum: WORK_MODES, required: true },
    experience: {
      level: { type: String, enum: EXPERIENCE_LEVELS, default: 'fresher' },
      minYears: { type: Number, min: 0, max: 60, default: 0 },
      maxYears: { type: Number, min: 0, max: 60 },
    },
    education: text(200),
    vacancies: { type: Number, required: true, min: 1, max: 10000 },

    salary: {
      type: { type: String, enum: SALARY_TYPES, default: 'negotiable' },
      min: { type: Number, min: 0, max: 1e9 },
      max: { type: Number, min: 0, max: 1e9 },
      frequency: { type: String, enum: PAY_FREQUENCIES, default: 'monthly' },
    },
    commission: text(500),

    applicationDeadline: { type: Date },
    contactPreference: { type: String, enum: CONTACT_PREFERENCES, default: 'any' },
    instructions: text(1000),

    status: { type: String, enum: STATUSES, default: 'published' },
    publishedAt: { type: Date },
    // when applications stop: the deadline (end of that day), or 60 days after publishing when there is none
    expiresAt: { type: Date },
    // set when an owner "deletes" a requirement that has applications: hidden from lists, history kept
    archivedAt: { type: Date },

    // counters kept in step by the application routes; the owner dashboard reads these
    totalApplications: { type: Number, default: 0, min: 0 },

    // Moderation. Separate from `status` so the owner's own choice survives a suspension.
    suspension: {
      active: { type: Boolean, default: false },
      reason: text(500),
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: { type: Date },
    },
    moderationHistory: {
      type: [new mongoose.Schema({
        action: { type: String, enum: ['suspend', 'restore'], required: true },
        reason: text(500),
        by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        at: { type: Date, default: Date.now },
      }, { _id: false })],
      default: [],
    },
  },
  { timestamps: true }
);

// the public list: published, newest first, narrowed by category / city / type
jobRequirementSchema.index({ status: 1, publishedAt: -1 });
jobRequirementSchema.index({ status: 1, category: 1, publishedAt: -1 });
jobRequirementSchema.index({ status: 1, 'location.city': 1, publishedAt: -1 });
// the owner's own list
jobRequirementSchema.index({ ownerId: 1, createdAt: -1 });
jobRequirementSchema.index({ expiresAt: 1 });

module.exports = mongoose.model('JobRequirement', jobRequirementSchema);
Object.assign(module.exports, { CATEGORIES, JOB_TYPES, WORK_MODES, EXPERIENCE_LEVELS, SALARY_TYPES, PAY_FREQUENCIES, CONTACT_PREFERENCES, STATUSES });
