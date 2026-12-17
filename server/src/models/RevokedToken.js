const mongoose = require('mongoose');

/** A sign-in token that was ended by logging out. The row deletes itself when the
 *  token would have expired anyway, so the collection only ever holds live ones. */
const schema = new mongoose.Schema({
  jti: { type: String, required: true, unique: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: { createdAt: true, updatedAt: false } });

module.exports = mongoose.model('RevokedToken', schema);
