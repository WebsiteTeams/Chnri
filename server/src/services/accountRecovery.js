// Forgotten-password recovery by email link.
//
//  request(identifier)  - always answers the same way. If the identifier (email
//                         or mobile) belongs to an active account that has an
//                         email address, a one-time link is emailed.
//  inspect(token)       - says whether a link is still usable (for the page).
//  reset(token, pw)     - sets the new password, once.
//
// The token is never stored, logged, returned or put anywhere except the
// email: only its hash is saved. If no email provider is configured the link
// cannot be delivered; that is logged (without the token) and nothing else changes.
// SMS recovery needs an SMS provider and is not built (docs/PHASE_2_...).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const PasswordReset = require('../models/PasswordReset');
const mail = require('./mail');
const loginThrottle = require('./loginThrottle');
const { primaryClientOrigin } = require('../config/origins');
const { passwordProblem } = require('../utils/passwordPolicy');
const { staffPasswordProblem } = require('../utils/passwords');
const { passwordChangeMoment } = require('../middleware/auth');
const { isStaff } = require('./staffScope');
const { HttpError } = require('../utils/helpers');

const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');
const minutes = () => { const n = Number(process.env.RESET_TOKEN_MINUTES); return Number.isFinite(n) && n >= 5 && n <= 1440 ? n : 30; };
const cooldownMs = () => { const n = Number(process.env.RESET_REQUEST_COOLDOWN_SECONDS); return (Number.isFinite(n) && n >= 0 ? n : 60) * 1000; };

const GENERIC = 'If an account matches, we have emailed a link to reset the password. It is valid for a short time. Check your spam folder too.';

const inflight = new Set(); // background sends, so tests (and a clean shutdown) can wait for them
const background = (promise) => { inflight.add(promise); promise.finally(() => inflight.delete(promise)); };
const settled = () => Promise.allSettled([...inflight]);

const maskEmail = (e) => String(e).replace(/^(.).*(@.*)$/, '$1***$2');

async function sendLink(user, token) {
  const origin = primaryClientOrigin();
  if (!mail.isConfigured() || !origin) {
    console.warn(`[recovery] reset link NOT sent: ${!mail.isConfigured() ? 'no email provider is configured (SMTP_HOST / SMTP_USER / SMTP_PASS)' : 'CLIENT_URL is not set'}`);
    return;
  }
  const link = `${origin}/reset-password?token=${encodeURIComponent(token)}`;
  try {
    await mail.send({
      to: user.email,
      subject: 'Reset your RNI Realestate password',
      text: `Hi ${user.name},\n\nSomeone asked to reset the password for your RNI Realestate account. `
        + `Open this link to choose a new password. It works once and expires in ${minutes()} minutes:\n\n${link}\n\n`
        + 'If it was not you, ignore this email: your password stays as it is.\n',
    });
  } catch (e) {
    console.error(`[recovery] email to ${maskEmail(user.email)} failed:`, String(e.message).slice(0, 120));
  }
}

/** Starts a recovery. Never reveals whether the account exists. */
async function request(identifier) {
  const key = loginThrottle.normalizeIdentifier(identifier);
  const user = await User.findOne({ $or: [{ email: key }, { phone: key }] }).select('name email status').lean();
  if (!user || user.status !== 'active' || !user.email) return;

  // one live request per account per cooldown: nobody can be mail-bombed through us
  const recent = await PasswordReset.findOne({ user: user._id, createdAt: { $gt: new Date(Date.now() - cooldownMs()) } }).select('_id').lean();
  if (recent) return;

  const token = crypto.randomBytes(32).toString('base64url');
  // an older unused link stops working as soon as a newer one exists
  await PasswordReset.updateMany({ user: user._id, usedAt: null }, { usedAt: new Date() });
  await PasswordReset.create({ user: user._id, tokenHash: hash(token), expiresAt: new Date(Date.now() + minutes() * 60 * 1000) });
  background(sendLink(user, token));
}

/** @returns {{state:'valid'|'invalid'|'used'|'expired', doc?}} */
async function lookup(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return { state: 'invalid' };
  const doc = await PasswordReset.findOne({ tokenHash: hash(token) }).lean();
  if (!doc) return { state: 'invalid' };
  if (doc.usedAt) return { state: 'used' };
  if (doc.expiresAt <= new Date()) return { state: 'expired' };
  return { state: 'valid', doc };
}

const MESSAGES = {
  invalid: 'This reset link is not valid. Request a new one.',
  used: 'This reset link has already been used. Request a new one if you still need it.',
  expired: 'This reset link has expired. Request a new one.',
};

async function reset(token, newPassword) {
  const found = await lookup(token);
  if (found.state !== 'valid') throw Object.assign(new HttpError(400, MESSAGES[found.state]), { code: found.state });

  const user = await User.findById(found.doc.user).select('+passwordHash email phone name role status').lean();
  if (!user || user.status !== 'active') throw Object.assign(new HttpError(400, MESSAGES.invalid), { code: 'invalid' });

  // a weak password is refused BEFORE the link is used up, so the person can try again
  const weak = passwordProblem(newPassword, user);
  if (weak) throw new HttpError(422, weak);
  if (isStaff(user) || user.role === 'telecaller') {
    const problem = staffPasswordProblem(newPassword, user);
    if (problem) throw new HttpError(422, problem);
  }
  if (await bcrypt.compare(newPassword, user.passwordHash)) throw new HttpError(422, 'Choose a password different from the current one');

  // one conditional write decides who uses the link: a second request at the same moment gets nothing
  const claimed = await PasswordReset.findOneAndUpdate(
    { _id: found.doc._id, usedAt: null, expiresAt: { $gt: new Date() } },
    { usedAt: new Date() }
  ).lean();
  if (!claimed) throw Object.assign(new HttpError(400, MESSAGES.used), { code: 'used' });

  // stamping the change time signs out every session opened with the old password
  await User.updateOne(
    { _id: user._id },
    { $set: { passwordHash: bcrypt.hashSync(newPassword, 10), mustChangePassword: false, passwordChangedAt: passwordChangeMoment() }, $unset: { tempPasswordExpiresAt: 1 } }
  );
  await PasswordReset.updateMany({ user: user._id, usedAt: null }, { usedAt: new Date() });

  if (mail.isConfigured() && user.email) {
    background(mail.send({
      to: user.email, subject: 'Your RNI Realestate password was changed',
      text: `Hi ${user.name},\n\nThe password for your RNI Realestate account was just changed using a reset link. `
        + 'If this was not you, contact us straight away.\n',
    }).catch((e) => console.error('[recovery] notice failed:', String(e.message).slice(0, 120))));
  }
  return user;
}

module.exports = { request, lookup, reset, settled, GENERIC, MESSAGES };
