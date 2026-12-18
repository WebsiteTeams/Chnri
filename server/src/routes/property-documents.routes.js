// A listing's legal documents. There is no public way to any of this: every
// route needs the lister, an admin, or the employee in charge of the lister,
// and every time a file is opened it is recorded.
const router = require('express').Router();
const { z } = require('zod');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const Property = require('../models/Property');
const PropertyDocument = require('../models/PropertyDocument');
const { requireAuth } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');
const { saveDocument, sendDocument } = require('../utils/fileCrypto');
const { assertSignature } = require('../utils/fileSignature');
const store = require('../utils/fileStore');
const { managesUserId, isStaff } = require('../services/staffScope');
const { writeAudit } = require('../services/audit');
const { historyPush } = require('../services/propertyLifecycle');
const review = require('../services/propertyVerification');

const MAX_DOCUMENTS = 40;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } });
const limiter = rateLimit({
  windowMs: 10 * 60 * 1000, max: 200, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Too many document requests. Please try again in a few minutes.' },
});

const shapeDocument = (d, staff) => ({
  id: String(d._id), type: d.type, label: review.DOC_LABEL[d.type], original_name: d.originalName, mime_type: d.mimeType,
  description: d.description || null, size: d.sizeBytes, uploaded_at: d.createdAt, status: review.documentState(d), note: d.ownerNote || null,
  expires_on: d.expiresOn || null, verified_at: d.verifiedAt || null,
  ...(staff ? { remarks: d.remarks || null, uploaded_by: d.uploadedBy?.name, verified_by: d.verifiedBy?.name || null } : {}),
});

/** The listing, if the caller may handle its documents. Anyone else is told it
 *  does not exist. */
const loadManaged = asyncHandler(async (req, _res, next) => {
  const property = await Property.findById(req.params.id).select('user title status verification purpose').lean();
  const allowed = property && (String(property.user) === String(req.user._id) || await managesUserId(req.user, property.user));
  if (!allowed) throw new HttpError(404, 'Property not found');
  req.property = property;
  req.asStaff = isStaff(req.user) && String(property.user) !== String(req.user._id);
  next();
});

const guard = [requireAuth, limiter, loadManaged];

async function documentOf(req) {
  const doc = await PropertyDocument.findOne({ _id: req.params.docId, property: req.property._id }).lean();
  if (!doc) throw new HttpError(404, 'Document not found');
  return doc;
}

router.get('/:id/documents', guard, asyncHandler(async (req, res) => {
  const rows = await PropertyDocument.find({ property: req.property._id })
    .populate('uploadedBy', 'name').populate('verifiedBy', 'name').sort({ createdAt: -1 }).lean();
  res.set('Cache-Control', 'no-store');
  res.json({
    data: rows.map((d) => shapeDocument(d, req.asStaff)),
    required: review.requiredDocsFor(req.property).map((type) => ({ type, label: review.DOC_LABEL[type] })),
    types: PropertyDocument.DOC_TYPES.map((type) => ({ type, label: review.DOC_LABEL[type] })),
  });
}));

router.post('/:id/documents', guard, upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'Choose a file to upload');
  const d = z.object({
    type: z.enum(PropertyDocument.DOC_TYPES, { message: 'Choose the type of document' }),
    expires_on: z.coerce.date().optional().or(z.literal('')),
  }).parse(req.body);
  const mimeType = assertSignature(req.file.buffer, req.file.mimetype);
  if ((await PropertyDocument.countDocuments({ property: req.property._id })) >= MAX_DOCUMENTS) {
    throw new HttpError(409, 'This listing already holds the maximum number of documents');
  }

  const sealed = await saveDocument(req.file.buffer);
  let doc;
  try {
    doc = await PropertyDocument.create({
      property: req.property._id, type: d.type, ...sealed, originalName: req.file.originalname.slice(0, 200), mimeType,
      sizeBytes: req.file.size, uploadedBy: req.user._id, expiresOn: d.expires_on || undefined,
    });
  } catch (e) {
    await store.remove(store.PRIVATE_DOCUMENTS, sealed.fileKey).catch(() => {});
    throw e;
  }

  const answered = !req.asStaff && !!req.property.verification?.infoRequest?.message;
  await Property.updateOne({ _id: req.property._id }, {
    $push: historyPush(req.user, 'document_uploaded', { note: review.DOC_LABEL[d.type] }),
    ...(answered ? { $unset: { 'verification.infoRequest': 1 } } : {}),
  });
  if (answered) {
    await review.tellReviewers(req.user, req.property, `Information added: ${req.property.title}`, req.user.name)
      .catch((e) => console.error('[property] reviewers not notified:', e.message));
  }
  res.status(201).json({ data: shapeDocument(doc.toObject(), req.asStaff) });
}));

router.get('/:id/documents/:docId/file', guard, asyncHandler(async (req, res) => {
  const doc = await documentOf(req);
  // recorded first: a file is never handed out unrecorded
  await writeAudit(req, {
    targetUser: req.property.user, action: 'property_document_view',
    reason: `"${req.property.title}" — ${review.DOC_LABEL[doc.type]}`,
  });
  await sendDocument(res, doc);
}));

router.delete('/:id/documents/:docId', guard, asyncHandler(async (req, res) => {
  const doc = await documentOf(req);
  if (doc.status === 'verified' && req.user.role !== 'admin') {
    throw new HttpError(409, 'A verified document cannot be removed. Upload a newer copy instead.');
  }
  await PropertyDocument.deleteOne({ _id: doc._id });
  await store.remove(store.PRIVATE_DOCUMENTS, doc.fileKey).catch((e) => console.error('[documents] file not removed:', e.message));
  await Property.updateOne({ _id: req.property._id }, { $push: historyPush(req.user, 'document_removed', { note: review.DOC_LABEL[doc.type] }) });
  res.json({ message: 'Document removed' });
}));

module.exports = router;
module.exports.shapeDocument = shapeDocument;
