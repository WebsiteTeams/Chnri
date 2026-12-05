const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const router = require('express').Router();
const multer = require('multer');
const UploadLog = require('../models/UploadLog');
const { requireAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');
const { detectType } = require('../utils/fileSignature');
const store = require('../utils/fileStore');

// files wait here only while they are being checked; they are kept in the
// database (utils/fileStore.js), which survives a redeploy
const TEMP_DIR = path.join(os.tmpdir(), 'rni-upload-tmp');
fs.mkdirSync(TEMP_DIR, { recursive: true });

// The stored extension comes from the accepted image type, never from the
// uploaded file's own name — otherwise "page.html" sent as image/png would be
// saved as .html and served back from /uploads as a web page.
const EXT_BY_MIME = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif',
};

// Listing photos and map images are the only thing uploaded here, so only the
// accounts that can have listings may upload: approved listers and staff.
const UPLOADER_ROLES = ['owner', 'agent', 'builder', 'service', 'admin', 'employee'];

// Per-user quota. A full listing is at most 15 photos plus a map image, so
// these leave plenty of room for real use while capping a runaway script.
const MAX_FILES_PER_HOUR = Number(process.env.UPLOAD_MAX_FILES_PER_HOUR) || 100;
const MAX_FILES_PER_DAY = Number(process.env.UPLOAD_MAX_FILES_PER_DAY) || 400;
const HOUR = 60 * 60 * 1000;

async function filesUploadedSince(userId, since) {
  const [row] = await UploadLog.aggregate([
    { $match: { user: userId, createdAt: { $gte: since } } },
    { $group: { _id: null, files: { $sum: '$files' } } },
  ]);
  return row ? row.files : 0;
}

/** Remaining allowance for this user right now (the smaller of the two windows). */
async function remainingQuota(userId) {
  const [hour, day] = await Promise.all([
    filesUploadedSince(userId, new Date(Date.now() - HOUR)),
    filesUploadedSince(userId, new Date(Date.now() - 24 * HOUR)),
  ]);
  return Math.min(MAX_FILES_PER_HOUR - hour, MAX_FILES_PER_DAY - day);
}

const QUOTA_MESSAGE = 'You have reached the upload limit for now. Please try again later.';

/** Refuses before any bytes are read when the allowance is already used up. */
const checkQuota = asyncHandler(async (req, _res, next) => {
  if ((await remainingQuota(req.user._id)) <= 0) throw new HttpError(429, QUOTA_MESSAGE);
  next();
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, TEMP_DIR),
  // a random name: nothing the uploader typed ends up in a path or URL
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${EXT_BY_MIME[file.mimetype]}`),
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 15 },
  fileFilter: (_req, file, cb) => {
    if (EXT_BY_MIME[file.mimetype]) return cb(null, true);
    cb(new HttpError(400, 'Only JPG, PNG, WEBP or GIF images are allowed'));
  },
});

const discard = (files) => { for (const f of files) fs.rm(f.path, { force: true }, () => {}); };

/**
 * The declared type is only a label: browsers derive it from the file name, so
 * an image saved from the web or WhatsApp as "photo.png" is often really a
 * JPEG, WebP or AVIF. A file is kept when its bytes are one of the accepted
 * image formats — whatever it was labelled — and is renamed to that real
 * format, so it is always served as what it is. Returns false for anything
 * that is not really an accepted image (an HTML page, a script, a PDF…).
 */
function settleRealType(file) {
  const fd = fs.openSync(file.path, 'r');
  let real;
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    real = detectType(head);
  } finally {
    fs.closeSync(fd);
  }
  if (!EXT_BY_MIME[real]) return false;
  if (real !== file.mimetype) {
    const filename = file.filename.replace(/\.[a-z]+$/, EXT_BY_MIME[real]);
    const to = path.join(path.dirname(file.path), filename);
    fs.renameSync(file.path, to);
    Object.assign(file, { path: to, filename, mimetype: real });
  }
  return true;
}

router.post('/', requireAuth, requireRole(...UPLOADER_ROLES), requireApproved, checkQuota, upload.array('images', 15),
  asyncHandler(async (req, res) => {
    const files = req.files || [];
    if (!files.length) throw new HttpError(400, 'No image uploaded');

    if (!files.every(settleRealType)) {
      discard(files);
      throw new HttpError(400, 'One of those files is not a valid image');
    }
    // the allowance may have been used up by a parallel request since the check above
    if ((await remainingQuota(req.user._id)) < files.length) {
      discard(files);
      throw new HttpError(429, QUOTA_MESSAGE);
    }
    const saved = [];
    try {
      for (const f of files) {
        await store.put(store.PUBLIC_IMAGES, f.filename, f.path, f.mimetype);
        saved.push(f.filename);
      }
      await UploadLog.create({ user: req.user._id, files: files.length, bytes: files.reduce((n, f) => n + f.size, 0) });
    } catch (e) {
      // all or nothing: the caller gets no addresses, so keep no files
      await Promise.allSettled(saved.map((name) => store.remove(store.PUBLIC_IMAGES, name)));
      throw e;
    } finally {
      discard(files);
    }

    const base = `${req.protocol}://${req.get('host')}`;
    res.status(201).json({ urls: files.map((f) => `${base}/uploads/${f.filename}`) });
  }));

module.exports = router;
module.exports.remainingQuota = remainingQuota;
