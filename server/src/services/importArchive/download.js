// Hands an import's uploaded file back. The caller has already checked who is
// asking; every download is recorded before the file is given out.
const crypto = require('crypto');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const originals = require('./originals');
const { writeAudit } = require('../audit');
const { HttpError } = require('../../utils/helpers');

/** `req.params.kind` is 'excel' or 'zip'. */
async function sendOriginal(req, res, batch, action) {
  const kept = batch.toObject ? batch.toObject().originals : batch.originals;
  const record = req.params.kind === 'excel' ? kept?.file : req.params.kind === 'zip' ? kept?.zip : null;
  if (!record) throw new HttpError(404, 'File not found');
  const temp = path.join(os.tmpdir(), `rni-get-${crypto.randomBytes(12).toString('hex')}`);
  const clear = () => fs.rm(temp, { force: true });
  try {
    await originals.restore(record, temp);
    await writeAudit(req, { targetUser: batch.user?._id || batch.user, action, reason: `${batch.reference}: ${req.params.kind}` });
  } catch (e) {
    await clear();
    throw e;
  }
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.download(temp, record.name, () => { clear(); });
}

module.exports = { sendOriginal };
