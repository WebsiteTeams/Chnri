// Administrative monitoring of the Jobs marketplace. Nothing here is part of publishing: a
// requirement is live the moment its owner posts it. An admin can look, act on abuse, and
// review reports. Applicant details are not available to admins from here.
const router = require('express').Router();
const { z } = require('zod');
const User = require('../models/User');
const JobRequirement = require('../models/JobRequirement');
const JobApplication = require('../models/JobApplication');
const JobReport = require('../models/JobReport');
const Notification = require('../models/Notification');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate, escapeRegex } = require('../utils/helpers');
const { writeAudit } = require('../services/audit');
const J = require('../services/jobs');

router.use(requireAuth, requireRole('admin'));
const isId = (v) => /^[0-9a-fA-F]{24}$/.test(String(v));

const row = (j, owner, reports = 0, now = new Date()) => ({
  id: String(j._id), slug: j.slug, title: j.title, category: j.category, companyName: j.companyName,
  city: j.location?.city, status: j.status, state: J.stateOf(j, now), archived: !!j.archivedAt,
  totalApplications: j.totalApplications || 0, openReports: reports, publishedAt: j.publishedAt || null, expiresAt: j.expiresAt || null,
  owner: owner ? { id: String(owner._id), name: owner.name, companyName: owner.companyName || null, role: owner.role, status: owner.status } : null,
  suspension: j.suspension?.active ? { reason: j.suspension.reason, at: j.suspension.at } : null,
});

router.get('/analytics', asyncHandler(async (_req, res) => {
  const now = new Date();
  const week = new Date(now.getTime() - 7 * J.DAY);
  const [total, live, paused, closed, suspended, drafts, applications, applicationsWeek, postedWeek, openReports, byCategory, byRole] = await Promise.all([
    JobRequirement.countDocuments({ archivedAt: null }),
    JobRequirement.countDocuments({ archivedAt: null, status: 'published', 'suspension.active': { $ne: true }, expiresAt: { $gt: now } }),
    JobRequirement.countDocuments({ archivedAt: null, status: 'paused' }),
    JobRequirement.countDocuments({ status: 'closed' }),
    JobRequirement.countDocuments({ 'suspension.active': true }),
    JobRequirement.countDocuments({ status: 'draft' }),
    JobApplication.countDocuments({}),
    JobApplication.countDocuments({ appliedAt: { $gte: week } }),
    JobRequirement.countDocuments({ createdAt: { $gte: week } }),
    JobReport.countDocuments({ status: 'open' }),
    JobRequirement.aggregate([{ $match: { archivedAt: null } }, { $group: { _id: '$category', n: { $sum: 1 } } }, { $sort: { n: -1 } }]),
    JobRequirement.aggregate([{ $group: { _id: '$ownerRole', n: { $sum: 1 } } }]),
  ]);
  res.json({
    requirements: { total, live, paused, closed, suspended, drafts }, applications: { total: applications, lastSevenDays: applicationsWeek },
    postedLastSevenDays: postedWeek, openReports,
    byCategory: byCategory.map((c) => ({ category: c._id, count: c.n })), byOwnerRole: byRole.map((c) => ({ role: c._id, count: c.n })),
  });
}));

router.get('/', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const now = new Date();
  const f = {};
  const state = String(req.query.state || '');
  if (['draft', 'paused', 'closed'].includes(state)) f.status = state;
  if (state === 'published') Object.assign(f, { status: 'published', 'suspension.active': { $ne: true }, expiresAt: { $gt: now } });
  if (state === 'expired') Object.assign(f, { status: 'published', expiresAt: { $lte: now } });
  if (state === 'suspended') f['suspension.active'] = true;
  if (req.query.category && JobRequirement.CATEGORIES.includes(req.query.category)) f.category = req.query.category;
  if (req.query.owner && isId(req.query.owner)) f.ownerId = req.query.owner;
  if (req.query.q) {
    const re = new RegExp(escapeRegex(String(req.query.q).slice(0, 80)), 'i');
    f.$or = [{ title: re }, { companyName: re }, { 'location.city': re }];
  }
  if (req.query.reported === 'true') f._id = { $in: await JobReport.find({ status: 'open' }).distinct('jobId') };
  const [rows, total] = await Promise.all([
    JobRequirement.find(f).sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
    JobRequirement.countDocuments(f),
  ]);
  const ids = rows.map((r) => r._id);
  const [owners, reports] = await Promise.all([
    User.find({ _id: { $in: rows.map((r) => r.ownerId) } }).select('name companyName role status').lean(),
    JobReport.aggregate([{ $match: { jobId: { $in: ids }, status: 'open' } }, { $group: { _id: '$jobId', n: { $sum: 1 } } }]),
  ]);
  const ownerMap = new Map(owners.map((o) => [String(o._id), o]));
  const reportMap = new Map(reports.map((r) => [String(r._id), r.n]));
  res.json({ data: rows.map((j) => row(j, ownerMap.get(String(j.ownerId)), reportMap.get(String(j._id)) || 0, now)), page, limit, total, pages: Math.ceil(total / limit) });
}));

router.get('/reports', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const f = { status: ['open', 'resolved', 'dismissed'].includes(req.query.status) ? req.query.status : 'open' };
  const [rows, total] = await Promise.all([
    JobReport.find(f).sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
    JobReport.countDocuments(f),
  ]);
  const jobs = new Map((await JobRequirement.find({ _id: { $in: rows.map((r) => r.jobId) } }).select('title slug').lean()).map((j) => [String(j._id), j]));
  res.json({
    data: rows.map((r) => ({
      id: String(r._id), jobId: String(r.jobId), jobTitle: jobs.get(String(r.jobId))?.title || '(removed)', jobSlug: jobs.get(String(r.jobId))?.slug || null,
      reason: r.reason, details: r.details || null, status: r.status, resolution: r.resolution || null, createdAt: r.createdAt,
    })),
    page, limit, total, pages: Math.ceil(total / limit),
  });
}));

router.patch('/reports/:reportId', asyncHandler(async (req, res) => {
  const d = z.object({ status: z.enum(['resolved', 'dismissed']), resolution: J.optionalStr(500, 'Resolution') }).strict().parse(req.body);
  const report = isId(req.params.reportId) ? await JobReport.findOneAndUpdate({ _id: req.params.reportId, status: 'open' }, { status: d.status, resolution: d.resolution, resolvedBy: req.user._id, resolvedAt: new Date() }, { new: true }) : null;
  if (!report) throw new HttpError(404, 'Open report not found');
  await writeAudit(req, { action: `job_report_${d.status}`, reason: d.resolution });
  res.json({ message: 'Report updated' });
}));

const load = asyncHandler(async (req, _res, next) => {
  const job = isId(req.params.id) ? await JobRequirement.findById(req.params.id) : null;
  if (!job) throw new HttpError(404, 'Requirement not found');
  req.job = job;
  next();
});

router.get('/:id', load, asyncHandler(async (req, res) => {
  const job = req.job.toObject();
  const [owner, reports] = await Promise.all([
    User.findById(job.ownerId).select('name companyName role status approvalStatus').lean(),
    JobReport.find({ jobId: job._id }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const history = await User.find({ _id: { $in: job.moderationHistory.map((h) => h.by) } }).select('name').lean();
  const names = new Map(history.map((u) => [String(u._id), u.name]));
  res.json({
    data: {
      ...J.shapePublic(job, owner), ...row(job, owner, reports.filter((r) => r.status === 'open').length),
      reports: reports.map((r) => ({ id: String(r._id), reason: r.reason, details: r.details || null, status: r.status, createdAt: r.createdAt })),
      moderationHistory: job.moderationHistory.map((h) => ({ action: h.action, reason: h.reason || null, by: names.get(String(h.by)) || null, at: h.at })),
    },
  });
}));

router.post('/:id/suspend', load, asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: J.requiredStr(5, 500, 'Reason') }).strict().parse(req.body);
  const job = req.job;
  if (job.suspension?.active) throw new HttpError(409, 'Already suspended');
  job.suspension = { active: true, reason, by: req.user._id, at: new Date() };
  job.moderationHistory.push({ action: 'suspend', reason, by: req.user._id });
  await job.save();
  await writeAudit(req, { action: 'job_suspend', targetUser: job.ownerId, reason, newStatus: 'suspended' });
  try {
    await Notification.create({ user: job.ownerId, kind: 'job', title: `Your requirement was suspended: ${job.title}`.slice(0, 200), body: reason.slice(0, 600), link: '/dashboard/jobs' });
  } catch (e) { console.error('[jobs] could not notify the owner:', e.message); }
  res.json({ message: 'Requirement suspended' });
}));

router.post('/:id/restore', load, asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: J.optionalStr(500, 'Reason') }).strict().parse(req.body || {});
  const job = req.job;
  if (!job.suspension?.active) throw new HttpError(409, 'This requirement is not suspended');
  job.suspension = { active: false };
  job.moderationHistory.push({ action: 'restore', reason, by: req.user._id });
  await job.save();
  await writeAudit(req, { action: 'job_restore', targetUser: job.ownerId, reason, previousStatus: 'suspended' });
  res.json({ message: 'Requirement restored' });
}));

module.exports = router;
