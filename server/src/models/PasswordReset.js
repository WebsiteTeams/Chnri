const mongoose = require('mongoose');

// One password-reset request. The token itself is never stored: only its
// SHA-256 hash, so a copy of this collection cannot be used to reset anyone's
// password. The token is 256 random bits, so a fast hash is enough.
const passwordResetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
  },
  { timestamps: true }
);

// MongoDB removes a request a day after it expired (the app checks expiresAt itself, this only tidies up)
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

module.exports = mongoose.model('PasswordReset', passwordResetSchema);
