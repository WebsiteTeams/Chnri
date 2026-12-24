// Encrypted investment documents (opportunity papers and KYC): storing,
// shaping, and the one rule for who may open which file.
const multer = require('multer');
const { InvestmentDocument } = require('../../models/Investment');
const { saveDocument, sendDocument } = require('../../utils/fileCrypto');
const { assertSignature } = require('../../utils/fileSignature');
const store = require('../../utils/fileStore');
const { HttpError } = require('../../utils/helpers');
const core = require('./core');

const MAX_DOCS_PER_OPPORTUNITY = 40;
const MAX_KYC_DOCS = 12;
const uploadOne = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }).single('file');
const uploadImage = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('image');

/** Seals and stores an uploaded file, then records it. The stored type comes from the file's bytes, not the browser's claim. */
async function create(file, fields) {
  if (!file) throw new HttpError(400, 'Choose a file to upload');
  const mimeType = assertSignature(file.buffer, file.mimetype);
  const sealed = await saveDocument(file.buffer);
  try {
    return await InvestmentDocument.create({ ...fields, ...sealed, originalName: file.originalname.slice(0, 200), mimeType, sizeBytes: file.size });
  } catch (e) {
    await store.remove(store.PRIVATE_DOCUMENTS, sealed.fileKey).catch(() => {});
    throw e;
  }
}

async function remove(doc) {
  await InvestmentDocument.deleteOne({ _id: doc._id });
  await store.remove(store.PRIVATE_DOCUMENTS, doc.fileKey).catch((e) => console.error('[investment documents] file not removed:', e.message));
}

const shape = (d, { reviewer = false } = {}) => ({
  id: String(d._id), kind: d.kind, label: d.label || null, visibility: d.visibility, status: d.status, originalName: d.originalName,
  mimeType: d.mimeType, size: d.sizeBytes, uploadedAt: d.createdAt,
  ...(reviewer || d.status === 'rejected' ? { reviewNote: d.reviewNote || null } : {}),
});

/** Records the view first — a file is never handed out unrecorded — then sends it. */
async function open(req, res, doc, subject) {
  await core.audit(req.user, { action: `${doc.scope}_document_view`, entityType: 'InvestmentDocument', entityId: doc._id, subject, reason: doc.kind });
  await sendDocument(res, doc);
}

module.exports = { uploadOne, uploadImage, create, remove, shape, open, MAX_DOCS_PER_OPPORTUNITY, MAX_KYC_DOCS };
