// Stored addresses end up in href and iframe src attributes, where a
// `javascript:` or `data:` address would run code. The server refuses to save
// them (server/src/utils/safeUrl.js); this covers anything stored before that.
const SAFE_SCHEMES = ['http', 'https', 'tel', 'mailto'];

export function isSafeUrl(value) {
  const url = String(value ?? '').trim();
  if (!url) return true;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(url)) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  return !scheme || SAFE_SCHEMES.includes(scheme[1].toLowerCase());
}

/** The address if it is safe to link to, otherwise undefined. */
export const safeUrl = (value) => (value && isSafeUrl(value) ? value : undefined);
