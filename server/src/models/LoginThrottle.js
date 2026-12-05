const mongoose = require('mongoose');

// Sign-in throttling state (services/loginThrottle.js). It lives in MongoDB —
// the one store every server instance already shares — so the limits hold
// across instances and restarts. Nothing is kept in process memory.
//
//   key        an HMAC of "ip:<address>", "acct:<identifier>" or
//              "trust:<identifier>:<address>" — never the raw value
//   count      failed attempts in the current window (ip / acct rows)
//   expiresAt  when the window — or the block, once the limit is hit — ends;
//              MongoDB removes the row itself after that
const loginThrottleSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  blocked: { type: Boolean, default: false }, // the limit was reached; expiresAt is now the end of the block
  expiresAt: { type: Date, required: true },
}, { versionKey: false });

loginThrottleSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('LoginThrottle', loginThrottleSchema);
