const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const RevokedToken = require('../models/RevokedToken');
const User = require('../models/User');
const { getJwtSecret } = require('../config/secrets');
const { temporaryPasswordLapsed } = require('../utils/passwords');
const { recordRefusal } = require('../services/audit');

const seconds = (date) => Math.floor(new Date(date).getTime() / 1000);

/** The moment to record for a password change or reset: the start of the next
 *  second, so every token that exists right now is strictly older than it. */
const passwordChangeMoment = () => new Date((Math.floor(Date.now() / 1000) + 1) * 1000);

/** RNI's telecalling staff work in the telecalling module only. Everything else
 *  refuses them here, including routes that merely ask for a signed-in user,
 *  so a new route is closed to them unless it is listed. */
const TELECALLER_PATHS = /^\/api\/(auth|telecalling|bots\/notifications)(\/|\?|$)/;

function signToken(user) {
  // never issue a token that predates the account's own password change
  const iat = Math.max(Math.floor(Date.now() / 1000), user.passwordChangedAt ? seconds(user.passwordChangedAt) : 0);
  // jti: a unique id per token, so logging out can end this one token (see revokeToken)
  return jwt.sign(
    { id: user._id.toString(), role: user.role, email: user.email, iat },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d', algorithm: 'HS256', jwtid: crypto.randomBytes(16).toString('hex') }
  );
}

/** Only HS256 is ever accepted, whatever the token's own header claims. */
const verifyToken = (token) => jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });

/** Tokens issued before logout could end a session carry no id and cannot be revoked
 *  one by one; they still end on expiry or on a password change. */
const isRevoked = async (payload) => !!payload.jti && !!(await RevokedToken.exists({ jti: payload.jti }));

/** Ends the session that owns `token`. Quietly does nothing for a token that is already invalid. */
async function revokeToken(token) {
  try {
    const payload = verifyToken(token);
    if (!payload.jti) return false;
    await RevokedToken.updateOne({ jti: payload.jti }, { $setOnInsert: { user: payload.id, expiresAt: new Date(payload.exp * 1000) } }, { upsert: true });
    return true;
  } catch { return false; }
}

function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7);
  return null;
}

/** A token issued before the account's password last changed is no longer
 *  valid — changing (or resetting) a password signs every older session out.
 *  `iat` is in whole seconds, so the comparison is too. */
function issuedBeforePasswordChange(payload, user) {
  if (!user.passwordChangedAt) return false;
  return payload.iat < seconds(user.passwordChangedAt);
}

/** Signed-in check. `allowTemporaryPassword` is for the two routes someone
 *  must reach in order to replace a temporary password; everywhere else an
 *  account still holding one is refused. */
const authenticate = ({ allowTemporaryPassword = false } = {}) => async function auth(req, res, next) {
  const token = readToken(req);
  if (!token) return res.status(401).json({ message: 'Login required' });
  try {
    const payload = verifyToken(token);
    if (await isRevoked(payload)) return res.status(401).json({ message: 'Session ended, please login again' });
    const user = await User.findById(payload.id).select('-passwordHash');
    if (!user) return res.status(401).json({ message: 'Account not found' });
    if (issuedBeforePasswordChange(payload, user)) {
      return res.status(401).json({ message: 'Your password was changed. Please login again.' });
    }
    if (user.status !== 'active') return res.status(403).json({ message: 'Account suspended' });
    if (temporaryPasswordLapsed(user)) {
      return res.status(401).json({ message: 'Your temporary password has expired. Ask an administrator to reset it.' });
    }
    req.user = user.toObject();
    if (user.role === 'telecaller' && !TELECALLER_PATHS.test(req.originalUrl)) {
      return res.status(403).json({ message: 'Telecalling accounts cannot use this part of the site' });
    }
    if (user.mustChangePassword && !allowTemporaryPassword) {
      await recordRefusal(req, 'temporary password not yet changed');
      return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Change your temporary password before continuing' });
    }
    return next();
  } catch {
    return res.status(401).json({ message: 'Session expired, please login again' });
  }
};

const requireAuth = authenticate();
const requireAuthAllowTemporary = authenticate({ allowTemporaryPassword: true });

async function optionalAuth(req, _res, next) {
  const token = readToken(req);
  if (!token) return next();
  try {
    const payload = verifyToken(token);
    if (await isRevoked(payload)) return next();
    // managedPortals / assignedUsers: staffScope needs them to decide what an employee may preview.
    const user = await User.findById(payload.id).select('name email role status managedPortals assignedUsers passwordChangedAt mustChangePassword');
    // an account still on a temporary password gets no signed-in extras either
    // telecallers get no signed-in extras on public pages (previews, visitor details)
    if (user && user.role !== 'telecaller' && user.status === 'active' && !user.mustChangePassword && !issuedBeforePasswordChange(payload, user)) {
      req.user = user.toObject();
    }
  } catch { /* ignore bad token */ }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ message: 'Login required' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: `Only ${roles.join(' / ')} accounts can do this` });
    }
    next();
  };
}

/** Blocks posting listings until an admin has approved the account. */
function requireApproved(req, res, next) {
  if (req.user?.approvalStatus === 'pending') {
    return res.status(403).json({ message: 'Your account is pending admin approval. You can post listings once approved.' });
  }
  if (req.user?.approvalStatus === 'rejected') {
    return res.status(403).json({ message: 'Your account application was not approved. Contact support for details.' });
  }
  next();
}

module.exports = { revokeToken, readToken, signToken, requireAuth, requireAuthAllowTemporary, optionalAuth, requireRole, requireApproved, passwordChangeMoment };
