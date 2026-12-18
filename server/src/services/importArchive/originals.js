// The uploaded Excel/CSV and ZIP themselves, kept so an import can be checked
// again, run and retried. They hold private documents, so they are encrypted
// (AES-256-GCM, as verification documents are) and have no public address.
const crypto = require('crypto');
const fs = require('fs');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const store = require('../../utils/fileStore');
const { HttpError } = require('../../utils/helpers');

const RETENTION_DAYS = () => Number(process.env.IMPORT_ARCHIVE_RETENTION_DAYS) || 90;

function key() {
  const hex = process.env.DOCUMENT_ENCRYPTION_KEY;
  if (!/^[0-9a-fA-F]{64}$/.test(hex || '')) throw new Error('DOCUMENT_ENCRYPTION_KEY is missing or not 32 bytes (64 hex chars).');
  return Buffer.from(hex, 'hex');
}

/** Stores the file at `source`. → the record a batch keeps. */
async function save(source, name) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const hash = crypto.createHash('sha256');
  let size = 0;
  const measure = new Transform({
    transform(chunk, _enc, done) { size += chunk.length; hash.update(chunk); done(null, chunk); },
  });
  const fileKey = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}.enc`;
  await pipeline(fs.createReadStream(source), measure, cipher, store.openUpload(store.IMPORT_ARCHIVES, fileKey));
  return { name, size, sha256: hash.digest('hex'), fileKey, iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
}

/** Writes the decrypted original to `target`. */
async function restore(record, target) {
  const file = record?.fileKey && await store.find(store.IMPORT_ARCHIVES, record.fileKey);
  if (!file) throw new HttpError(410, 'The uploaded file is no longer kept. Upload it again.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(record.iv, 'hex'));
  decipher.setAuthTag(Buffer.from(record.authTag, 'hex'));
  await pipeline(store.openDownload(store.IMPORT_ARCHIVES, file), decipher, fs.createWriteStream(target));
}

async function remove(...records) {
  for (const r of records) {
    if (r?.fileKey) await store.remove(store.IMPORT_ARCHIVES, r.fileKey).catch((e) => console.error('[import] original not removed:', e.message));
  }
}

/** Removes the originals of this account's finished imports past retention. The history entry stays. */
async function purge(Model, userId) {
  const old = await Model.find({
    user: userId, status: { $in: ['completed', 'cancelled'] }, 'originals.zip.fileKey': { $exists: true },
    createdAt: { $lt: new Date(Date.now() - RETENTION_DAYS() * 86400000) },
  }).select('originals').lean();
  for (const b of old) {
    await remove(b.originals.file, b.originals.zip);
    await Model.updateOne({ _id: b._id }, { $unset: { 'originals.file.fileKey': 1, 'originals.zip.fileKey': 1 } });
  }
}

module.exports = { save, restore, remove, purge };
