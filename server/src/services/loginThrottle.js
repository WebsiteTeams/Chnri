// Brute-force protection for POST /auth/login only.
//
//   per IP       5 failed sign-ins within 60 minutes → that address is blocked
//                from signing in for 60 minutes.
//   per account  10 failed sign-ins on one email / mobile within 60 minutes,
//                from any addresses → sign-in to it is paused for 15 minutes,
//                EXCEPT from an address that has signed in to that account
//                successfully before. So an attacker spraying one account from
//                many addresses is stopped, but cannot lock its real owner out
//                of the devices they normally use — and the pause always ends
//                by itself; nothing is ever locked permanently.
//
// A successful sign-in clears the counters for its address and its account.
// Every limit above is configurable through the environment (see LIMITS).
//
// State is in MongoDB (models/LoginThrottle.js) and every step is one atomic
// update, so it is correct under concurrent requests and across any number of
// server instances. If the store cannot be reached, sign-in is refused (503)
// rather than allowed unthrottled.
const crypto = require('crypto');
const LoginThrottle = require('../models/LoginThrottle');
const { getJwtSecret } = require('../config/secrets');
const { HttpError } = require('../utils/helpers');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** A whole number ≥ `min` from the environment, or the default when unset / invalid. */
function envInt(name, fallback, min = 1) {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= min ? n : fallback;
}

const LIMITS = {
  ipMaxFailed: envInt('LOGIN_MAX_FAILED_PER_IP', 5),
  windowMs: envInt('LOGIN_WINDOW_MINUTES', 60) * MINUTE,
  ipBlockMs: envInt('LOGIN_BLOCK_MINUTES', 60) * MINUTE,
  accountMaxFailed: envInt('LOGIN_MAX_FAILED_PER_ACCOUNT', 10),
  accountBlockMs: envInt('LOGIN_ACCOUNT_BLOCK_MINUTES', 15) * MINUTE,
  trustedIpMs: envInt('LOGIN_TRUSTED_IP_DAYS', 30) * DAY,
};

const TOO_MANY = 'Too many failed sign-in attempts. Please wait before trying again.';
const UNAVAILABLE = 'Sign-in is temporarily unavailable. Please try again in a moment.';

/** The form of an email / mobile number used for both the account lookup and
 *  the limits, so "User@Example.com " and "user@example.com" are one account. */
const normalizeIdentifier = (value) => String(value).trim().toLowerCase();

/** The address to count against. IPv4-mapped IPv6 is unwrapped, and an IPv6
 *  address is reduced to its /64 — one subscriber controls a whole /64 and
 *  could otherwise walk through it for a fresh allowance each time. */
function clientAddress(ip) {
  let addr = String(ip || 'unknown').trim().toLowerCase();
  if (addr.startsWith('::ffff:') && addr.includes('.')) addr = addr.slice(7);
  if (!addr.includes(':')) return addr;
  const [head, tail = ''] = addr.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((h) => h.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

/** Rows are keyed by a keyed hash, so the store never holds a raw address or email. */
const keyFor = (...parts) => crypto.createHmac('sha256', getJwtSecret()).update(parts.join('|')).digest('hex');

const secondsUntil = (date) => Math.max(1, Math.ceil((new Date(date).getTime() - Date.now()) / 1000));

function tooMany(until) {
  const err = new HttpError(429, TOO_MANY);
  err.retryAfter = secondsUntil(until);
  return err;
}

/**
 * Counts one attempt against `key` and returns the row as it now stands.
 * One atomic update: inside a live window the count goes up by one; with no
 * row, or an expired one, a new window starts at 1. Because the attempt is
 * counted BEFORE the password is checked, simultaneous requests cannot each
 * see "still under the limit" and all get through.
 */
async function countAttempt(key, windowMs) {
  const now = new Date();
  const live = { $gt: ['$expiresAt', now] };
  const update = [{
    $set: {
      count: { $cond: [live, { $add: ['$count', 1] }, 1] },
      expiresAt: { $cond: [live, '$expiresAt', new Date(now.getTime() + windowMs)] },
      blocked: { $cond: [live, { $ifNull: ['$blocked', false] }, false] },
    },
  }];
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await LoginThrottle.collection.findOneAndUpdate({ key }, update, { upsert: true, returnDocument: 'after' });
    } catch (e) {
      // two first-ever attempts raced to create the row; the loser just counts on it
      if (e.code !== 11000 || attempt >= 3) throw e;
    }
  }
}

/**
 * Call before checking the password. Throws 429 (with `retryAfter` seconds)
 * when this address, or this account from an address it has never signed in
 * from, is over its limit. Otherwise returns the context to pass to
 * `failed()` or `succeeded()`.
 */
async function begin(ip, identifier) {
  const address = clientAddress(ip);
  const account = normalizeIdentifier(identifier);
  const ctx = { ipKey: keyFor('ip', address), accountKey: keyFor('acct', account), trustKey: keyFor('trust', account, address) };
  try {
    const ipRow = await countAttempt(ctx.ipKey, LIMITS.windowMs);
    if (ipRow.count > LIMITS.ipMaxFailed) throw tooMany(ipRow.expiresAt);

    const accountRow = await countAttempt(ctx.accountKey, LIMITS.windowMs);
    if (accountRow.count > LIMITS.accountMaxFailed) {
      const trusted = await LoginThrottle.exists({ key: ctx.trustKey, expiresAt: { $gt: new Date() } });
      if (!trusted) throw tooMany(accountRow.expiresAt);
    }
    return ctx;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    // never let sign-in through unthrottled because the store is unreachable
    console.error('[login-throttle] store unavailable:', e.message);
    throw new HttpError(503, UNAVAILABLE);
  }
}

/** The attempt was wrong. When that takes a counter to its limit, the block
 *  starts now and runs for exactly its configured length — set once, so later
 *  attempts during the block cannot stretch it. When it ends the row expires
 *  and counting starts again from zero. */
async function failed(ctx) {
  const now = Date.now();
  const extend = (key, max, blockMs) => LoginThrottle.collection.updateOne(
    { key, count: { $gte: max }, blocked: { $ne: true } },
    { $set: { blocked: true, expiresAt: new Date(now + blockMs) } }
  );
  await Promise.all([
    extend(ctx.ipKey, LIMITS.ipMaxFailed, LIMITS.ipBlockMs),
    extend(ctx.accountKey, LIMITS.accountMaxFailed, LIMITS.accountBlockMs),
  ]).catch((e) => console.error('[login-throttle] could not record a failed attempt:', e.message));
}

/** The credentials were right: this attempt was not a failure, the counters for
 *  this address and this account start again, and the address is remembered
 *  as one the account's owner signs in from. */
async function succeeded(ctx) {
  await Promise.all([
    LoginThrottle.deleteMany({ key: { $in: [ctx.ipKey, ctx.accountKey] } }),
    LoginThrottle.collection.updateOne(
      { key: ctx.trustKey },
      { $set: { expiresAt: new Date(Date.now() + LIMITS.trustedIpMs) }, $setOnInsert: { count: 0 } },
      { upsert: true }
    ).catch((e) => { if (e.code !== 11000) throw e; }),
  ]).catch((e) => console.error('[login-throttle] could not reset after a successful sign-in:', e.message));
}

module.exports = { begin, failed, succeeded, normalizeIdentifier, clientAddress, LIMITS, TOO_MANY };
