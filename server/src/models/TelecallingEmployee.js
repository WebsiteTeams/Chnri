const mongoose = require('mongoose');

// A member of RNI's internal telecalling team. The login itself is a User with
// role `telecaller`; this holds what is specific to the job.
//
// Employment status (are they on the team) and activity status (what they are
// doing right now) are separate on purpose.
const EMPLOYMENT_STATUSES = ['invited', 'active', 'inactive', 'suspended', 'terminated'];
/** Employment statuses that may sign in. */
const SIGN_IN_STATUSES = ['invited', 'active'];
const ACTIVITY_STATUSES = ['available', 'on-call', 'busy', 'on-break', 'offline'];

const telecallingEmployeeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    employmentStatus: { type: String, enum: EMPLOYMENT_STATUSES, default: 'invited' },
    activityStatus: { type: String, enum: ACTIVITY_STATUSES, default: 'offline' },
    activityChangedAt: { type: Date },
    // The number this person is registered under in Superfone (10 digits).
    // Click-to-call identifies an agent by it.
    superfonePhone: { type: String, trim: true, maxlength: 10 },
    // Optional: only if Superfone gives the account an ID for this person.
    superfoneUserId: { type: String, trim: true, maxlength: 60 },
    terminatedAt: { type: Date },
    // when leads may be given to them in turn (India time; 0 = Sunday)
    workingDays: { type: [Number], default: [1, 2, 3, 4, 5, 6] },
    workStart: { type: String, default: '09:00' },
    workEnd: { type: String, default: '18:00' },
    capacity: { type: Number, default: 50, min: 0, max: 1000 }, // open leads at once
    lastAssignedAt: { type: Date },
    statusReason: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true }
);

telecallingEmployeeSchema.index({ employmentStatus: 1 });
telecallingEmployeeSchema.index({ superfonePhone: 1 });

module.exports = mongoose.model('TelecallingEmployee', telecallingEmployeeSchema);
module.exports.EMPLOYMENT_STATUSES = EMPLOYMENT_STATUSES;
module.exports.SIGN_IN_STATUSES = SIGN_IN_STATUSES;
module.exports.ACTIVITY_STATUSES = ACTIVITY_STATUSES;
