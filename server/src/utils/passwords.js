// Staff password rules, and the one-time passwords given to new or reset
// employee accounts. Nothing here is ever logged or stored in clear text.
const crypto = require('crypto');

const STAFF_MIN_LENGTH = 10;
const BCRYPT_MAX_BYTES = 72; // anything past this is silently ignored by bcrypt

// no look-alikes (0/O, 1/l/I): these get read out and typed by hand
const SETS = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '@#$%&*+-=?'];
const TEMP_LENGTH = 16;

const pickFrom = (chars) => chars[crypto.randomInt(chars.length)];

/** A fresh random password with at least one character from every set. */
function generateTemporaryPassword() {
  const all = SETS.join('');
  const chars = SETS.map(pickFrom);
  while (chars.length < TEMP_LENGTH) chars.push(pickFrom(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** How long a temporary password works before an administrator must reset it. */
function temporaryPasswordExpiry() {
  const hours = Number(process.env.TEMP_PASSWORD_HOURS);
  return new Date(Date.now() + (Number.isFinite(hours) && hours > 0 ? hours : 72) * 60 * 60 * 1000);
}

/** An account holding a temporary password that is no longer good. This also
 *  covers accounts created before temporary passwords carried an expiry —
 *  they were all given one shared password, so none of those may be used. */
const temporaryPasswordLapsed = (user) => !!user.mustChangePassword
  && !(user.tempPasswordExpiresAt && new Date(user.tempPasswordExpiresAt) > new Date());

/** Why `password` is not good enough for a staff account, or null if it is. */
function staffPasswordProblem(password, user = {}) {
  if (password.length < STAFF_MIN_LENGTH) return `Staff passwords need at least ${STAFF_MIN_LENGTH} characters`;
  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_BYTES) return 'That password is too long';
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return 'Use an upper-case letter, a lower-case letter, a number and a symbol';
  }
  const lower = password.toLowerCase();
  const personal = [String(user.email || '').split('@')[0], user.phone]
    .map((v) => String(v || '').toLowerCase())
    .filter((v) => v.length >= 4);
  if (personal.some((v) => lower.includes(v))) return 'Do not include your email name or phone number in the password';
  return null;
}

module.exports = {
  STAFF_MIN_LENGTH, generateTemporaryPassword, temporaryPasswordExpiry, temporaryPasswordLapsed, staffPasswordProblem,
};
