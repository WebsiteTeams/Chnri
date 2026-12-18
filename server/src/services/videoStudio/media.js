// Which pictures a video may use: the ones uploaded to this site. A listing's
// photo is stored as a full address (https://host/uploads/<name>) or a path;
// either way only the file name matters, and it is read from our own storage.
// A picture that lives on another website is never fetched.
const uploadedName = (url) => {
  try { const m = /^\/uploads\/([A-Za-z0-9._-]+)$/.exec(new URL(String(url), 'http://local.invalid').pathname); return m ? m[1] : null; } catch { return null; }
};
const store = require('../../utils/fileStore');
const { HttpError } = require('../../utils/helpers');

/** Streams a private stored file, with Range so the browser can seek. The caller has checked who may have it. */
async function sendMedia(req, res, bucket, name, type, filename) {
  const file = await store.find(bucket, name);
  if (!file) throw new HttpError(404, 'Not found');
  const size = file.length; const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0; let end = size - 1; let status = 200;
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(Number(range[2]), size - 1); } else { start = Math.max(0, size - Number(range[2])); }
    if (start > end || start >= size) return res.status(416).set('Content-Range', `bytes */${size}`).end();
    status = 206;
  }
  res.status(status).set({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}), ...(filename ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}) });
  store.openDownload(bucket, file, { start, end: end + 1 }).on('error', () => res.destroy()).pipe(res);
}

module.exports = { uploadedName, sendMedia };
