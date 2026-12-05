const { HttpError } = require('./helpers');

/**
 * What a file really is, from its first bytes — the type a browser sends with
 * an upload is only a claim. Returns a MIME type, or null for anything that is
 * not one of the formats this site accepts.
 */
function detectType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  const head = buf.subarray(0, 12).toString('latin1');
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (head.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(head.slice(8, 12))) return 'image/avif';
  if (head.startsWith('%PDF-')) return 'application/pdf';
  return null;
}

/** The document types verification uploads accept. */
const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/**
 * Returns the file's real type, from its bytes, or throws a 400 when the bytes
 * are not one of the `allowed` formats. The type the browser declared is not
 * trusted either way: browsers derive it from the file name, so a genuine
 * JPEG saved as "photo.png" arrives labelled image/png. Callers store and
 * serve the returned type, never the declared one.
 */
function assertSignature(buf, _claimedMime, allowed = DOCUMENT_TYPES) {
  const real = detectType(buf);
  if (!real || !allowed.includes(real)) {
    throw new HttpError(400, 'That file is not a valid image or PDF');
  }
  return real;
}

module.exports = { detectType, assertSignature, DOCUMENT_TYPES };
