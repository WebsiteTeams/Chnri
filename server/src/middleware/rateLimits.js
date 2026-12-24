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
  JOB_APPLY_IP: [10, 60],  // job applications per address
  JOB_APPLY_MOBILE: [4, 60], // …and per mobile number, so one person cannot be spammed with applications or spam one employer
  JOB_POST: [20, 60],      // new / edited requirements per account
  JOB_REPORT: [10, 60],    // reports of a requirement, per address
  COMMUNITY_POST: [15, 60],     // community posts and edits, per account
  COMMUNITY_MEDIA: [30, 60],    // image uploads
  COMMUNITY_COMMENT: [30, 10],
  COMMUNITY_CONNECT: [30, 60],  // connection requests
  COMMUNITY_REPORT: [15, 60],
  COMMUNITY_REACT: [200, 10],   // likes and saves
  INVESTMENT_APPLY: [10, 60],   // investor / provider / consultant applications and profile edits, per account
  INVESTMENT_UPLOAD: [60, 60],  // investment images and documents, per account
  INVESTMENT_ENQUIRY: [10, 60], // new enquiries, per account
  INVESTMENT_REFERRAL: [20, 60], // consultant referrals, per account
  INVESTMENT_MICROSITE: [600, 10], // microsite builder saves (autosave included), per account
  INVESTMENT_CALC: [60, 10],    // return calculator previews, per account
  SERVICES_EDIT: [200, 10],     // portfolio, project and division edits, per account
  SERVICES_BOOKING: [20, 60],   // new bookings, per account
  SERVICES_REVIEW: [20, 60],    // reviews and replies, per account
  ONBOARDING: [60, 60],         // feature walk-through finished or skipped, per account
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

const mobileKey = (req) => {
  const digits = String(req.body?.mobile || '').replace(/\D/g, '').slice(-10);
  return digits.length === 10 ? `mobile:${digits}` : null;
};
const accountKey = (req) => (req.user ? `user:${req.user._id}` : null);
const jobApplyByIp = limiter('JOB_APPLY_IP', { message: 'You have sent a lot of applications. Please wait a little before applying again.' });
const jobApplyByMobile = limiter('JOB_APPLY_MOBILE', { key: mobileKey, message: 'We already have several applications from this number. Please wait before applying again.' });
const jobPosting = limiter('JOB_POST', { key: accountKey, message: 'You have posted or edited a lot of requirements. Please try again later.' });
const jobReporting = limiter('JOB_REPORT', { message: 'Too many reports from this address. Please try again later.' });

const communityLimit = Object.fromEntries(['post', 'media', 'comment', 'connect', 'report', 'react']
  .map((n) => [n, limiter(`COMMUNITY_${n.toUpperCase()}`, { key: accountKey, message: 'You are doing that too often. Please wait a little.' })]));

const investmentLimit = {
  apply: limiter('INVESTMENT_APPLY', { key: accountKey, message: 'You are doing that too often. Please wait a little.' }),
  upload: limiter('INVESTMENT_UPLOAD', { key: accountKey, message: 'Too many uploads. Please wait a little.' }),
  enquiry: limiter('INVESTMENT_ENQUIRY', { key: accountKey, message: 'You have sent several enquiries. Please wait a little before sending another.' }),
  referral: limiter('INVESTMENT_REFERRAL', { key: accountKey, message: 'You have sent many referrals. Please wait a little.' }),
  microsite: limiter('INVESTMENT_MICROSITE', { key: accountKey, message: 'You are saving too often. Please wait a moment.' }),
  calc: limiter('INVESTMENT_CALC', { key: accountKey, message: 'Too many calculations. Please wait a little.' }),
};

const servicesLimit = {
  booking: limiter('SERVICES_BOOKING', { key: accountKey, message: 'You have made several bookings. Please wait a little.' }),
  review: limiter('SERVICES_REVIEW', { key: accountKey, message: 'You are doing that too often. Please wait a little.' }),
  edit: limiter('SERVICES_EDIT', { key: accountKey, message: 'You are saving too often. Please wait a moment.' }),
};

const onboardingLimit = limiter('ONBOARDING', { key: accountKey, message: 'You are doing that too often. Please wait a little.' });

module.exports = { onboardingLimit, servicesLimit, investmentLimit, communityLimit, jobApplyByIp, jobApplyByMobile, jobPosting, jobReporting, leadSubmission, contactReveal, publicProfile, registration, passwordChange, recovery, resetAttempt, DEFAULTS };
