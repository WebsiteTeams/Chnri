const router = require('express').Router();
const { z } = require('zod');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const Project = require('../models/Project');
const ProjectImage = require('../models/ProjectImage');
const ProjectDocument = require('../models/ProjectDocument');
const Lead = require('../models/Lead');
const User = require('../models/User');
const Notification = require('../models/Notification');
const { requireAuth, optionalAuth, requireRole, requireApproved } = require('../middleware/auth');
const { managesUserId } = require('../services/staffScope');
const { asyncHandler, makeSlug, nn, paginate, HttpError, toSnakeCase, escapeRegex } = require('../utils/helpers');
const { assertSignature } = require('../utils/fileSignature');
const { saveDocument, sendDocument } = require('../utils/fileCrypto');
const bot = require('../services/projectBot');
const projectReview = require('../services/projectReview');

// A project is public only once its verification has been approved. Until
// then it is visible to its builder, an admin, and the employee assigned to
// that builder — to everyone else it does not exist.
const PUBLIC = { verificationStatus: 'verified' };
async function canSeeUnverified(user, builderId) {
  if (!user) return false;
  if (String(user._id) === String(builderId)) return true;
  return managesUserId(user, builderId);
}
/** Loads a project for a public-facing route, or throws the same 404 a missing one gets. */
async function loadVisibleProject(req, query, populate) {
  const project = await Project.findOne(query).populate(populate).lean();
  if (!project) throw new HttpError(404, 'Project not found');
  const builderId = project.builder?._id || project.builder;
  if (project.verificationStatus !== 'verified' && !(await canSeeUnverified(req.user, builderId))) {
    throw new HttpError(404, 'Project not found');
  }
  return project;
}

// What a visitor may see of a project. An explicit list, like
// services/propertyView.publicProperty: a field added to the model stays
// private until it is named here. Compliance/land/reviewer internals
// (surveyNumbers, landownerName, reviewNote, materialChangedAt, …) are
// deliberately absent.
const PROJECT_PUBLIC_FIELDS = [
  'name', 'slug', 'tagline', 'description', 'projectType', 'configuration',
  'minPrice', 'maxPrice', 'minArea', 'maxArea', 'totalUnits', 'towers',
  'locality', 'city', 'address', 'reraNo', 'possessionOn', 'amenities',
  'coverImage', 'status', 'isFeatured', 'isTrending', 'views',
  'verificationStatus', 'createdAt', 'updatedAt',
];

// The builder fields the public page draws. Only what the route populated is
// present, so a list card never gains a phone or email it did not load.
const BUILDER_PUBLIC_FIELDS = {
  builder_id: (b) => (b._id || b.id ? String(b._id || b.id) : undefined),
  builder_name: (b) => b.name,
  builder_company: (b) => b.companyName,
  builder_avatar: (b) => b.avatarUrl,
  builder_verified: (b) => b.isVerified,
  builder_experience: (b) => b.experienceYears,
  builder_phone: (b) => b.phone,
  builder_email: (b) => b.email,
  builder_about: (b) => b.about,
};

function shapeProject(doc) {
  if (!doc) return null;
  const obj = doc.toObject ? doc.toObject() : doc;
  const out = { id: String(obj._id || obj.id || '') };
  for (const key of PROJECT_PUBLIC_FIELDS) {
    if (obj[key] !== undefined) out[key] = obj[key];
  }
  out.amenities = Array.isArray(out.amenities) ? out.amenities : (out.amenities ? [out.amenities] : []);
  const b = obj.builder && typeof obj.builder === 'object' ? obj.builder : null;
  if (b) {
    for (const [key, pick] of Object.entries(BUILDER_PUBLIC_FIELDS)) {
      const value = pick(b);
      if (value !== undefined && value !== null) out[key] = value;
    }
  }
  return toSnakeCase(out);
}

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { ...PUBLIC };
  if (req.query.city) filter.city = req.query.city;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.type) filter.projectType = req.query.type;
  if (req.query.builder) filter.builder = req.query.builder;
  if (req.query.featured === 'true') filter.isFeatured = true;
  if (req.query.q) {
    filter.$or = [
      { name: { $regex: escapeRegex(req.query.q), $options: 'i' } },
      { locality: { $regex: escapeRegex(req.query.q), $options: 'i' } },
      { city: { $regex: escapeRegex(req.query.q), $options: 'i' } },
    ];
  }

  const [items, total] = await Promise.all([
    Project.find(filter)
      .populate({ path: 'builder', select: 'name companyName avatarUrl isVerified' })
      .sort({ isFeatured: -1, createdAt: -1 })
      .skip(offset)
      .limit(limit)
      .lean(),
    Project.countDocuments(filter),
  ]);

  res.json({ data: items.map(shapeProject), page, limit, total, pages: Math.ceil(total / limit) });
}));

router.get('/mine/list', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  const items = await Project.find({ builder: req.user._id })
    .populate({ path: 'builder', select: 'name companyName avatarUrl isVerified' })
    .sort({ createdAt: -1 })
    .lean();

  const projectIds = items.map((p) => p._id);
  const leadCounts = await Lead.aggregate([
    { $match: { project: { $in: projectIds } } },
    { $group: { _id: '$project', count: { $sum: 1 } } },
  ]);
  const countMap = Object.fromEntries(leadCounts.map((c) => [String(c._id), c.count]));

  // the owner's own list also shows why a project is not public yet
  res.json({ data: items.map((p) => ({
    ...shapeProject(p),
    material_changed_at: p.materialChangedAt || null,
    lead_count: countMap[String(p._id)] || 0,
  })) });
}));

router.get('/:idOrSlug', optionalAuth, asyncHandler(async (req, res) => {
  const key = req.params.idOrSlug;
  const byId = /^[0-9a-fA-F]{24}$/.test(key);
  const query = byId ? { _id: key } : { slug: key };

  const project = await loadVisibleProject(req, query,
    { path: 'builder', select: 'name phone email companyName avatarUrl about experienceYears isVerified' });

  // a builder or reviewer looking at an unverified project is not a public view
  if (project.verificationStatus === 'verified') {
    await Project.findByIdAndUpdate(project._id, { $inc: { views: 1 } });
    project.views = (project.views || 0) + 1;
  }

  const images = await ProjectImage.find({ project: project._id }).sort({ sortOrder: 1, _id: 1 }).lean();
  const more = await Project.find({ ...PUBLIC, builder: project.builder._id || project.builder, _id: { $ne: project._id } })
    .populate({ path: 'builder', select: 'name companyName avatarUrl isVerified' })
    .limit(3)
    .lean();

  res.json({ data: { ...shapeProject(project), images, more_from_builder: more.map(shapeProject) } });
}));

router.post('/', requireAuth, requireRole('builder', 'admin'), requireApproved, asyncHandler(async (req, res) => {
  const d = z.object({
    name: z.string().min(3).max(200),
    tagline: z.string().max(200).optional(),
    description: z.string().max(6000).optional(),
    project_type: z.enum(['apartment', 'villa', 'plot', 'commercial', 'township']),
    configuration: z.string().max(120).optional(),
    min_price: z.coerce.number().int().min(0).optional(),
    max_price: z.coerce.number().int().min(0).optional(),
    min_area: z.coerce.number().int().min(0).optional(),
    max_area: z.coerce.number().int().min(0).optional(),
    total_units: z.coerce.number().int().min(0).optional(),
    towers: z.coerce.number().int().min(0).optional(),
    locality: z.string().min(2).max(120),
    city: z.string().min(2).max(80),
    address: z.string().max(255).optional(),
    rera_no: z.string().max(80).optional(),
    possession_on: z.string().max(20).optional(),
    amenities: z.array(z.string()).optional(),
    cover_image: z.string().max(400).optional(),
    images: z.array(z.string().max(400)).max(15).optional(),
    status: z.enum(['upcoming', 'ongoing', 'completed']).optional(),
  }).parse(req.body);

  const slug = await makeSlug('projects', d.name);
  const images = d.images && d.images.length ? d.images : (d.cover_image ? [d.cover_image] : []);
  const cover = d.cover_image || images[0] || null;

  const project = await Project.create({
    builder: req.user._id,
    name: d.name,
    slug,
    tagline: d.tagline,
    description: d.description,
    projectType: d.project_type,
    configuration: d.configuration,
    minPrice: nn(d.min_price),
    maxPrice: nn(d.max_price),
    minArea: nn(d.min_area),
    maxArea: nn(d.max_area),
    totalUnits: nn(d.total_units),
    towers: nn(d.towers),
    locality: d.locality,
    city: d.city,
    address: d.address,
    reraNo: d.rera_no,
    possessionOn: d.possession_on ? new Date(d.possession_on) : null,
    amenities: d.amenities || [],
    coverImage: cover,
    status: d.status || 'ongoing',
  });

  if (images.length) {
    await ProjectImage.insertMany(images.map((url, i) => ({ project: project._id, url, sortOrder: i })));
  }

  const row = await Project.findById(project._id)
    .populate({ path: 'builder', select: 'name companyName avatarUrl isVerified' })
    .lean();
  res.status(201).json({ data: row });
}));

router.put('/:id', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const existing = await Project.findById(id).lean();
  if (!existing) throw new HttpError(404, 'Project not found');
  if (existing.builder.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'You can only edit your own projects');
  }

  const d = z.object({
    name: z.string().min(3).max(200).optional(),
    tagline: z.string().max(200).optional().or(z.literal('')),
    description: z.string().max(6000).optional().or(z.literal('')),
    project_type: z.enum(['apartment', 'villa', 'plot', 'commercial', 'township']).optional(),
    configuration: z.string().max(120).optional().or(z.literal('')),
    min_price: z.coerce.number().int().min(0).optional(),
    max_price: z.coerce.number().int().min(0).optional(),
    min_area: z.coerce.number().int().min(0).optional(),
    max_area: z.coerce.number().int().min(0).optional(),
    total_units: z.coerce.number().int().min(0).optional(),
    towers: z.coerce.number().int().min(0).optional(),
    locality: z.string().min(2).max(120).optional(),
    city: z.string().min(2).max(80).optional(),
    address: z.string().max(255).optional().or(z.literal('')),
    rera_no: z.string().max(80).optional().or(z.literal('')),
    possession_on: z.string().max(20).optional().or(z.literal('')),
    amenities: z.array(z.string()).optional(),
    cover_image: z.string().max(400).optional().or(z.literal('')),
    images: z.array(z.string().max(400)).max(15).optional(),
    status: z.enum(['upcoming', 'ongoing', 'completed']).optional(),
  }).partial().parse(req.body);

  const update = {};
  const map = {
    name: 'name', tagline: 'tagline', description: 'description', project_type: 'projectType',
    configuration: 'configuration', min_price: 'minPrice', max_price: 'maxPrice',
    min_area: 'minArea', max_area: 'maxArea', total_units: 'totalUnits', towers: 'towers',
    locality: 'locality', city: 'city', address: 'address', rera_no: 'reraNo', status: 'status',
  };

  for (const [k, v] of Object.entries(d)) {
    if (v === undefined) continue;
    if (k === 'images') continue;
    if (k === 'cover_image') { update.coverImage = nn(v); continue; }
    if (k === 'possession_on') { update.possessionOn = v ? new Date(v) : null; continue; }
    const mongoKey = map[k];
    if (mongoKey) update[mongoKey] = nn(v);
  }
  if (d.amenities) update.amenities = d.amenities;

  // a legally relevant change to a reviewed project sends it back for review
  const changes = projectReview.changesBetween(existing, update, projectReview.MATERIAL_FIELDS);
  const review = await projectReview.applyEdit(req, existing, update, changes);

  if (d.images) {
    await ProjectImage.deleteMany({ project: id });
    await ProjectImage.insertMany(d.images.map((url, i) => ({ project: id, url, sortOrder: i })));
  }

  const row = await Project.findById(id)
    .populate({ path: 'builder', select: 'name companyName avatarUrl isVerified' })
    .lean();
  res.json({ data: row, meta: review });
}));

router.delete('/:id', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  const id = req.params.id;
  const existing = await Project.findById(id).select('builder').lean();
  if (!existing) throw new HttpError(404, 'Project not found');
  if (existing.builder.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'You can only delete your own projects');
  }
  await Project.findByIdAndDelete(id);
  res.json({ message: 'Project deleted' });
}));

/* ===================================================== compliance verification
   RERA / land-rights / approvals for one specific project — separate from the
   builder's own account-level identity review (see builder.routes.js). Only
   the owning builder (or admin) can edit these; only an admin can decide them. */

async function ownedProjectOrThrow(req) {
  const project = await Project.findById(req.params.id);
  if (!project) throw new HttpError(404, 'Project not found');
  if (project.builder.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
    throw new HttpError(403, 'You can only manage your own projects');
  }
  return project;
}

router.put('/:id/verification-details', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  const project = await ownedProjectOrThrow(req);
  // open before submission, after a rejection, on a verified project (a change
  // sends it back for review) and while such a change is still waiting
  const amending = project.verificationStatus === 'submitted' && !!project.materialChangedAt;
  if (!['not_submitted', 'rejected', 'verified'].includes(project.verificationStatus) && !amending) {
    throw new HttpError(409, 'Verification is already submitted — contact support to make changes');
  }

  const d = z.object({
    rera_promoter_name: z.string().max(200).optional(),
    survey_numbers: z.array(z.string().max(40)).max(30).optional(),
    village: z.string().max(120).optional(),
    taluk: z.string().max(120).optional(),
    district: z.string().max(120).optional(),
    land_ownership_type: z.enum(['owned', 'jda_poa']).optional(),
    landowner_name: z.string().max(200).optional(),
  }).parse(req.body);

  const set = {};
  if (d.rera_promoter_name !== undefined) set.reraPromoterName = nn(d.rera_promoter_name);
  if (d.survey_numbers !== undefined) set.surveyNumbers = d.survey_numbers;
  if (d.village !== undefined) set.village = nn(d.village);
  if (d.taluk !== undefined) set.taluk = nn(d.taluk);
  if (d.district !== undefined) set.district = nn(d.district);
  if (d.land_ownership_type !== undefined) set.landOwnershipType = d.land_ownership_type;
  if (d.landowner_name !== undefined) set.landownerName = nn(d.landowner_name);

  const before = project.toObject();
  const changes = projectReview.changesBetween(before, set, projectReview.VERIFICATION_FIELDS);
  const review = await projectReview.applyEdit(req, before, set, changes);
  res.json({ data: await Project.findById(project._id).lean(), meta: review });
}));

const docUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.mimetype)) return cb(null, true);
    cb(new HttpError(400, 'Only JPG, PNG, WEBP images or PDF documents are allowed'));
  },
});

function shapeProjectDocument(doc) {
  const obj = { ...doc };
  obj.id = String(obj._id);
  delete obj._id;
  delete obj.__v;
  delete obj.fileKey;
  delete obj.iv;
  delete obj.authTag;
  return obj;
}

router.post('/:id/documents', requireAuth, requireRole('builder', 'admin'), docUpload.single('file'), asyncHandler(async (req, res) => {
  const project = await ownedProjectOrThrow(req);
  if (!req.file) throw new HttpError(400, 'No file uploaded');
  // stored and served as what the bytes really are, whatever the browser called it
  req.file.mimetype = assertSignature(req.file.buffer, req.file.mimetype);
  const d = z.object({
    type: z.enum(['rera_certificate', 'jda_poa', 'encumbrance_certificate', 'approval_doc', 'other']),
  }).parse(req.body);

  const { fileKey, iv, authTag } = await saveDocument(req.file.buffer);
  const previous = await ProjectDocument.findOne({ project: project._id, type: d.type }).sort({ createdAt: -1 }).select('originalName').lean();
  // a new certificate or agreement was not part of what was approved
  await projectReview.applyEdit(req, project.toObject(), {}, [
    { field: `document:${d.type}`, from: previous?.originalName || null, to: req.file.originalname },
  ]);
  const doc = await ProjectDocument.create({
    project: project._id,
    type: d.type,
    fileKey, iv, authTag,
    originalName: req.file.originalname,
    mimeType: req.file.mimetype,
    sizeBytes: req.file.size,
    status: 'submitted',
  });

  res.status(201).json({ data: shapeProjectDocument(doc.toObject()) });
}));

router.get('/:id/documents', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  await ownedProjectOrThrow(req);
  const rows = await ProjectDocument.find({ project: req.params.id }).sort({ createdAt: -1 }).lean();
  res.json({ data: rows.map(shapeProjectDocument) });
}));

router.get('/:id/documents/:docId/file', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  await ownedProjectOrThrow(req);
  const doc = await ProjectDocument.findOne({ _id: req.params.docId, project: req.params.id }).lean();
  if (!doc) throw new HttpError(404, 'Document not found');

  await sendDocument(res, doc);
}));

router.post('/:id/submit-verification', requireAuth, requireRole('builder', 'admin'), asyncHandler(async (req, res) => {
  const project = await ownedProjectOrThrow(req);
  if (!['not_submitted', 'rejected'].includes(project.verificationStatus)) {
    throw new HttpError(409, 'Verification already submitted');
  }
  if (!project.reraNo) throw new HttpError(422, 'Add the RERA registration number before submitting');
  if (!project.reraPromoterName) throw new HttpError(422, 'Add the RERA promoter name before submitting');
  if (!project.surveyNumbers?.length) throw new HttpError(422, 'Add at least one survey number before submitting');
  if (!project.village || !project.taluk || !project.district) throw new HttpError(422, 'Add village, taluk and district before submitting');
  if (!project.landOwnershipType) throw new HttpError(422, 'Specify whether the promoter owns the land or holds a JDA/POA');

  const docs = await ProjectDocument.find({ project: project._id }).select('type').lean();
  const types = docs.map((d) => d.type);
  if (!types.includes('rera_certificate')) throw new HttpError(422, 'Upload the RERA registration certificate before submitting');
  if (project.landOwnershipType === 'jda_poa') {
    if (!project.landownerName) throw new HttpError(422, 'Add the landowner name for a JDA/POA project');
    if (!types.includes('jda_poa')) throw new HttpError(422, 'Upload the JDA / POA document before submitting');
  }

  project.verificationStatus = 'submitted';
  await project.save();

  const reviewers = await User.find({
    $or: [{ role: 'admin' }, { role: 'employee', managedPortals: 'builder' }, { role: 'employee', assignedUsers: req.user._id }],
  }).select('_id').lean();
  for (const r of reviewers) {
    await Notification.create({
      user: r._id, kind: 'system',
      title: `Project submitted for verification: ${project.name}`,
      body: 'RERA / land-rights / approvals review requested.',
      link: `/dashboard/admin/projects/${project._id}/verification`,
    });
  }

  res.json({ message: 'Submitted for verification', data: { verificationStatus: project.verificationStatus } });
}));

/* ------------------------------------------------------------- AI assistant */

router.get('/meta/assistant', (_req, res) => {
  res.json({ data: { enabled: bot.hasKey(), suggestions: bot.SUGGESTED } });
});

const botLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many assistant requests. Please try again in a few minutes.' },
});

router.get('/:id/summary', botLimiter, optionalAuth, asyncHandler(async (req, res) => {
  const project = await loadVisibleProject(req, { _id: req.params.id },
    { path: 'builder', select: 'name role companyName reraId experienceYears isVerified' });
  const imageCount = await ProjectImage.countDocuments({ project: project._id });
  const enriched = { ...shapeProject(project), image_count: imageCount };

  if (project.aiSummary && req.query.refresh !== '1') {
    return res.json({ data: { summary: project.aiSummary, cached: true, source: project.aiSummarySource, generated_at: project.aiSummaryAt } });
  }

  try {
    const { summary, source } = await bot.summarise(enriched);
    await Project.findByIdAndUpdate(project._id, { aiSummary: summary, aiSummaryAt: new Date(), aiSummarySource: source });
    res.json({ data: { summary, cached: false, source } });
  } catch (e) {
    if (e.code === 'REFUSAL') throw new HttpError(422, 'The assistant could not summarise this project.');
    console.error('[bot] project summary failed:', e.message);
    res.json({ data: { summary: bot.templateSummary(enriched), cached: false, source: 'template' } });
  }
}));

router.post('/:id/ask', botLimiter, optionalAuth, asyncHandler(async (req, res) => {
  const { question, history } = z.object({
    question: z.string().min(2, 'Please type a question').max(500),
    history: z.array(z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string().max(4000),
    })).max(20).optional(),
  }).parse(req.body);

  const project = await loadVisibleProject(req, { _id: req.params.id },
    { path: 'builder', select: 'name role companyName reraId experienceYears isVerified' });
  const imageCount = await ProjectImage.countDocuments({ project: project._id });
  const enriched = { ...shapeProject(project), image_count: imageCount };

  try {
    const { answer } = await bot.ask(enriched, question, history || []);
    res.json({ data: { answer } });
  } catch (e) {
    if (e.code === 'NO_API_KEY') {
      throw new HttpError(503, 'The AI assistant is not configured on this server. Add ANTHROPIC_API_KEY to server/.env to enable it.');
    }
    if (e.code === 'REFUSAL') throw new HttpError(422, 'The assistant could not answer that. Try rephrasing.');
    console.error('[bot] project ask failed:', e.message);
    throw new HttpError(502, 'The assistant is temporarily unavailable. Please try again.');
  }
}));

module.exports = router;
