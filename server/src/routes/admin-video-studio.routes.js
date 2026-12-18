// /api/admin/video-studio: what only an administrator manages: the videos made
// (review and removal), templates, usage limits, the voice provider's state,
// costs, the music library (every track carries a note of where the right to use
// it comes from) and the audit trail. Provider keys are never returned.
const router = require('express').Router();
const multer = require('multer');
const { z } = require('zod');
const mongoose = require('mongoose');
const { StudioMusic, StudioProject, StudioVersion, StudioSettings, StudioCounter } = require('../models/VideoStudio');
const User = require('../models/User');
const usage = require('../services/videoStudio/usage');
const jobs = require('../services/videoStudio/jobs');
const tts = require('../services/videoStudio/tts');
const templates = require('../services/videoStudio/templates');
const { sendMedia } = require('../services/videoStudio/media');
const { notify } = require('../services/notify');
const AuditLog = require('../models/AuditLog');
const { requireAuth, requireRole } = require('../middleware/auth');
const { asyncHandler, HttpError, paginate } = require('../utils/helpers');
const audio = require('../services/videoStudio/audio');
const store = require('../utils/fileStore');

router.use(requireAuth, requireRole('admin'));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 6 } });
const CATEGORIES = ['luxury-cinematic', 'corporate', 'modern-lifestyle', 'elegant-piano', 'ambient', 'energetic', 'minimal'];
const log = (u, action, reason) => AuditLog.create({ admin: u._id, targetUser: u._id, action, reason: String(reason).slice(0, 500) }).catch(() => {});
const view = (m) => ({ id: String(m._id), title: m.title, category: m.category, duration: m.duration, licence: m.licence, active: m.active, bytes: m.bytes, createdAt: m.createdAt });

const isId = (v) => mongoose.isValidObjectId(v);
const versionOf = async (id) => { const v = isId(id) ? await StudioVersion.findById(id) : null; if (!v) throw new HttpError(404, 'Not found'); return v; };
const STATUSES = ['queued', 'processing', 'completed', 'failed', 'cancelled', 'removed'];

// --- requests, videos and errors ----------------------------------------------
router.get('/videos', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const f = STATUSES.includes(req.query.status) ? { status: req.query.status } : {};
  const rows = await StudioVersion.find(f).sort({ createdAt: -1 }).skip(offset).limit(limit).select('-snapshot -key').lean();
  const [people, projects] = await Promise.all([
    User.find({ _id: { $in: rows.map((r) => r.owner) } }).select('name email role').lean(),
    StudioProject.find({ _id: { $in: rows.map((r) => r.project) } }).select('title subject').lean(),
  ]);
  const byId = (list) => new Map(list.map((x) => [String(x._id), x]));
  const who = byId(people); const what = byId(projects);
  res.json({
    data: rows.map((v) => {
      const o = who.get(String(v.owner)); const p = what.get(String(v.project));
      return { id: String(v._id), number: v.number, status: v.status, title: p?.title || 'Deleted video', kind: p?.subject?.kind || null, owner: o ? { name: o.name, email: o.email, role: o.role } : null,
        template: v.template, aspect: v.aspect, language: v.language, voiceMode: v.voiceMode, duration: v.duration, bytes: v.bytes, attempts: v.attempts, error: v.error || null,
        characters: v.provider?.characters || 0, outdated: !!v.outdated, createdAt: v.createdAt };
    }),
    total: await StudioVersion.countDocuments(f), page, limit,
  });
}));

router.get('/videos/:id/video', asyncHandler(async (req, res) => {
  const v = await versionOf(req.params.id);
  if (v.status !== 'completed' || !v.file) throw new HttpError(409, 'There is no finished video to show.');
  await log(req.user, 'video_studio_review', `version ${v._id}`);
  return sendMedia(req, res, jobs.BUCKET, v.file, 'video/mp4');
}));

// Takes an inappropriate video away: the file is deleted and its owner is told why.
router.post('/videos/:id/remove', asyncHandler(async (req, res) => {
  const { reason } = z.object({ reason: z.string().trim().min(5).max(300) }).parse(req.body || {});
  const v = await versionOf(req.params.id);
  if (v.status === 'removed') throw new HttpError(409, 'This video was already removed.');
  if (['queued', 'processing'].includes(v.status)) await jobs.cancel(v);
  await jobs.removeFiles(v);
  await StudioVersion.updateOne({ _id: v._id }, { status: 'removed', error: `Removed by an administrator: ${reason}`, published: false, $unset: { file: 1, thumb: 1 } });
  await StudioProject.updateOne({ _id: v.project, latestVersion: v.number }, { status: 'cancelled' });
  await notify({ user_id: v.owner, kind: 'video', title: 'A video was removed', body: reason, link: `/dashboard/video-studio/${v.project}` }).catch(() => {});
  await log(req.user, 'video_studio_remove', `version ${v._id}: ${reason}`);
  res.json({ message: 'Removed' });
}));

// --- usage and cost -----------------------------------------------------------
router.get('/overview', asyncHandler(async (_req, res) => {
  const month = usage.month();
  const [byStatus, stored, chars, renders, s] = await Promise.all([
    StudioVersion.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    StudioVersion.aggregate([{ $match: { status: 'completed' } }, { $group: { _id: null, bytes: { $sum: '$bytes' }, seconds: { $sum: '$duration' } } }]),
    StudioCounter.aggregate([{ $match: { key: { $regex: `^tts:[0-9a-f]{24}:${month}$` } } }, { $group: { _id: null, n: { $sum: '$used' } } }]),
    StudioVersion.countDocuments({ createdAt: { $gte: new Date(`${month}-01T00:00:00Z`) } }),
    usage.settings(),
  ]);
  const characters = chars[0]?.n || 0;
  res.json({ data: {
    month, versions: Object.fromEntries(byStatus.map((x) => [x._id, x.n])), madeThisMonth: renders,
    storedBytes: stored[0]?.bytes || 0, storedSeconds: Math.round(stored[0]?.seconds || 0),
    aiCharactersThisMonth: characters,
    // only when the administrator entered the provider's price: nothing is assumed
    estimatedVoiceCost: s.costPerMillionChars == null ? null : Math.round((characters / 1e6) * s.costPerMillionChars * 100) / 100,
  } });
}));

// --- templates and limits -----------------------------------------------------
router.get('/templates', asyncHandler(async (_req, res) => {
  const s = await usage.settings();
  res.json({ data: templates.TEMPLATES.map((t) => ({ key: t.key, name: t.name, description: t.description, aspects: t.aspects, subjects: t.subjects, enabled: !s.disabledTemplates.includes(t.key), premium: s.premiumTemplates.includes(t.key) })) });
}));

const count = z.number().int().min(0).max(1000000);
const settingsBody = z.object({
  disabledTemplates: z.array(z.string()).max(10), premiumTemplates: z.array(z.string()).max(10),
  allowedFormats: z.array(z.enum(['9:16', '16:9', '1:1'])).min(1),
  requirePlan: z.boolean(), aiVoice: z.boolean(), ownVoice: z.boolean(),
  freeVideosPerMonth: count, rendersPerDay: count, regenerationsPerProject: count, maxStoredVideos: count, aiCharactersPerMonth: count,
  retentionDays: z.number().int().min(0).max(3650),
  concurrency: z.number().int().min(1).max(4),
  maxVoiceBytes: z.number().int().min(100000).max(25 * 1024 * 1024), maxVoiceSeconds: z.number().int().min(5).max(600),
  costPerMillionChars: z.number().min(0).max(100000).nullable(),
}).partial().strict();

router.get('/settings', asyncHandler(async (_req, res) => res.json({ data: await usage.settings() })));
router.put('/settings', asyncHandler(async (req, res) => {
  const b = settingsBody.parse(req.body || {});
  for (const list of [b.disabledTemplates, b.premiumTemplates]) if (list?.some((k) => !templates.get(k))) throw new HttpError(400, 'Unknown template.');
  await StudioSettings.updateOne({ key: 'studio' }, { $set: b }, { upsert: true });
  await log(req.user, 'video_studio_settings', JSON.stringify(b));
  res.json({ data: await usage.settings() });
}));

// --- providers: what is configured, never the keys themselves -----------------
router.get('/providers', asyncHandler(async (_req, res) => {
  let voice;
  try { voice = await tts.capabilities(); } catch (e) { voice = { provider: tts.provider()?.name || null, configured: true, error: 'The voice provider could not be reached.' }; }
  res.json({ data: {
    voice,
    scriptDraft: { provider: process.env.ANTHROPIC_API_KEY ? 'anthropic' : null, configured: !!process.env.ANTHROPIC_API_KEY },
    renderer: { provider: 'built-in (FFmpeg)', configured: true },
  } });
}));

router.get('/audit', asyncHandler(async (req, res) => {
  const { page, limit, offset } = paginate(req.query);
  const f = { action: /^video_studio/ };
  const rows = await AuditLog.find(f).sort({ createdAt: -1 }).skip(offset).limit(limit).populate('admin', 'name role').lean();
  res.json({ data: rows.map((r) => ({ id: String(r._id), at: r.createdAt, by: r.admin?.name || null, role: r.admin?.role || null, action: r.action.replace('video_studio_', '').replace(/_/g, ' '), detail: r.reason || '' })), total: await AuditLog.countDocuments(f), page, limit });
}));

// --- music ---------------------------------------------------------------------
router.get('/music', asyncHandler(async (req, res) => res.json({ data: (await StudioMusic.find().sort({ category: 1, title: 1 }).lean()).map(view) })));

router.post('/music', upload.single('file'), asyncHandler(async (req, res) => {
  const b = z.object({ title: z.string().trim().min(2).max(120), category: z.enum(CATEGORIES), licence: z.string().trim().min(5).max(300) }).parse(req.body);
  if (!req.file) throw new HttpError(400, 'Choose an audio file.');
  const info = await audio.checkRecording(req.file.buffer, { maxBytes: 20 * 1024 * 1024, maxSeconds: 15 * 60 });
  const m = await StudioMusic.create({ ...b, file: 'pending', mime: info.mime, bytes: req.file.buffer.length, duration: info.duration, addedBy: req.user._id });
  m.file = `m-${m._id}.${info.ext}`; await store.put(audio.BUCKET, m.file, req.file.buffer, info.mime); await m.save();
  await log(req.user, 'video_studio_music_add', `${m.title} (${m._id})`);
  res.status(201).json({ data: view(m) });
}));

router.patch('/music/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Not found');
  const b = z.object({ title: z.string().trim().min(2).max(120), category: z.enum(CATEGORIES), licence: z.string().trim().min(5).max(300), active: z.boolean() }).partial().strict().parse(req.body);
  const m = await StudioMusic.findByIdAndUpdate(req.params.id, b, { new: true });
  if (!m) throw new HttpError(404, 'Not found');
  await log(req.user, 'video_studio_music_edit', `${m.title} (${m._id})`);
  res.json({ data: view(m) });
}));

router.delete('/music/:id', asyncHandler(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Not found');
  const m = await StudioMusic.findByIdAndDelete(req.params.id);
  if (!m) throw new HttpError(404, 'Not found');
  await store.remove(audio.BUCKET, m.file);
  await log(req.user, 'video_studio_music_remove', `${m.title} (${m._id})`);
  res.json({ message: 'Removed' });
}));

module.exports = router;
