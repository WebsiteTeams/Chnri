const router = require('express').Router();
const { z } = require('zod');
const multer = require('multer');
const ServiceProviderProfile = require('../models/ServiceProviderProfile');
const ServiceProviderDocument = require('../models/ServiceProviderDocument');
const Notification = require('../models/Notification');
const ServiceOffering = require('../models/ServiceOffering');
const Lead = require('../models/Lead');
const provider = require('../services/serviceProvider');
const divisions = require('../services/servicesPlatform/divisions');
const { reviewersFor } = require('../services/staffScope');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, nn, HttpError } = require('../utils/helpers');
const { assertSignature } = require('../utils/fileSignature');
const { saveDocument, sendDocument, maskValue } = require('../utils/fileCrypto');
const { RULES, CATEGORY_KEYS, getRule, qualificationRequired } = require('../config/serviceCategoryRules');

router.use(requireAuth, requireRole('service'));

router.get('/category-rules', asyncHandler(async (_req, res) => {
  // Public-safe subset only — nothing internal to the rule engine leaks.
  const data = Object.fromEntries(CATEGORY_KEYS.map((key) => {
    const r = RULES[key];
    return [key, {
      label: r.label,
      qualificationRequirement: r.qualificationRequirement,
      authority: r.authority,
      registrationLabel: r.registrationLabel,
      docTypes: r.docTypes,
      requiredDocTypes: r.requiredDocTypes,
      note: r.note || null,
    }];
  }));
  res.json({ data, identity_documents: provider.IDENTITY_DOCS_BY_ENTITY });
}));

const getOrCreateProfile = provider.getOrCreateProfile;

function shapeProfile(profile) {
  const obj = profile.toObject();
  obj.id = String(obj._id);
  // who is reviewing is staff business
  delete obj.assignedReviewer; delete obj.assignedAt; delete obj.priority;
  obj.completionPct = profile.completionPct();
  obj.divisions = divisions.divisionsOf(profile);
  obj.divisionStatus = divisions.statusOf(profile);
  obj.qualificationRequirement = provider.requirementOf(profile.category);
  obj.qualificationApplicable = provider.qualificationApplies(profile.category);
  obj.qualificationRequired = profile.needsQualification();
  return obj;
}

const EDITABLE = ['draft', 'resubmission_required'];
const { normalisePanNumber } = require('../utils/pan');
const IDENTITY_FIELDS = ['entityType', 'legalEntityName', 'tradeName', 'cin', 'llpin', 'pan', 'gstin', 'registeredAddress'];
const QUALIFICATION_FIELDS = ['degree', 'professionalRegistrationNumber', 'licenseNumber', 'membershipNumber', 'issuingAuthority', 'registrationDate', 'expiryDate'];
const stamp = (v) => (v instanceof Date ? v.toISOString() : String(v ?? ''));

router.get('/profile', asyncHandler(async (req, res) => {
  const profile = await getOrCreateProfile(req.user._id);
  res.json({ data: shapeProfile(profile) });
}));

router.put('/profile', asyncHandler(async (req, res) => {
  const d = z.object({
    category: z.enum(CATEGORY_KEYS).optional(),
    entity_type: z.enum(['individual', 'proprietorship', 'partnership', 'llp', 'private_limited', 'public_limited']).optional(),
    legal_entity_name: z.string().max(200).optional(),
    trade_name: z.string().max(160).optional(),
    cin: z.string().max(40).optional(),
    llpin: z.string().max(40).optional(),
    pan: z.string().max(20).regex(/^([A-Za-z]{5}[0-9]{4}[A-Za-z])?$/, 'A PAN looks like ABCDE1234F').optional(),
    gstin: z.string().max(20).regex(/^([0-9]{2}[A-Za-z0-9]{13})?$/, 'A GSTIN has 15 characters, starting with the state code').optional(),
    registered_address: z.string().max(400).optional(),
    degree: z.string().max(160).optional(),
    professional_registration_number: z.string().max(80).optional(),
    license_number: z.string().max(80).optional(),
    membership_number: z.string().max(80).optional(),
    has_certificate_of_practice: z.boolean().optional(),
    issuing_authority: z.string().max(160).optional(),
    registration_date: z.string().optional(),
    expiry_date: z.string().optional(),
  }).parse(req.body);

  const profile = await getOrCreateProfile(req.user._id);
  if (!EDITABLE.includes(profile.lifecycleStatus)) {
    throw new HttpError(409, 'Your application is already submitted — contact support to make changes');
  }
  if (d.category !== undefined && profile.category && d.category !== profile.category) {
    throw new HttpError(409, 'Category can\'t be changed after it\'s set — contact support if this was chosen in error');
  }

  const before = profile.toObject();
  if (d.category !== undefined) profile.category = d.category;
  if (d.entity_type !== undefined) profile.entityType = d.entity_type;
  if (d.legal_entity_name !== undefined) profile.legalEntityName = nn(d.legal_entity_name);
  if (d.trade_name !== undefined) profile.tradeName = nn(d.trade_name);
  if (d.cin !== undefined) profile.cin = nn(d.cin);
  if (d.llpin !== undefined) profile.llpin = nn(d.llpin);
  if (d.pan !== undefined) profile.pan = nn(d.pan);
  if (d.gstin !== undefined) profile.gstin = nn(d.gstin);
  if (d.registered_address !== undefined) profile.registeredAddress = nn(d.registered_address);
  if (d.degree !== undefined) profile.degree = nn(d.degree);
  if (d.professional_registration_number !== undefined) profile.professionalRegistrationNumber = nn(d.professional_registration_number);
  if (d.license_number !== undefined) profile.licenseNumber = nn(d.license_number);
  if (d.membership_number !== undefined) profile.membershipNumber = nn(d.membership_number);
  if (d.has_certificate_of_practice !== undefined) profile.hasCertificateOfPractice = d.has_certificate_of_practice;
  if (d.issuing_authority !== undefined) profile.issuingAuthority = nn(d.issuing_authority);
  if (d.registration_date !== undefined) profile.registrationDate = d.registration_date ? new Date(d.registration_date) : null;
  if (d.expiry_date !== undefined) profile.expiryDate = d.expiry_date ? new Date(d.expiry_date) : null;

  // a checked detail that changes has to be checked again
  for (const [field, keys] of [['identityStatus', IDENTITY_FIELDS], ['qualificationStatus', QUALIFICATION_FIELDS]]) {
    if (profile[field] === 'verified' && keys.some((k) => stamp(before[k]) !== stamp(profile[k]))) profile[field] = 'submitted';
  }
  await profile.save();
  res.json({ data: shapeProfile(profile) });
}));

/* -------------------------------------------------------------- documents */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.mimetype)) return cb(null, true);
    cb(new HttpError(400, 'Only JPG, PNG, WEBP images or PDF documents are allowed'));
  },
});

function shapeDocument(doc, { reveal = false } = {}) {
  const obj = { ...doc };
  obj.id = String(obj._id);
  delete obj._id;
  delete obj.__v;
  delete obj.fileKey;
  delete obj.iv;
  delete obj.authTag;
  delete obj.reviewedBy;
  obj.idNumber = reveal ? obj.idNumber || null : maskValue(obj.idNumber);
  return obj;
}

router.post('/documents', upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  // stored and served as what the bytes really are, whatever the browser called it
  req.file.mimetype = assertSignature(req.file.buffer, req.file.mimetype);
  const profile = await getOrCreateProfile(req.user._id);
  if (profile.lifecycleStatus === 'rejected') throw new HttpError(409, 'This application was rejected. Contact support to reopen it.');
  const rule = getRule(profile.category);
  const allowedTypes = [...provider.IDENTITY_DOC_TYPES, ...(rule?.docTypes || []), 'other'];

  const d = z.object({
    type: z.enum([...new Set([...provider.IDENTITY_DOC_TYPES,
      'degree_certificate', 'registration_certificate', 'license_certificate', 'membership_certificate', 'cop_certificate', 'other'])]),
    id_number: z.string().max(40).optional(),
  }).parse(req.body);
  if (!allowedTypes.includes(d.type)) throw new HttpError(422, 'This document type does not apply to your category');

  // the number typed beside a PAN card must be a real PAN: AAAAA9999A, 4th letter = holder category
  if (d.type === 'pan') d.id_number = normalisePanNumber(d.id_number);

  const { fileKey, iv, authTag } = await saveDocument(req.file.buffer);
  const doc = await ServiceProviderDocument.create({
    provider: req.user._id,
    type: d.type,
    fileKey, iv, authTag,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    sizeBytes: req.file.size,
    idNumber: nn(d.id_number),
    status: 'submitted',
  });

  // an upload is a new record; earlier ones of this type stay as history
  const track = provider.trackOf(d.type, profile.category);
  const field = provider.TRACK_FIELD[track];
  const live = profile.lifecycleStatus === 'active';
  // an approved provider stays approved while a renewal waits to be checked
  if (!live && !(d.type === 'other' && profile[field] === 'verified')) {
    profile[field] = EDITABLE.includes(profile.lifecycleStatus) ? 'submitted' : 'under_review';
    await profile.save();
  }
  if (live || !EDITABLE.includes(profile.lifecycleStatus)) await notifyReviewers(req.user, `New document from ${req.user.name}`, d.type.replace(/_/g, ' '));

  res.status(201).json({ data: shapeDocument({ ...doc.toObject(), current: true, track }, { reveal: true }) });
}));

router.get('/documents', asyncHandler(async (req, res) => {
  const profile = await getOrCreateProfile(req.user._id);
  const rows = await provider.documentsOf(req.user._id);
  res.json({ data: rows.map((d) => shapeDocument({ ...d, track: provider.trackOf(d.type, profile.category) }, { reveal: true })) });
}));

router.get('/documents/:id/file', asyncHandler(async (req, res) => {
  const doc = /^[0-9a-fA-F]{24}$/.test(req.params.id) ? await ServiceProviderDocument.findById(req.params.id).lean() : null;
  if (!doc) throw new HttpError(404, 'Document not found');
  if (doc.provider.toString() !== req.user._id.toString()) throw new HttpError(403, 'Not your document');

  await sendDocument(res, doc);
}));

/* ---------------------------------------------------------- submit review */

async function notifyReviewers(user, title, body) {
  const reviewers = await reviewersFor(user);
  await Notification.insertMany(reviewers.map((r) => ({
    user: r._id, kind: 'system', title: title.slice(0, 200), body, link: `/dashboard/admin/service-providers/${user._id}`,
  })));
}

router.post('/submit-for-review', asyncHandler(async (req, res) => {
  const profile = await getOrCreateProfile(req.user._id);
  if (!EDITABLE.includes(profile.lifecycleStatus)) throw new HttpError(409, 'Application already submitted');
  if (!divisions.divisionsOf(profile).includes('professional')) throw new HttpError(409, 'Your account is not registered for professional services');
  if (!profile.category) throw new HttpError(422, 'Choose your service category before submitting');
  if (!profile.legalEntityName) throw new HttpError(422, 'Add your legal name before submitting');

  const docs = await provider.documentsOf(req.user._id);
  const identity = provider.currentIn(docs, 'identity', profile.category).filter((x) => x.type !== 'other');
  if (!identity.length) throw new HttpError(422, 'Upload your identity documents before submitting');
  if (profile.identityStatus === 'rejected' || identity.some((x) => x.status === 'rejected')) {
    throw new HttpError(422, 'Upload a replacement for the rejected identity document before submitting');
  }
  const required = qualificationRequired(profile.category);
  if (required && (provider.missingRequired(docs, profile.category).length || profile.qualificationStatus === 'rejected')) {
    throw new HttpError(422, `Upload your ${getRule(profile.category).registrationLabel || 'qualification'} documents before submitting`);
  }

  const set = { lifecycleStatus: 'submitted', submittedAt: new Date() };
  if (profile.identityStatus !== 'verified') set.identityStatus = 'under_review';
  if (provider.currentIn(docs, 'qualification', profile.category).length && ['submitted', 'not_submitted'].includes(profile.qualificationStatus)) set.qualificationStatus = 'under_review';
  // conditional, so a double submit cannot notify twice
  const saved = await ServiceProviderProfile.findOneAndUpdate({ _id: profile._id, lifecycleStatus: { $in: EDITABLE } }, { $set: set, $unset: { rejectionReason: 1 } }, { new: true });
  if (!saved) throw new HttpError(409, 'Application already submitted');

  await notifyReviewers(req.user, `Service provider application: ${req.user.name}`, `Category: ${getRule(saved.category)?.label || saved.category}`);
  res.json({ message: 'Submitted for review', data: { lifecycleStatus: saved.lifecycleStatus } });
}));

/* -------------------------------------------------------------- dashboard */

const IN_PROGRESS = ['contacted', 'visit-scheduled', 'nurturing', 'negotiation'];

router.get('/dashboard', asyncHandler(async (req, res) => {
  const [profile, offerings, leads, recent] = await Promise.all([
    getOrCreateProfile(req.user._id),
    ServiceOffering.find({ user: req.user._id }).select('status').lean(),
    Lead.aggregate([{ $match: { receiver: req.user._id, source: 'service', 'rejections.by': { $ne: req.user._id } } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Lead.find({ receiver: req.user._id, source: 'service', 'rejections.by': { $ne: req.user._id } }).sort({ createdAt: -1 }).limit(5).populate('service', 'title').select('name status createdAt service').lean(),
  ]);
  const count = (statuses) => leads.filter((l) => statuses.includes(l._id)).reduce((n, l) => n + l.count, 0);
  const active = offerings.filter((o) => o.status === 'active').length;
  res.json({
    data: {
      services: { total: offerings.length, active, inactive: offerings.length - active },
      enquiries: { total: leads.reduce((n, l) => n + l.count, 0), new: count(['new']), contacted: count(IN_PROGRESS), converted: count(['booked', 'closed']) },
      verification: {
        status: profile.lifecycleStatus, category: getRule(profile.category)?.label || null, completion: profile.completionPct(),
        verified: provider.isVerified(req.user, profile), can_publish: provider.canPublish(req.user),
      },
      recent: recent.map((l) => ({ id: String(l._id), name: l.name, status: l.status, service: l.service?.title || null, created_at: l.createdAt })),
    },
  });
}));

module.exports = router;
