const crypto = require('crypto');

// Values that have appeared in this repository (source code, .env.example) and
// are therefore public. A server signing sessions with one of these can have
// an admin token forged by anyone who has read the code.
const PUBLISHED_VALUES = ['dev-secret-change-me', 'change-this-to-a-long-random-string'];
const MIN_LENGTH = 32;

const isProduction = () => process.env.NODE_ENV === 'production' || !!process.env.RENDER;

/** Why `secret` is not acceptable for signing sessions, or null when it is. */
function jwtSecretProblem(secret) {
  if (!secret) return 'JWT_SECRET is not set';
  if (PUBLISHED_VALUES.includes(secret)) return 'JWT_SECRET is a placeholder value published in this repository';
  if (secret.length < MIN_LENGTH) return `JWT_SECRET is too short (needs at least ${MIN_LENGTH} characters)`;
  if (new Set(secret).size < 10) return 'JWT_SECRET is too repetitive to be a random value';
  return null;
}

const HOW_TO_FIX = 'Generate one with:  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"';

let cached;

/**
 * The secret sessions are signed with. There is no built-in default:
 *   production  — a missing or weak JWT_SECRET stops the server from starting.
 *   elsewhere   — a random secret is made up for this process only, so a fresh
 *                 checkout still runs; sessions just end when it restarts.
 * The value itself is never logged.
 */
function getJwtSecret() {
  if (cached) return cached;
  const problem = jwtSecretProblem(process.env.JWT_SECRET);
  if (!problem) {
    cached = process.env.JWT_SECRET;
    return cached;
  }
  if (isProduction()) {
    throw new Error(`${problem}. Refusing to start. ${HOW_TO_FIX}`);
  }
  console.warn(`⚠ ${problem} — using a temporary random secret for this run (sessions end on restart). ${HOW_TO_FIX}`);
  cached = crypto.randomBytes(48).toString('hex');
  return cached;
}

module.exports = { getJwtSecret, jwtSecretProblem, isProduction };
