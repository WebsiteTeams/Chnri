// Addresses typed by users end up in href and src attributes. A `javascript:`
// or `data:` address there runs code in the visitor's session, so only web,
// phone and mail schemes — or no scheme at all (#anchor, /path) — are allowed.
// The client applies the same rule when rendering (client/src/utils/safeUrl.js).
const SAFE_SCHEMES = ['http', 'https', 'tel', 'mailto'];

function isSafeUrl(value) {
  const url = String(value ?? '').trim();
  if (!url) return true;
  // browsers ignore tabs and newlines inside a scheme, so refuse control characters outright
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(url)) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  return !scheme || SAFE_SCHEMES.includes(scheme[1].toLowerCase());
}

const UNSAFE_URL_MESSAGE = 'Enter a web address starting with https://';

module.exports = { isSafeUrl, UNSAFE_URL_MESSAGE };
