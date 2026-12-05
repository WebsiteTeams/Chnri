// GET /uploads/<name> for images kept in the database. Images uploaded before
// then are files under server/uploads/ and are served by express.static,
// mounted ahead of this (app.js), so their addresses keep working.
const { pipeline } = require('stream/promises');
const router = require('express').Router();
const store = require('../utils/fileStore');
const { asyncHandler } = require('../utils/helpers');

router.get('/:name', asyncHandler(async (req, res, next) => {
  if (!/^[\w.-]{1,200}$/.test(req.params.name)) return next();
  const file = await store.find(store.PUBLIC_IMAGES, req.params.name);
  if (!file) return next();

  const etag = `"${file._id}"`;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // names are random and never reused, so a stored image never changes
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('ETag', etag);
  if (req.headers['if-none-match'] === etag) return res.status(304).end();
  res.setHeader('Content-Type', file.metadata?.contentType || 'application/octet-stream');
  res.setHeader('Content-Length', file.length);
  if (req.method === 'HEAD') return res.end();
  try {
    await pipeline(store.openDownload(store.PUBLIC_IMAGES, file), res);
  } catch (e) {
    // a visitor who leaves mid-download is not an error worth a response
    if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(`[uploads] ${req.params.name}: ${e.message}`);
    res.destroy();
  }
  return undefined;
}));

module.exports = router;
