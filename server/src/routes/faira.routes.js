// A member's own FAIRA membership: declare, upload, correct, resubmit.
// The account is always the signed-in one (never an id from the request).
const router = require('express').Router();
const multer = require('multer');
const User = require('../models/User');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');
const { assertSignature } = require('../utils/fileSignature');
const { saveDocument, sendDocument } = require('../utils/fileCrypto');
const store = require('../utils/fileStore');
const { writeAudit } = require('../services/audit');
const faira = require('../services/faira');

router.use(requireAuth, requireRole(...faira.ROLES));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 3 },
}).fields([{ name: 'certificate', maxCount: 1 }, { name: 'id_card', maxCount: 1 }, { name: 'photo', maxCount: 1 }]);

const mine = (req) => User.findById(req.user._id).select('+fairaMembership');
const payload = (user) => ({ data: faira.shapePrivate(user.fairaMembership) });

router.get('/me', asyncHandler(async (req, res) => {
  res.json(payload(await mine(req)));
}));

/** "No, I am not a FAIRA member" — recorded explicitly; no FAIRA fields are needed. */
router.post('/me/not-member', asyncHandler(async (req, res) => {
  const user = await mine(req);
  const current = user.fairaMembership?.status || 'not_member';
  if (current !== 'not_member') throw new HttpError(409, 'You already have a FAIRA membership on file');
  user.fairaMembership = { isMember: false, status: 'not_member' };
  await user.save();
  res.json(payload(user));
}));

/** Submit, update (while pending / correction requested), or resubmit (after a rejection / expiry). */
router.put('/me', upload, asyncHandler(async (req, res) => {
  const d = faira.detailsSchema.parse(req.body);
  const user = await mine(req);
  const old = user.fairaMembership?.toObject ? user.fairaMembership.toObject() : (user.fairaMembership || {});
  const before = old.status || 'not_member';

  // every upload is judged by its real bytes, never by the label the browser sent
  const incoming = {};
  for (const [kind, { field, label }] of Object.entries(faira.FILE_KINDS)) {
    const file = req.files?.[kind]?.[0];
    if (file) {
      let type;
      try {
        type = assertSignature(file.buffer, file.mimetype, faira.ALLOWED_TYPES[kind]);
      } catch (e) {
        if (e.status === 400 || e.statusCode === 400) {
          throw new HttpError(400, `${label}: "${String(file.originalname).slice(0, 60)}" is not a supported file. Use ${kind === 'photo' ? 'a JPG, PNG, WebP or AVIF image' : 'a PDF, JPG or PNG'}.`);
        }
        throw e;
      }
      incoming[field] = { file, type };
    } else if (!old[field]?.fileKey) {
      throw new HttpError(422, `${label} is required`);
    }
  }

  const next = faira.normalise(d);
  const key = faira.keyOf(next.membershipId);
  const clash = await User.findOne({ 'fairaMembership.membershipKey': key, _id: { $ne: user._id } }).select('_id').lean();
  if (clash) throw new HttpError(409, 'This FAIRA membership ID is already registered with another account. If it is yours, contact RNI support.');

  const fields = ['membershipId', 'designation', 'customDesignation', 'boardAffiliation', 'customBoardAffiliation', 'state', 'district'];
  const changed = [
    ...fields.filter((k) => (old[k] || undefined) !== (next[k] || undefined)),
    ...Object.keys(incoming),
  ];
  const consent = d.show_publicly === undefined ? !!old.showPublicly : d.show_publicly;

  // a verified member re-saving the same details changes nothing (only consent may move)
  if (before === 'verified' && !changed.length) {
    user.fairaMembership.showPublicly = d.show_publicly === undefined ? user.fairaMembership.showPublicly : consent;
    await user.save();
    return res.json(payload(user));
  }

  const saved = {};
  for (const [field, { file, type }] of Object.entries(incoming)) {
    const stored = await saveDocument(file.buffer);
    saved[field] = { ...stored, originalName: String(file.originalname).slice(0, 200), mimeType: type, sizeBytes: file.size, uploadedAt: new Date() };
  }
  const replaced = Object.keys(incoming).map((f) => old[f]?.fileKey).filter(Boolean);

  const now = new Date();
  const doc = {
    ...old, ...saved, ...next,
    isMember: true,
    membershipKey: key,
    showPublicly: d.show_publicly === undefined ? !!old.showPublicly : d.show_publicly,
    status: 'pending',
    submittedAt: now,
    verifiedBy: undefined, verifiedAt: undefined, reviewedAt: undefined,
    rejectionReason: undefined, correctionInstructions: undefined,
  };
  user.fairaMembership = doc;
  try {
    await user.save();
  } catch (e) {
    await Promise.allSettled(Object.values(saved).map((s) => store.remove(store.PRIVATE_DOCUMENTS, s.fileKey)));
    if (e.code === 11000) throw new HttpError(409, 'This FAIRA membership ID is already registered with another account. If it is yours, contact RNI support.');
    throw e;
  }
  await Promise.allSettled(replaced.map((k) => store.remove(store.PRIVATE_DOCUMENTS, k)));

  const action = before === 'verified' ? 'faira_reverification' : before === 'not_member' ? 'faira_submit' : 'faira_resubmit';
  await writeAudit(req, {
    targetUser: user._id, action, previousStatus: before, newStatus: 'pending',
    reason: before === 'verified' ? 'Verified details were changed — verification suspended until an admin approves again' : undefined,
    changes: changed.map((field) => ({ field })),
  });
  await faira.notifyAdmins(user, `FAIRA membership ${before === 'not_member' ? 'submitted' : 'resubmitted'}: ${user.name}`, 'Waiting for manual verification.');

  res.json(payload(user));
}));

/** Public-display consent can be changed at any time, and never needs re-verification. */
router.patch('/me/consent', asyncHandler(async (req, res) => {
  const { show_publicly } = require('zod').z.object({ show_publicly: require('zod').z.boolean() }).parse(req.body);
  const user = await mine(req);
  if (!user.fairaMembership || user.fairaMembership.status === 'not_member') throw new HttpError(409, 'Submit your FAIRA membership first');
  user.fairaMembership.showPublicly = show_publicly;
  await user.save();
  res.json(payload(user));
}));

// the member's own documents, back to them only
router.get('/me/files/:kind', asyncHandler(async (req, res) => {
  const kind = faira.FILE_KINDS[req.params.kind];
  if (!kind) throw new HttpError(404, 'Not found');
  const user = await mine(req);
  const file = user.fairaMembership?.[kind.field];
  if (!file?.fileKey) throw new HttpError(404, 'Not found');
  await sendDocument(res, file);
}));

module.exports = router;
