// Jobs & Requirements marketplace.
//
//   public     GET /jobs, /jobs/meta, /jobs/:slug      POST /jobs/:jobId/apply, /jobs/:slug/report
//   owner      /jobs/my-requirements, /jobs/summary, /jobs/applications, POST/PUT/DELETE/PATCH /jobs/:id, /jobs/:id/applications/…
//
// Identity always comes from the verified token, never from the request body: ownerId,
// ownerRole and applicantId are set here. Every owner route finds the requirement by
// { _id, ownerId: caller } so another owner's requirement simply does not exist for you.
const crypto = require('crypto');
const router = require('express').Router();
const multer = require('multer');
const { z } = require('zod');
const mongoose = require('mongoose');
const User = require('../models/User');
const Notification = require('../models/Notification');
const JobRequirement = require('../models/JobRequirement');
const JobApplication = require('../models/JobApplication');
const JobReport = require('../models/JobReport');
const { requireAuth, optionalAuth, requireRole, requireApproved } = require('../middleware/auth');
const limits = require('../middleware/rateLimits');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { saveDocument, readDocument } = require('../utils/fileCrypto');
const { assertSignature } = require('../utils/fileSignature');
const store = require('../utils/fileStore');
const { writeAudit } = require('../services/audit');
const J = require('../services/jobs');
const { requireConsent } = require('../services/enquiry');

const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));
const owners = requireRole(...J.POSTER_ROLES);
const asOwner = [requireAuth, owners];

/** A zod failure on a form, shaped like the app's other 422s. */
const parse = (schema, data) => {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const fields = {};
  for (const i of r.error.issues) {
    const key = i.path.join('.') || (i.code === 'unrecognized_keys' ? i.keys.join(',') : 'form');
    if (!fields[key]) fields[key] = i.message;
  }
  const err = new HttpError(422, r.error.issues[0]?.message || 'Please check the form');
  err.fields = fields;
  throw err;
};

/* ============================================================== public */

router.get('/meta', asyncHandler(async (_req, res) => {
  const cities = await JobRequirement.aggregate([
    { $match: (await J.publicFilter()) },
    { $group: { _id: '$location.city', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } }, { $limit: 60 },
  ]);
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    categories: JobRequirement.CATEGORIES, jobTypes: JobRequirement.JOB_TYPES, workModes: JobRequirement.WORK_MODES,
    experienceLevels: JobRequirement.EXPERIENCE_LEVELS, cities: cities.map((c) => ({ city: c._id, count: c.count })),
  });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const now = new Date();
  const filter = await J.publicFilter(J.searchClause(req.query), now);
  const sort = J.SORTS[req.query.sort] || J.SORTS.newest;
  const [rows, total] = await Promise.all([
    JobRequirement.find(filter).sort(sort).skip(offset).limit(limit).lean(),
    JobRequirement.countDocuments(filter),
  ]);
  res.json({ data: rows.map((j) => J.shapeCard(j, now)), page, limit, total, pages: Math.ceil(total / limit) });
}));

/* ======================================================= owner: summary */

router.get('/summary', asOwner, asyncHandler(async (req, res) => {
  const now = new Date();
  const [jobs, byStatus] = await Promise.all([
    JobRequirement.find({ ownerId: req.user._id, archivedAt: null }).select('status expiresAt suspension').lean(),
    JobApplication.aggregate([{ $match: { ownerId: req.user._id } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  const n = Object.fromEntries(byStatus.map((r) => [r._id, r.n]));
  const total = byStatus.reduce((s, r) => s + r.n, 0);
  res.set('Cache-Control', 'no-store');
  res.json({
    totalRequirements: jobs.length,
    activeRequirements: jobs.filter((j) => J.stateOf(j, now) === 'published').length,
    totalApplicants: total, newApplications: n.new || 0, shortlisted: (n.shortlisted || 0) + (n.interview_scheduled || 0), hired: n.hired || 0,
  });
}));

/* ================================================ owner: my requirements */

router.get('/my-requirements', asOwner, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const now = new Date();
  const filter = { ownerId: req.user._id, archivedAt: req.query.archived === 'true' ? { $ne: null } : null };
  const want = String(req.query.status || '');
  if (['draft', 'paused', 'closed'].includes(want)) filter.status = want;
  if (want === 'published') Object.assign(filter, { status: 'published', 'suspension.active': { $ne: true }, expiresAt: { $gt: now } });
  if (want === 'expired') Object.assign(filter, { status: 'published', expiresAt: { $lte: now } });
  if (want === 'suspended') filter['suspension.active'] = true;
  if (req.query.q) filter.title = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
  const [rows, total] = await Promise.all([
    JobRequirement.find(filter).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    JobRequirement.countDocuments(filter),
  ]);
  const counts = await J.applicationCounts(rows.map((r) => r._id));
  res.set('Cache-Control', 'no-store');
  res.json({ data: rows.map((j) => J.shapeOwn(j, counts.get(String(j._id)), now)), page, limit, total, pages: Math.ceil(total / limit) });
}));

/** The requirement, if it is the caller's. Anyone else is told it does not exist. */
const loadOwned = asyncHandler(async (req, _res, next) => {
  const id = req.params.id;
  const job = isId(id) ? await JobRequirement.findOne({ _id: id, ownerId: req.user._id }) : null;
  if (!job) throw new HttpError(404, 'Requirement not found');
  req.job = job;
  next();
});
const mine = [requireAuth, owners, loadOwned];

router.get('/my-requirements/:id', mine, asyncHandler(async (req, res) => {
  const counts = await J.applicationCounts([req.job._id]);
  res.set('Cache-Control', 'no-store');
  res.json({ data: J.shapeOwn(req.job.toObject(), counts.get(String(req.job._id))) });
}));

/* ================================================== owner: create / edit */

router.post('/', asOwner, requireApproved, limits.jobPosting, asyncHandler(async (req, res) => {
  J.assertMayPost(req.user);
  const d = parse(J.jobBody, req.body);
  J.crossChecks(d);
  const now = new Date();
  const draft = d.saveAsDraft === true;
  const fields = J.toFields(d, req.user);
  let job;
  for (let attempt = 0; attempt < 4 && !job; attempt += 1) {
    try {
      job = await JobRequirement.create({
        ...fields, ownerId: req.user._id, ownerRole: req.user.role,
        slug: await J.makeJobSlug(d.title, d.city),
        status: draft ? 'draft' : 'published',
        publishedAt: draft ? undefined : now, expiresAt: J.expiryFor(d.applicationDeadline, now),
      });
    } catch (e) { if (!J.isDuplicate(e) || attempt === 3) throw e; }
  }
  res.status(201).json({ data: J.shapeOwn(job.toObject(), {}, now), message: draft ? 'Saved as a draft' : 'Your requirement is published' });
}));

router.put('/:id', mine, requireApproved, limits.jobPosting, asyncHandler(async (req, res) => {
  const job = req.job;
  if (job.archivedAt) throw new HttpError(409, 'This requirement is archived');
  const d = parse(J.jobBody, req.body);
  const before = job.applicationDeadline ? job.applicationDeadline.getTime() : null;
  const deadlineChanged = (d.applicationDeadline ? d.applicationDeadline.getTime() : null) !== before;
  J.crossChecks(d, { deadlineChanged });
  const now = new Date();
  Object.assign(job, J.toFields(d, req.user));
  // a new deadline moves the expiry; with none, an expired requirement is renewed and a live one is left alone
  if (d.applicationDeadline) job.expiresAt = J.endOfDay(d.applicationDeadline);
  else if (!job.expiresAt || job.expiresAt <= now || before) job.expiresAt = J.expiryFor(null, now);
  job.set('applicationDeadline', d.applicationDeadline);
  await job.save();
  const counts = await J.applicationCounts([job._id]);
  res.json({ data: J.shapeOwn(job.toObject(), counts.get(String(job._id))), message: 'Requirement updated' });
}));

const STATUS_FLOW = {
  draft: ['published'],
  published: ['paused', 'closed'],
  paused: ['published', 'closed'],
  closed: ['published'],
};

router.patch('/:id/status', mine, asyncHandler(async (req, res) => {
  const job = req.job;
  const { status } = parse(z.object({ status: z.enum(['published', 'paused', 'closed']) }).strict(), req.body);
  if (job.suspension?.active) throw new HttpError(403, 'This requirement was suspended by an administrator and cannot be changed');
  if (job.archivedAt) throw new HttpError(409, 'This requirement is archived');
  if (status === job.status) return res.json({ data: J.shapeOwn(job.toObject()), message: 'No change' });
  if (!(STATUS_FLOW[job.status] || []).includes(status)) throw new HttpError(409, `A ${job.status} requirement cannot be set to ${status}`);
  const now = new Date();
  if (status === 'published') {
    if (['pending', 'rejected'].includes(req.user.approvalStatus)) throw new HttpError(403, 'Your account cannot publish requirements right now');
    if (job.status === 'draft') {
      job.publishedAt = now;
      if (!job.expiresAt || job.expiresAt <= now) job.expiresAt = J.expiryFor(job.applicationDeadline, now);
    }
    if (!job.expiresAt || job.expiresAt <= now) throw new HttpError(409, 'The application deadline has passed. Edit the requirement and set a new deadline first.');
  }
  job.status = status;
  await job.save();
  const counts = await J.applicationCounts([job._id]);
  const message = { published: 'Requirement is live', paused: 'Requirement paused – it takes no new applications', closed: 'Requirement closed' }[status];
  res.json({ data: J.shapeOwn(job.toObject(), counts.get(String(job._id))), message });
}));

router.delete('/:id', mine, asyncHandler(async (req, res) => {
  const job = req.job;
  const applications = await JobApplication.countDocuments({ jobId: job._id });
  // application history is kept: a requirement that has any is archived (hidden, closed), not erased
  if (applications > 0) {
    job.status = 'closed';
    job.archivedAt = new Date();
    await job.save();
    return res.json({ archived: true, message: 'Archived. It is no longer public, and its applications are kept.' });
  }
  await job.deleteOne();
  res.json({ deleted: true, message: 'Requirement deleted' });
}));

/* ============================================ owner: applications (all) */

const STATUS_VALUES = JobApplication.STATUSES;

function applicationFilter(req, jobScope) {
  const f = { ownerId: req.user._id };
  if (jobScope) f.jobId = jobScope;
  const status = String(req.query.status || '');
  if (STATUS_VALUES.includes(status)) f.status = status;
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    f.$or = [{ applicantName: re }, { mobile: re }, { email: re }, { location: re }, { currentJobTitle: re }];
  }
  return f;
}
const APP_SORTS = { newest: { appliedAt: -1, _id: -1 }, oldest: { appliedAt: 1, _id: 1 }, experience: { totalExperience: -1, appliedAt: -1 }, salary: { expectedSalary: 1, appliedAt: -1 } };

const shapeApplication = (a, jobs) => ({
  id: String(a._id), jobId: String(a.jobId), jobTitle: jobs?.get(String(a.jobId))?.title || undefined,
  applicantName: a.applicantName, mobile: a.mobile, email: a.email || null, location: a.location || null,
  experienceLevel: a.experienceLevel || null, totalExperience: a.totalExperience ?? null, currentJobTitle: a.currentJobTitle || null,
  expectedSalary: a.expectedSalary ?? null, skills: a.skills || [], education: a.education || null,
  coverMessage: a.coverMessage || null, availability: a.availability || null,
  status: a.status, statusHistory: (a.statusHistory || []).map((h) => ({ status: h.status, at: h.at })),
  interviewAt: a.interviewAt || null, interviewNote: a.interviewNote || null, ownerNotes: a.ownerNotes || '',
  appliedAt: a.appliedAt, hasAccount: !!a.applicantId, avatarUrl: a.applicantId?.avatarUrl || null,
  hasResume: !!a.resume?.fileKey,
  documents: (a.supportingDocuments || []).map((d, i) => ({ index: i, name: d.originalName, size: d.sizeBytes, type: d.mimeType })),
});

async function statusCounts(match) {
  const rows = await JobApplication.aggregate([{ $match: match }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  const counts = Object.fromEntries(STATUS_VALUES.map((s) => [s, 0]));
  for (const r of rows) counts[r._id] = r.n;
  counts.all = rows.reduce((s, r) => s + r.n, 0);
  return counts;
}

async function listApplications(req, res, jobScope) {
  const { page, limit, offset } = paginate(req.query);
  const filter = applicationFilter(req, jobScope);
  const sort = APP_SORTS[req.query.sort] || APP_SORTS.newest;
  const base = { ownerId: req.user._id, ...(jobScope ? { jobId: jobScope } : {}) };
  const [rows, total, counts] = await Promise.all([
    JobApplication.find(filter).populate('applicantId', 'avatarUrl').sort(sort).skip(offset).limit(limit).lean(),
    JobApplication.countDocuments(filter),
    statusCounts(base),
  ]);
  const jobs = new Map((await JobRequirement.find({ _id: { $in: [...new Set(rows.map((r) => String(r.jobId)))] } }).select('title').lean()).map((j) => [String(j._id), j]));
  res.set('Cache-Control', 'no-store');
  res.json({ data: rows.map((a) => shapeApplication(a, jobs)), page, limit, total, pages: Math.ceil(total / limit), counts });
}

router.get('/applications', asOwner, asyncHandler(async (req, res) => {
  let scope = null;
  if (req.query.jobId) {
    if (!isId(req.query.jobId)) throw new HttpError(404, 'Requirement not found');
    scope = new mongoose.Types.ObjectId(String(req.query.jobId)); // the owner filter in applicationFilter keeps this within their own
  }
  await listApplications(req, res, scope);
}));

/* ====================================== owner: one requirement's applicants */

router.get('/:id/applications', mine, asyncHandler(async (req, res) => listApplications(req, res, req.job._id)));

function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  // a value that starts like a formula would run when the file is opened in a spreadsheet
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

router.get('/:id/applications/export', mine, asyncHandler(async (req, res) => {
  const filter = applicationFilter(req, req.job._id);
  const rows = await JobApplication.find(filter).sort(APP_SORTS.newest).limit(5000).lean();
  const header = ['Name', 'Mobile', 'Email', 'Location', 'Experience level', 'Total experience (years)', 'Current job title', 'Expected salary', 'Skills', 'Education', 'Availability', 'Status', 'Applied on', 'Your notes'];
  const lines = [header.map(csvCell).join(',')];
  for (const a of rows) {
    lines.push([a.applicantName, a.mobile, a.email, a.location, a.experienceLevel, a.totalExperience, a.currentJobTitle, a.expectedSalary,
      (a.skills || []).join('; '), a.education, a.availability, a.status, new Date(a.appliedAt).toISOString().slice(0, 10), a.ownerNotes].map(csvCell).join(','));
  }
  await writeAudit(req, { action: 'job_applications_export', reason: `${rows.length} applications of ${req.job.title}`.slice(0, 500) });
  const name = `applications-${req.job.slug}.csv`.replace(/[^\w.-]/g, '_');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(`﻿${lines.join('\r\n')}\r\n`);
}));

/** The application, if it is for the caller's requirement. */
const loadApplication = asyncHandler(async (req, _res, next) => {
  const id = req.params.applicationId;
  const app = isId(id) ? await JobApplication.findOne({ _id: id, jobId: req.job._id, ownerId: req.user._id }).populate('applicantId', 'avatarUrl') : null;
  if (!app) throw new HttpError(404, 'Application not found');
  req.application = app;
  next();
});

const pushStatus = (app, status, by) => { app.status = status; app.statusHistory.push({ status, by, at: new Date() }); };

async function tellCandidate(applicantId, job, status) {
  if (!applicantId) return; // a guest has no account to notify
  const text = {
    contacted: 'The employer has contacted you', shortlisted: 'You have been shortlisted', interview_scheduled: 'An interview has been scheduled',
    hired: 'Congratulations – you have been selected', rejected: 'Your application was not taken forward',
  }[status];
  if (!text) return;
  try {
    await Notification.create({ user: applicantId._id || applicantId, kind: 'job', title: `${text}: ${job.title}`.slice(0, 200), body: `${job.companyName}`.slice(0, 600), link: `/jobs/${job.slug}` });
  } catch (e) { console.error('[jobs] could not notify the candidate:', e.message); }
}

router.get('/:id/applications/:applicationId', mine, loadApplication, asyncHandler(async (req, res) => {
  const app = req.application;
  if (app.status === 'new') { pushStatus(app, 'viewed', req.user._id); await app.save(); } // opening it counts as viewing it
  res.set('Cache-Control', 'no-store');
  res.json({ data: shapeApplication(app.toObject(), new Map([[String(req.job._id), req.job]])) });
}));

const statusBody = z.object({
  status: z.enum(STATUS_VALUES),
  interviewAt: z.preprocess((v) => (v ? new Date(v) : undefined), z.date().refine((d) => !Number.isNaN(d.getTime()), 'Interview date is not valid').optional()),
  interviewNote: J.optionalStr(500, 'Interview note'),
}).strict();

router.patch('/:id/applications/bulk-status', mine, asyncHandler(async (req, res) => {
  const d = parse(z.object({
    ids: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id')).min(1, 'Choose at least one application').max(100, 'At most 100 at a time'),
    status: z.enum(STATUS_VALUES),
  }).strict(), req.body);
  if (d.status === 'interview_scheduled') throw new HttpError(422, 'Schedule interviews one at a time so each has a date');
  const now = new Date();
  // the filter carries the owner and the requirement, so ids from elsewhere simply match nothing
  const scope = { _id: { $in: d.ids }, jobId: req.job._id, ownerId: req.user._id };
  const affected = await JobApplication.find({ ...scope, status: { $ne: d.status } }).select('_id applicantId').lean();
  const result = await JobApplication.updateMany(
    { _id: { $in: affected.map((a) => a._id) }, jobId: req.job._id, ownerId: req.user._id },
    { $set: { status: d.status }, $push: { statusHistory: { status: d.status, by: req.user._id, at: now } } }
  );
  for (const a of affected) await tellCandidate(a.applicantId, req.job, d.status);
  res.json({ updated: result.modifiedCount, message: `${result.modifiedCount} application${result.modifiedCount === 1 ? '' : 's'} updated` });
}));

router.patch('/:id/applications/:applicationId/status', mine, loadApplication, asyncHandler(async (req, res) => {
  const d = parse(statusBody, req.body);
  const app = req.application;
  const changed = d.status !== app.status;
  if (d.status === 'interview_scheduled') {
    if (!d.interviewAt) throw new HttpError(422, 'Choose the interview date and time');
    app.interviewAt = d.interviewAt;
    app.interviewNote = d.interviewNote;
  }
  if (changed || d.status === 'interview_scheduled') pushStatus(app, d.status, req.user._id);
  await app.save();
  if (changed || d.status === 'interview_scheduled') await tellCandidate(app.applicantId, req.job, d.status);
  res.json({ data: shapeApplication(app.toObject(), new Map([[String(req.job._id), req.job]])), message: 'Status updated' });
}));

router.patch('/:id/applications/:applicationId/notes', mine, loadApplication, asyncHandler(async (req, res) => {
  const { notes } = parse(z.object({ notes: J.str(3000, 'Notes') }).strict(), req.body);
  req.application.ownerNotes = notes;
  await req.application.save();
  res.json({ notes: req.application.ownerNotes, message: 'Notes saved' });
}));

async function sendStored(req, res, file) {
  if (!file?.fileKey) throw new HttpError(404, 'No file');
  await writeAudit(req, { action: 'job_application_file_view', targetUser: req.application.applicantId?._id, reason: `${req.job.title}`.slice(0, 500) });
  const buffer = await readDocument(file);
  const name = String(file.originalName || 'document').replace(/[^\w.\- ]/g, '_');
  res.set({ 'Content-Type': file.mimeType || 'application/octet-stream', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.send(buffer);
}
router.get('/:id/applications/:applicationId/resume', mine, loadApplication, asyncHandler((req, res) => sendStored(req, res, req.application.resume)));
router.get('/:id/applications/:applicationId/documents/:index', mine, loadApplication, asyncHandler((req, res) => {
  const i = Number(req.params.index);
  return sendStored(req, res, Number.isInteger(i) ? req.application.supportingDocuments?.[i] : null);
}));

/* ============================================================ public: apply */

const FILE_LIMIT = 5 * 1024 * 1024;
const uploads = multer({ storage: multer.memoryStorage(), limits: { fileSize: FILE_LIMIT, files: 4, fields: 30, fieldSize: 20000 } })
  .fields([{ name: 'resume', maxCount: 1 }, { name: 'documents', maxCount: 3 }]);

const applyBody = z.object({
  applicantName: J.requiredStr(2, 120, 'Full name'),
  mobile: z.preprocess((v) => String(v ?? '').replace(/\D/g, '').slice(-10), z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number')),
  email: z.preprocess((v) => (v === '' || v === undefined ? undefined : String(v).trim().toLowerCase()), z.string().max(160).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, 'Enter a valid email address').optional()),
  location: J.optionalStr(120, 'Current location'),
  experienceLevel: z.preprocess((v) => (v === '' ? undefined : v), z.enum(JobRequirement.EXPERIENCE_LEVELS).optional()),
  totalExperience: J.num('Total experience', { min: 0, max: 60 }),
  currentJobTitle: J.optionalStr(120, 'Current job title'),
  expectedSalary: J.num('Expected salary'),
  skills: J.textList(40, 60, 'skill'),
  education: J.optionalStr(200, 'Education'),
  coverMessage: J.optionalStr(2000, 'Cover message'),
  availability: J.optionalStr(120, 'Availability'),
  consent: z.preprocess((v) => v === true || v === 'true' || v === 'on' || v === '1', z.boolean()),
  website: z.string().max(200).optional(), // hidden field real people leave empty; bots fill it in
}).strict();

const RESUME_TYPES = ['application/pdf'];
const SUPPORT_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

function checkFile(file, allowed, label) {
  if (!file.buffer?.length) throw new HttpError(400, `${label} is empty`);
  try { return assertSignature(file.buffer, file.mimetype, allowed); } catch { throw new HttpError(400, allowed === RESUME_TYPES ? 'The resume must be a PDF file' : `${label} must be a PDF or an image`); }
}

async function keep(file, mime) {
  const saved = await saveDocument(file.buffer);
  return { ...saved, originalName: String(file.originalname || 'file').slice(0, 200), mimeType: mime, sizeBytes: file.size };
}

const removeStored = (files) => Promise.all(files.filter((f) => f?.fileKey).map((f) => store.remove(store.PRIVATE_DOCUMENTS, f.fileKey).catch(() => {})));

// only registered, signed-in users may apply; the front end sends everyone else to the register page
router.post('/:jobId/apply', limits.jobApplyByIp, requireAuth, uploads, limits.jobApplyByMobile, asyncHandler(async (req, res) => {
  const d = parse(applyBody, req.body || {});
  if (d.website) return res.status(201).json({ message: 'Application sent' }); // a bot: say yes, store nothing
  requireConsent({ consent: d.consent });
  if (!isId(req.params.jobId)) throw new HttpError(404, 'Requirement not found');

  const now = new Date();
  const job = await JobRequirement.findById(req.params.jobId).lean();
  if (!job || job.archivedAt || job.status === 'draft' || job.suspension?.active) throw new HttpError(404, 'Requirement not found');
  const owner = await User.findById(job.ownerId).select('status approvalStatus').lean();
  if (!J.ownerUsable(owner)) throw new HttpError(404, 'Requirement not found');
  if (req.user && String(req.user._id) === String(job.ownerId)) throw new HttpError(403, 'You cannot apply to your own requirement');
  const state = J.stateOf(job, now);
  if (state !== 'published') throw new HttpError(409, state === 'expired' ? 'The application deadline has passed' : 'This requirement is not accepting applications');

  const resumeFile = req.files?.resume?.[0];
  const extraFiles = req.files?.documents || [];
  const resumeType = resumeFile ? checkFile(resumeFile, RESUME_TYPES, 'The resume') : null;
  const extraTypes = extraFiles.map((f) => checkFile(f, SUPPORT_TYPES, `"${String(f.originalname).slice(0, 40)}"`));

  // a cheap early answer; the unique indexes on the application are what actually guarantee it
  const dup = await JobApplication.exists({ jobId: job._id, $or: [{ mobile: d.mobile }, ...(req.user ? [{ applicantId: req.user._id }] : [])] });
  if (dup) throw new HttpError(409, 'You have already applied to this requirement');

  // Claim the slot and re-check "still accepting" in one atomic step, so an application that
  // races a pause, a close or the deadline is refused instead of slipping in after it.
  const claimed = await JobRequirement.findOneAndUpdate(
    { _id: job._id, status: 'published', archivedAt: null, 'suspension.active': { $ne: true }, expiresAt: { $gt: new Date() } },
    { $inc: { totalApplications: 1 } }, { new: true }
  ).lean();
  if (!claimed) throw new HttpError(409, 'This requirement is no longer accepting applications');

  let resume; let supporting = [];
  try {
    if (resumeFile) resume = await keep(resumeFile, resumeType);
    supporting = await Promise.all(extraFiles.map((f, i) => keep(f, extraTypes[i])));
    const app = await JobApplication.create({
      jobId: job._id, ownerId: job.ownerId, applicantId: req.user?._id,
      applicantName: d.applicantName, mobile: d.mobile, email: d.email, location: d.location,
      experienceLevel: d.experienceLevel, totalExperience: d.totalExperience, currentJobTitle: d.currentJobTitle,
      expectedSalary: d.expectedSalary, skills: d.skills, education: d.education, coverMessage: d.coverMessage, availability: d.availability,
      consentAt: now, resume, supportingDocuments: supporting, statusHistory: [{ status: 'new', at: now }], appliedAt: now,
    });
    try {
      await Notification.create({
        user: job.ownerId, kind: 'job', title: `New application: ${d.applicantName}`.slice(0, 200),
        body: `For ${job.title}`.slice(0, 600), link: `/dashboard/jobs/${job._id}/applications?application=${app._id}`,
      });
    } catch (e) { console.error('[jobs] could not notify the owner:', e.message); }
    res.status(201).json({ message: 'Application sent. The employer will contact you if you are shortlisted.', applicationId: String(app._id) });
  } catch (e) {
    await JobRequirement.updateOne({ _id: job._id }, { $inc: { totalApplications: -1 } }).catch(() => {});
    await removeStored([resume, ...supporting]);
    if (J.isDuplicate(e)) throw new HttpError(409, 'You have already applied to this requirement');
    throw e;
  }
}));

/* ================================ candidate: updates on the jobs I applied for */

// Any signed-in account sees only the applications made while signed in as them.
// The employer's private notes and the other applicants are never part of this.
router.get('/my-applications', requireAuth, asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const filter = { applicantId: req.user._id };
  const [rows, total] = await Promise.all([
    JobApplication.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    JobApplication.countDocuments(filter),
  ]);
  const jobs = new Map((await JobRequirement.find({ _id: { $in: rows.map((r) => r.jobId) } }).select('title slug companyName location status expiresAt archivedAt suspension').lean()).map((j) => [String(j._id), j]));
  const now = new Date();
  res.set('Cache-Control', 'no-store');
  res.json({
    data: rows.map((a) => {
      const j = jobs.get(String(a.jobId));
      const open = j && !j.archivedAt && !j.suspension?.active;
      return {
        id: String(a._id), status: a.status, appliedAt: a.appliedAt,
        statusHistory: (a.statusHistory || []).map((h) => ({ status: h.status, at: h.at })),
        interviewAt: a.interviewAt || null, interviewNote: a.interviewNote || null,
        job: j ? { title: j.title, slug: open ? j.slug : null, companyName: j.companyName, city: j.location?.city || null, state: open ? J.stateOf(j, now) : 'closed' } : { title: 'This role is no longer listed', slug: null, companyName: null, city: null, state: 'closed' },
      };
    }),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

/* ======================================================= public: details */

router.get('/:slug', optionalAuth, asyncHandler(async (req, res) => {
  const job = await JobRequirement.findOne({ slug: String(req.params.slug).slice(0, 220) }).lean();
  if (!job) throw new HttpError(404, 'Requirement not found');
  const now = new Date();
  const owner = await User.findById(job.ownerId).select('name companyName role avatarUrl status approvalStatus').lean();
  const isOwner = req.user && String(req.user._id) === String(job.ownerId);
  const isAdmin = req.user?.role === 'admin';
  const preview = req.query.preview === 'true' && (isOwner || isAdmin);
  const hidden = job.archivedAt || job.status === 'draft' || job.suspension?.active || !J.ownerUsable(owner);
  if (hidden && !preview) throw new HttpError(404, 'Requirement not found');
  res.set('Cache-Control', 'no-store');
  res.json({ data: { ...J.shapePublic(job, owner, now), state: J.stateOf(job, now), preview: !!preview } });
}));

router.post('/:slug/report', limits.jobReporting, optionalAuth, asyncHandler(async (req, res) => {
  const d = parse(z.object({ reason: z.enum(JobReport.REASONS, { message: 'Choose a reason' }), details: J.optionalStr(1000, 'Details') }).strict(), req.body);
  const job = await JobRequirement.findOne({ slug: String(req.params.slug).slice(0, 220), status: { $ne: 'draft' }, archivedAt: null }).select('_id').lean();
  if (!job) throw new HttpError(404, 'Requirement not found');
  const reporterKey = crypto.createHash('sha256').update(`${req.user ? `u:${req.user._id}` : `ip:${req.ip}`}|${job._id}`).digest('hex');
  try { await JobReport.create({ jobId: job._id, reason: d.reason, details: d.details, reporterId: req.user?._id, reporterKey }); } catch (e) { if (!J.isDuplicate(e)) throw e; }
  res.status(201).json({ message: 'Thank you. We will review this requirement.' });
}));

module.exports = router;
