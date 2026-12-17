const rateLimit = require('express-rate-limit');

/**
 * Limits for the public and sensitive routes. Every number can be changed from
 * the environment without a deploy of new code, and is read on each request so a
 * test (or an operator restarting with new values) sees the change:
 *
 *   RL_<NAME>_MAX          requests allowed per window
 *   RL_<NAME>_WINDOW_MIN   window length in minutes
 *
 * Counters live in this process's memory. That is accurate for a single
 * instance; with several instances each one counts on its own (so the real
 * ceiling is the limit × the number of instances). Sign-in is not affected: it
 * has its own shared limiter in MongoDB (services/loginThrottle.js).
 */
const DEFAULTS = {
  LEAD_IP: [20, 15],       // enquiries, bot enquiries and visit requests, per address
  LEAD_PHONE: [5, 60],     // …and per phone number, so one person cannot be flooded
  CONTACT: [30, 10],       // phone / WhatsApp reveal
  PROFILE: [300, 15],      // public lister profiles and listing pages: stops a scraper, not a reader
  REGISTER: [10, 60],      // new accounts per address
  PASSWORD: [10, 15],      // password changes per account
  RECOVERY_IP: [5, 15],    // "forgot password" requests per address
  RECOVERY_ID: [3, 60],    // …and per account, so nobody can be mail-bombed from many addresses
  RESET: [10, 15],         // reset-link checks and uses per address
};

function setting(name, which) {
  const [max, minutes] = DEFAULTS[name];
  const raw = Number(process.env[`RL_${name}_${which === 'max' ? 'MAX' : 'WINDOW_MIN'}`]);
  const fallback = which === 'max' ? max : minutes;
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

function limiter(name, { message, key } = {}) {
  return rateLimit({
    // the window is fixed when the limiter is built; the ceiling is looked up each time
    windowMs: setting(name, 'window') * 60 * 1000,
    limit: () => setting(name, 'max'),
    standardHeaders: true,
    legacyHeaders: false,
    ...(key ? { keyGenerator: key } : {}),
    skip: (req) => key && !key(req),
    handler: (req, res) => {
      const seconds = Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - Date.now()) / 1000));
      res.set('Retry-After', String(seconds));
      res.status(429).json({ message: message || 'Too many requests. Please try again shortly.', retry_after_seconds: seconds });
    },
  });
}

const phoneKey = (req) => {
  const digits = String(req.body?.phone || '').replace(/\D/g, '');
  return digits.length === 10 ? `phone:${digits}` : null;
};

const leadByIp = limiter('LEAD_IP', { message: 'You have sent a lot of enquiries. Please wait a little before sending another.' });
const leadByPhone = limiter('LEAD_PHONE', {
  key: phoneKey, message: 'We already have several enquiries for this number. Please wait before sending another.',
});
/** For the routes that turn a visitor's details into a lead. */
const leadSubmission = [leadByIp, leadByPhone];

const contactReveal = limiter('CONTACT', { message: 'Too many contact requests. Please try again shortly.' });
const publicProfile = limiter('PROFILE');
const registration = limiter('REGISTER', { message: 'Too many sign-ups from this address. Please try again later.' });
const passwordChange = limiter('PASSWORD', { message: 'Too many password change attempts. Please try again later.' });

const identifierKey = (req) => {
  const id = String(req.body?.identifier || '').trim().toLowerCase();
  return id.length >= 3 ? `id:${id.slice(0, 160)}` : null;
};
const recovery = [
  limiter('RECOVERY_IP', { message: 'Too many recovery requests. Please try again later.' }),
  limiter('RECOVERY_ID', { key: identifierKey, message: 'Too many recovery requests for this account. Please try again later.' }),
];
const resetAttempt = limiter('RESET', { message: 'Too many attempts. Please try again later.' });

module.exports = { leadSubmission, contactReveal, publicProfile, registration, passwordChange, recovery, resetAttempt, DEFAULTS };
