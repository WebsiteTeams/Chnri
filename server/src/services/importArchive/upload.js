// The two uploads of an import: the Excel/CSV file and the ZIP. They wait on
// disk only while the request runs.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const multer = require('multer');
const { HttpError } = require('../../utils/helpers');
const { limits } = require('./zip');

const MAX_SHEET_BYTES = 5 * 1024 * 1024;
const TEMP = path.join(os.tmpdir(), 'rni-import-tmp');

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => fs.mkdir(TEMP, { recursive: true }, (e) => cb(e, TEMP)),
  filename: (_req, _file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(16).toString('hex')}`),
});

const tidy = (name) => String(name).replace(/[^\p{L}\p{N}._ ()-]/gu, '_').slice(-200);

/** Sets req.sheet and req.archive: { path, name, size } — either may be absent. */
function importUpload(req, res, next) {
  const { zipBytes } = limits();
  const receive = multer({ storage, limits: { fileSize: Math.max(zipBytes, MAX_SHEET_BYTES), files: 2, fields: 5 } })
    .fields([{ name: 'file', maxCount: 1 }, { name: 'archive', maxCount: 1 }]);
  receive(req, res, (error) => {
    const all = Object.values(req.files || {}).flat();
    res.on('close', () => { for (const f of all) fs.rm(f.path, { force: true }, () => {}); });
    if (error) {
      return next(error.code === 'LIMIT_FILE_SIZE' ? new HttpError(413, `The file is larger than ${zipBytes / 1048576} MB.`) : error);
    }
    const pick = (field) => {
      const f = req.files?.[field]?.[0];
      return f && { path: f.path, name: tidy(f.originalname), size: f.size };
    };
    req.sheet = pick('file');
    req.archive = pick('archive');
    if (req.sheet && req.sheet.size > MAX_SHEET_BYTES) return next(new HttpError(413, 'The file is larger than 5 MB.'));
    if (req.archive && !/\.zip$/i.test(req.archive.name)) return next(new HttpError(400, 'The second upload must be a .zip file'));
    return next();
  });
}

module.exports = { importUpload, MAX_SHEET_BYTES, TEMP };
