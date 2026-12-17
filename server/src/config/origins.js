/**
 * The browser origins that may call this API, in one place.
 *
 *   CLIENT_URL            the site's address(es), comma separated — the first one is
 *                         the "primary" address used when the server builds a link
 *   CORS_ALLOWED_ORIGINS  any further trusted origins, comma separated (optional)
 *
 * Development and test runs also accept the usual local Vite addresses so a
 * developer needs no setup. Production accepts ONLY what the two variables
 * above name — nothing is built in, so an old host or a developer's machine
 * is never trusted by accident.
 */
const DEV_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

const clean = (value) => String(value || '').trim().replace(/\/+$/, '');

function parseList(raw) {
  return String(raw || '').split(',').map(clean).filter(Boolean).filter((origin) => {
    try { return ['http:', 'https:'].includes(new URL(origin).protocol); } catch { return false; }
  });
}

const isProduction = () => process.env.NODE_ENV === 'production';

/** Every origin allowed right now (read from the environment on each call). */
function allowedOrigins() {
  const configured = [...parseList(process.env.CLIENT_URL), ...parseList(process.env.CORS_ALLOWED_ORIGINS)];
  return [...new Set(isProduction() ? configured : [...configured, ...DEV_ORIGINS])];
}

/** A request with no Origin header (server to server, curl, the webhook) is not a browser page. */
const originAllowed = (origin) => !origin || allowedOrigins().includes(clean(origin));

/** The site's main address, without a trailing slash; '' when none is configured. */
const primaryClientOrigin = () => parseList(process.env.CLIENT_URL)[0] || '';

/** Called at start-up: a production server that trusts no origin is almost certainly misconfigured. */
function warnIfUnconfigured() {
  if (isProduction() && !allowedOrigins().length && process.env.NODE_ENV !== 'test') {
    console.warn('! CLIENT_URL is not set: no browser site is allowed to call this API.');
  }
}

module.exports = { allowedOrigins, originAllowed, primaryClientOrigin, parseList, warnIfUnconfigured, DEV_ORIGINS };
