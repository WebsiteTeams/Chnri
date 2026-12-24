const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

// FAIRA (Federation of All India Real Estate Association) membership, declared
// by agents and builders and verified BY HAND by an admin — there is no FAIRA
// API. Independent of approvalStatus. Never loaded unless asked for
// (`.select('+fairaMembership')`), so the private document keys cannot leak
// through a profile, session or list response; services/faira.js shapes it.
const privateFile = { _id: false, fileKey: String, iv: String, authTag: String, originalName: { type: String, maxlength: 200 }, mimeType: String, sizeBytes: Number, uploadedAt: Date };
const fairaSchema = new mongoose.Schema({
  // unset until the member has answered the FAIRA question (true = Yes, false = No)
  isMember: { type: Boolean },
  membershipId: { type: String, trim: true, maxlength: 60 },
  // upper-cased id, set only while the id is "held" (pending / correction / verified)
  // so a second account cannot claim it; released on reject / expire
  membershipKey: { type: String, trim: true, maxlength: 60 },
  certificate: privateFile,
  memberIdCard: privateFile,
  profilePhoto: privateFile,
  designation: { type: String, trim: true, maxlength: 60 },
  customDesignation: { type: String, trim: true, maxlength: 80 },
  boardAffiliation: { type: String, trim: true, maxlength: 60 },
  customBoardAffiliation: { type: String, trim: true, maxlength: 80 },
  state: { type: String, trim: true, maxlength: 80 },
  district: { type: String, trim: true, maxlength: 80 },
  // the member's consent to show designation / board on their public profile
  showPublicly: { type: Boolean, default: false },
  status: { type: String, enum: ['not_member', 'pending', 'verified', 'rejected', 'expired', 'correction_required'], default: 'not_member' },
  rejectionReason: { type: String, trim: true, maxlength: 500 },
  correctionInstructions: { type: String, trim: true, maxlength: 500 },
  verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  verifiedAt: { type: Date },
  submittedAt: { type: Date },
  reviewedAt: { type: Date },
}, { _id: false, timestamps: { createdAt: false, updatedAt: true } });

// How a person left each feature walk-through: finished it, or skipped it. Absent = never seen.
// One small sub-document per feature, so there can never be two records for the same tour.
const tourState = new mongoose.Schema({
  status: { type: String, enum: ['completed', 'skipped'], required: true },
  at: { type: Date, default: Date.now },
}, { _id: false });

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 160 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['owner', 'buyer', 'agent', 'builder', 'service', 'admin', 'employee', 'telecaller'], default: 'owner' },
    companyName: { type: String, trim: true, maxlength: 160 },
    reraId: { type: String, trim: true, maxlength: 60 },
    serviceCategory: { type: String, trim: true, maxlength: 80 },
    experienceYears: { type: Number, min: 0, max: 70 },
    city: { type: String, trim: true, maxlength: 80 },
    locality: { type: String, trim: true, maxlength: 120 },
    about: { type: String },
    avatarUrl: { type: String, trim: true, maxlength: 400 },
    coverUrl: { type: String, trim: true, maxlength: 400 },
    website: { type: String, trim: true, maxlength: 200 },
    isVerified: { type: Boolean, default: false },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved' },
    lastLoginAt: { type: Date },
    // Employees only — who they are in charge of (services/staffScope.js):
    // whole user types, and/or specific users picked by the admin.
    managedPortals: { type: [String], enum: ['owner', 'agent', 'builder', 'service'], default: [] },
    assignedUsers: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
    // Set while an employee is still on the default / reset password.
    mustChangePassword: { type: Boolean, default: false },
    // Until when that temporary password may be used (utils/passwords.js).
    tempPasswordExpiresAt: { type: Date },
    // When the password was last changed or reset. Sessions issued before
    // this moment are refused (middleware/auth.js).
    passwordChangedAt: { type: Date },
    // Who took the last approve / reject decision on this account, and why.
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    approvedAt: { type: Date },
    approvalNote: { type: String, trim: true, maxlength: 500 },
    fairaMembership: { type: fairaSchema, select: false },
    onboarding: {
      microsite: { type: tourState },
      video: { type: tourState },
      tour: { type: tourState },
    },
  },
  { timestamps: true }
);

userSchema.index({ role: 1 });
userSchema.index({ city: 1 });
userSchema.index({ 'fairaMembership.status': 1, 'fairaMembership.submittedAt': -1 });
// one live claim per FAIRA membership id (documents without one are skipped)
userSchema.index({ 'fairaMembership.membershipKey': 1 }, { unique: true, sparse: true });

userSchema.virtual('password').set(function (v) {
  this.passwordHash = bcrypt.hashSync(v, 10);
});

userSchema.methods.comparePassword = function (candidate) {
  return bcrypt.compare(candidate, this.passwordHash);
};

module.exports = mongoose.model('User', userSchema);
