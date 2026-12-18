// /api/video-studio: promotional videos for a person's own listings. A project
// belongs to the account that made it; anyone else is told it does not exist.
// Nothing here publishes a listing or a video.
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const mongoose = require('mongoose');
const { z } = require('zod');
const { StudioProject, StudioVersion, StudioAsset, StudioMusic } = require('../models/VideoStudio');
const { requireAuth, requireRole, requireApproved } = require('../middleware/auth');
const { asyncHandler, HttpError } = require('../utils/helpers');
const adapters = require('../services/videoStudio/adapters');
const templates = require('../services/videoStudio/templates');
const { buildScenes, hasDisclaimer } = require('../services/videoStudio/scenes');
const script = require('../services/videoStudio/script');
const { aiDraft } = require('../services/videoStudio/aiDraft');
const multer = require('multer');
const jobs = require('../services/videoStudio/jobs');
const audio = require('../services/videoStudio/audio');
const tts = require('../services/videoStudio/tts');
const audioUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 6 } });
const render = require('../services/videoStudio/render');
const usage = require('../services/videoStudio/usage');
const { sendMedia } = require('../services/videoStudio/media');
const store = require('../utils/fileStore');
const AuditLog = require('../models/AuditLog');
const { detectType } = require('../utils/fileSignature');
const txtUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024, files: 1, fields: 4 } });

const perAccount = (max, message) => rateLimit({ windowMs: 10 * 60 * 1000, max, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => String(req.user._id), message: { message } });
const limit = perAccount(Number(process.env.VIDEO_STUDIO_REQUESTS_PER_10_MIN) || 600, 'Too many requests. Please wait a moment.');
const draftLimit = perAccount(30, 'Too many drafts. Please try again in a few minutes.');
const renderLimit = perAccount(Number(process.env.VIDEO_STUDIO_RENDERS_PER_10_MIN) || 10, 'Too many video requests. Please try again in a few minutes.');
const frameLimit = perAccount(600, 'Too many previews. Please wait a moment.');
const createLimit = perAccount(40, 'Too many new videos. Please try again in a few minutes.');

router.use(requireAuth, requireRole('owner', 'agent', 'builder', 'service', 'admin'), requireApproved, limit);

const KINDS = ['property', 'bankAuction'];
const LANGS = ['ta', 'en', 'ta-en'];
const ASPECTS = ['9:16', '16:9', '1:1'];
const oid = (v) => mongoose.isValidObjectId(v);
const notFound = () => new HttpError(404, 'Not found');

const { settings } = usage;

const sceneInput = z.object({
  id: z.string().min(1).max(40),
  kind: z.string().max(30).optional(),
  title: z.string().max(120).optional(),
  duration: z.number().min(1.5).max(30),
  image: z.string().max(500).nullable().optional(),
  voiceAsset: z.string().length(24).nullable().optional(),
  displayText: z.string().max(400).optional(),
  narration: z.string().max(1200).optional(),
  transition: z.enum(['cut', 'fade', 'slide', 'zoom', 'wipe', 'dissolve']).optional(),
  textAnim: z.enum(['none', 'fade', 'rise', 'typewriter', 'slide', 'pop']).optional(),
  imageAnim: z.enum(['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'pan-up']).optional(),
}).strict();

const view = (p, facts) => ({ ...p, id: String(p._id), _id: undefined, __v: undefined, facts: facts || undefined });

/** Loads a project the caller owns, and the facts for its listing (null when the listing is gone or no longer theirs). */
async function mine(req) {
  if (!oid(req.params.id)) throw notFound();
  const p = await StudioProject.findOne({ _id: req.params.id, owner: req.user._id });
  if (!p) throw notFound();
  return p;
}

/** The scenes may only show pictures that belong to the listing, so nobody can point a render at another file. */
const checkImages = (scenes, facts) => {
  const allowed = new Set(facts.images);
  for (const s of scenes) if (s.image && !allowed.has(s.image)) throw new HttpError(400, 'A scene uses a picture that is not on this listing.');
};

// What the account may still do: videos left, AI voice, formats.
router.get('/usage', asyncHandler(async (req, res) => res.json({ data: await usage.summary(req.user) })));

router.get('/properties', asyncHandler(async (req, res) => {
  const kind = KINDS.includes(req.query.kind) ? req.query.kind : undefined;
  res.json({ data: await adapters.listMine(req.user, { q: String(req.query.q || ''), kind }) });
}));

router.get('/facts/:kind/:id', asyncHandler(async (req, res) => {
  if (!KINDS.includes(req.params.kind)) throw notFound();
  const facts = await adapters.factsFor(req.params.kind, req.params.id, req.user);
  if (!facts) throw notFound();
  res.json({ data: facts });
}));

router.get('/templates', asyncHandler(async (req, res) => {
  const facts = KINDS.includes(req.query.kind) && req.query.id ? await adapters.factsFor(req.query.kind, req.query.id, req.user) : null;
  if (req.query.id && !facts) throw notFound();
  const s = await settings();
  const locked = req.user.role !== 'admin' && !(await usage.planOf(req.user._id)).length ? new Set(s.premiumTemplates) : new Set();
  res.json({ data: templates.catalogue(facts, s.disabledTemplates).map((x) => ({ ...x, needsPlan: locked.has(x.key) })) });
}));

const createBody = z.object({
  kind: z.enum(KINDS), id: z.string(), template: z.string().max(40), language: z.enum(LANGS).default('en'), aspect: z.enum(ASPECTS).optional(),
});

router.post('/projects', createLimit, asyncHandler(async (req, res) => {
  const b = createBody.parse(req.body);
  const facts = await adapters.factsFor(b.kind, b.id, req.user);
  if (!facts) throw notFound();
  const tpl = templates.get(b.template);
  if (!tpl || (await settings()).disabledTemplates.includes(tpl.key)) throw new HttpError(400, 'This template is not available.');
  if (!templates.fits(tpl, facts)) throw new HttpError(400, 'This template does not suit this kind of listing.');
  const { allowedFormats } = await settings();
  const aspect = b.aspect || tpl.aspects.find((x) => allowedFormats.includes(x)) || tpl.aspects[0];
  if (!tpl.aspects.includes(aspect)) throw new HttpError(400, 'This template does not support that format.');
  await usage.assertAllowed(req.user, { template: tpl.key, aspect });
  const scenes = buildScenes(tpl.key, facts, b.language);
  if (!scenes.length) throw new HttpError(400, 'This listing has too little information for a video yet.');
  const p = await StudioProject.create({
    owner: req.user._id, subject: { kind: b.kind, id: b.id }, title: facts.title, template: tpl.key, language: b.language, aspect, scenes, factsHash: facts.hash,
  });
  res.status(201).json({ data: view(p.toObject(), facts) });
}));

router.get('/projects', asyncHandler(async (req, res) => {
  const f = { owner: req.user._id };
  if (req.query.status) f.status = String(req.query.status);
  const rows = await StudioProject.find(f).sort({ updatedAt: -1 }).limit(100).select('-scenes').lean();
  const done = await StudioVersion.find({ project: { $in: rows.map((r) => r._id) }, status: 'completed' }).sort({ number: -1 }).select('project number duration bytes createdAt').lean();
  const latest = new Map(); for (const v of done) if (!latest.has(String(v.project))) latest.set(String(v.project), v);
  const ref = (r) => (r.subject.kind === 'property' ? `RNI-P-${String(r.subject.id).slice(-6).toUpperCase()}` : `RNI-BA-${String(r.subject.id).slice(-6).toUpperCase()}`);
  // a finished video whose listing changed since is shown as outdated
  await Promise.all(rows.filter((r) => r.status === 'completed' && r.factsHash).map(async (r) => {
    const facts = await adapters.factsFor(r.subject.kind, r.subject.id, req.user);
    if (facts && facts.hash !== r.factsHash) r.status = 'outdated';
  }));
  res.json({ data: rows.map((r) => { const v = latest.get(String(r._id)); return { ...view(r), reference: ref(r), video: v ? { id: String(v._id), number: v.number, duration: v.duration, bytes: v.bytes, createdAt: v.createdAt } : null }; }) });
}));

/** Videos made from facts that have since changed are flagged; flagged ones that match again are cleared. */
const markOutdated = async (project, hash) => {
  await StudioVersion.updateMany({ project, factsHash: { $exists: true, $ne: hash } }, { outdated: true }, { timestamps: false });
  await StudioVersion.updateMany({ project, factsHash: hash, outdated: true }, { outdated: false }, { timestamps: false });
};

router.get('/projects/:id', asyncHandler(async (req, res) => {
  const p = await mine(req);
  const facts = await adapters.factsFor(p.subject.kind, p.subject.id, req.user);
  const o = p.toObject();
  // the facts changed since these scenes were made: the video may be out of date
  if (facts && o.factsHash && facts.hash !== o.factsHash && ['completed', 'preview_ready'].includes(o.status)) o.status = 'outdated';
  if (facts) await markOutdated(p._id, facts.hash);
  res.json({ data: view(o, facts) });
}));

const patchBody = z.object({
  title: z.string().max(160).optional(),
  language: z.enum(LANGS).optional(),
  aspect: z.enum(ASPECTS).optional(),
  scenes: z.array(sceneInput).min(1).max(30).optional(),
  voice: z.object({ mode: z.enum(['none', 'ai', 'own']), gender: z.enum(['male', 'female']), speed: z.number().min(0.7).max(1.3), volume: z.number().min(0).max(1), consent: z.boolean() }).partial().strict().optional(),
  music: z.object({ track: z.string().length(24).nullable(), volume: z.number().min(0).max(1), muted: z.boolean() }).partial().strict().optional(),
}).strict();

router.patch('/projects/:id', asyncHandler(async (req, res) => {
  const p = await mine(req);
  if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made. Wait for it to finish, or cancel it.');
  const b = patchBody.parse(req.body);
  const facts = await adapters.factsFor(p.subject.kind, p.subject.id, req.user);
  if (!facts) throw new HttpError(409, 'The listing for this video is no longer available.');
  const tpl = templates.get(p.template);
  if (b.aspect && !tpl.aspects.includes(b.aspect)) throw new HttpError(400, 'This template does not support that format.');
  if (b.scenes) {
    checkImages(b.scenes, facts);
    if (new Set(b.scenes.map((s) => s.id)).size !== b.scenes.length) throw new HttpError(400, 'Scene ids must be different.');
    p.scenes = b.scenes.map((s) => ({ ...s, image: s.image || undefined }));
    p.script.source = 'edited';
  }
  if (b.scenes) for (const sc of p.scenes) if (sc.voiceAsset && !(await StudioAsset.exists({ _id: sc.voiceAsset, owner: req.user._id, kind: 'voice' }))) sc.voiceAsset = undefined; // only your own recordings
  // only the settings that were sent are written, so two saves close together cannot undo each other
  if (b.voice) {
    for (const [k, v] of Object.entries(b.voice)) p.set(`voice.${k}`, v);
    if (p.voice.mode === 'ai' && !p.voice.gender) p.set('voice.gender', 'female');
  }
  if (b.music) {
    if (b.music.track && !(await StudioMusic.exists({ _id: b.music.track, active: true }))) throw new HttpError(400, 'That music track is not available.');
    for (const [k, v] of Object.entries(b.music)) p.set(`music.${k}`, k === 'track' && !v ? undefined : v);
  }
  for (const k of ['title', 'aspect']) if (b[k] !== undefined) p[k] = b[k];
  if (b.language && b.language !== p.language) { // the words are made again in the new language: ask first through `rebuild`
    p.language = b.language;
  }
  if (p.status === 'completed' || p.status === 'preview_ready') p.status = 'draft';
  await p.save();
  res.json({ data: view(p.toObject(), facts) });
}));

// Starts the timeline again from the template (and language) the project has.
router.post('/projects/:id/rebuild', asyncHandler(async (req, res) => {
  const p = await mine(req);
  if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made.');
  const b = z.object({ template: z.string().max(40).optional(), language: z.enum(LANGS).optional() }).parse(req.body || {});
  const facts = await adapters.factsFor(p.subject.kind, p.subject.id, req.user);
  if (!facts) throw new HttpError(409, 'The listing for this video is no longer available.');
  const tpl = templates.get(b.template || p.template);
  if (!tpl || (await settings()).disabledTemplates.includes(tpl.key) || !templates.fits(tpl, facts)) throw new HttpError(400, 'This template is not available for this listing.');
  await usage.assertAllowed(req.user, { template: tpl.key });
  const scenes = buildScenes(tpl.key, facts, b.language || p.language);
  if (!scenes.length) throw new HttpError(400, 'This listing has too little information for a video yet.');
  p.template = tpl.key; p.language = b.language || p.language; p.scenes = scenes; p.factsHash = facts.hash; p.script.source = 'draft';
  if (!tpl.aspects.includes(p.aspect)) p.aspect = tpl.aspects[0];
  p.status = 'draft';
  await p.save();
  res.json({ data: view(p.toObject(), facts) });
}));

// --- the script -----------------------------------------------------------
const loadFacts = async (req, p) => {
  const facts = await adapters.factsFor(p.subject.kind, p.subject.id, req.user);
  if (!facts) throw new HttpError(409, 'The listing for this video is no longer available.');
  return facts;
};
const editable = (p) => { if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made.'); };

// Checks a script against the listing. Saves nothing, changes nothing.
router.post('/projects/:id/script/check', asyncHandler(async (req, res) => {
  const p = await mine(req);
  const { text } = z.object({ text: z.string().min(1).max(script.MAX_SCRIPT) }).parse(req.body);
  res.json({ data: { issues: script.checkFacts(text, await loadFacts(req, p)), paragraphs: script.paragraphs(text).length } });
}));

// A text file's contents, for the editor to show. Saves nothing.
router.post('/projects/:id/script/file', draftLimit, txtUpload.single('file'), asyncHandler(async (req, res) => {
  await mine(req);
  if (!req.file) throw new HttpError(400, 'Choose a .txt file.');
  if (detectType(req.file.buffer)) throw new HttpError(400, 'Only plain text files (.txt) are accepted.');
  const r = script.decodeTxt(req.file.buffer);
  if (r.error) throw new HttpError(400, r.error);
  res.json({ data: { text: r.text } });
}));

// A draft: the AI's wording when it is on and matches the listing, else the plain one. Saves nothing.
router.post('/projects/:id/script/draft', draftLimit, asyncHandler(async (req, res) => {
  const p = await mine(req);
  const d = await aiDraft(p.scenes.map((s) => s.toObject()), await loadFacts(req, p), p.language);
  res.json({ data: d });
}));

// Keeps the user's script as written and lays it over the timeline. Conflicts are shown, and need `acknowledge`.
router.put('/projects/:id/script', asyncHandler(async (req, res) => {
  const p = await mine(req); editable(p);
  const b = z.object({ text: z.string().min(1).max(script.MAX_SCRIPT), source: z.enum(['uploaded', 'draft', 'edited']).default('uploaded'), acknowledge: z.boolean().optional() }).parse(req.body);
  const facts = await loadFacts(req, p);
  const issues = script.checkFacts(b.text, facts);
  if (issues.some((i) => i.level === 'conflict') && !b.acknowledge) return res.status(409).json({ message: 'The script disagrees with the listing. Fix it, or confirm that you want to keep it.', issues });
  p.scenes = script.applyScript(p.scenes.map((s) => s.toObject()), b.text, facts.images);
  p.script = { source: b.source, text: b.text };
  if (['completed', 'preview_ready'].includes(p.status)) p.status = 'draft';
  await p.save();
  res.json({ data: view(p.toObject(), facts), issues });
}));

router.delete('/projects/:id', asyncHandler(async (req, res) => {
  const p = await mine(req);
  if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made. Cancel it first.');
  const own = [p.voice?.asset, ...p.scenes.map((x) => x.voiceAsset)].filter(Boolean);
  for (const a of await StudioAsset.find({ _id: { $in: own }, owner: req.user._id, kind: 'voice' })) await audio.removeAsset(a);
  for (const v of await StudioVersion.find({ project: p._id })) { await jobs.removeFiles(v); await v.deleteOne(); }
  await p.deleteOne();
  await audit(req.user, 'video_studio_project_delete', `project ${p._id}`);
  res.json({ message: 'Deleted' });
}));

// A sample frame of a template, drawn on stand-in artwork and sample facts, so the picker can show each design.
const SAMPLE_FACTS = {
  property: { kind: 'property', reference: 'RNI-P-SAMPLE', title: 'Sea View Villa', location: 'Adyar, Chennai', purpose: 'sale', propertyType: 'villa', bhk: 4, price: 12500000, area: 2400, areaUnit: 'sqft', amenities: ['Pool', 'Gym', 'Lift'] },
  bankAuction: { kind: 'bankAuction', reference: 'SAMPLE/2027/01', title: 'Flat 4B, Adyar', bank: 'Sample Bank', branch: 'Adyar', notice: 'SAMPLE/2027/01', reservePrice: 4500000, emd: 450000, auctionAt: '2027-02-01T05:00:00Z', location: 'Adyar, Chennai', officialUrl: 'https://example.org/notice' },
};
const sampleCache = new Map();
router.get('/templates/:key/sample', frameLimit, asyncHandler(async (req, res) => {
  const tpl = templates.get(req.params.key); if (!tpl) throw notFound();
  const aspect = ASPECTS.includes(req.query.aspect) ? req.query.aspect : tpl.aspects[0];
  const lang = LANGS.includes(req.query.lang) ? req.query.lang : 'en';
  const kind = tpl.subjects.includes('property') ? 'property' : 'bankAuction';
  const key = `${tpl.key}|${aspect}|${lang}`;
  if (!sampleCache.has(key)) {
    const draw = require('../services/videoStudio/draw'); draw.registerFonts();
    const art = async (a, b) => { const cv = draw.createCanvas(1600, 1000); const x = cv.getContext('2d'); const g = x.createLinearGradient(0, 0, 1600, 1000); g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, 1600, 1000); x.fillStyle = 'rgba(255,255,255,.22)'; x.fillRect(180, 520, 520, 380); x.fillRect(900, 280, 420, 620); return draw.loadImage(await cv.encode('png')); };
    const images = new Map([['/sample-a', await art('#3b82f6', '#f59e0b')], ['/sample-b', await art('#10b981', '#1e3a8a')]]);
    const scenes = buildScenes(tpl.key, { ...SAMPLE_FACTS[kind], images: ['/sample-a', '/sample-b'] }, lang);
    const at = scenes.findIndex((sc) => sc.displayText && sc.image); const i = at < 0 ? 0 : at;
    const tl = draw.timeline(scenes);
    sampleCache.set(key, await render.framePng({ scenes, template: tpl.key, aspect, t: tl.starts[i] + 2.2, width: 480, images }));
  }
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=3600', 'X-Preview': 'sample' }).send(sampleCache.get(key));
}));

// --- previews, rendering, downloads ----------------------------------------------
const versionView = (v) => ({ id: String(v._id), project: String(v.project), number: v.number, status: v.status, progress: v.progress, attempts: v.attempts, aspect: v.aspect, template: v.template, language: v.language, voiceMode: v.voiceMode, duration: v.duration, bytes: v.bytes, error: v.error, outdated: !!v.outdated, createdAt: v.createdAt, updatedAt: v.updatedAt, ready: v.status === 'completed' });
const mineVersion = async (req) => {
  if (!oid(req.params.vid)) throw notFound();
  const v = await StudioVersion.findOne({ _id: req.params.vid, owner: req.user._id });
  if (!v) throw notFound();
  return v;
};
const audit = (user, action, reason) => AuditLog.create({ admin: user._id, targetUser: user._id, action, reason: String(reason).slice(0, 500) }).catch((e) => console.error('[video studio] audit failed:', e.message));

// One picture of the timeline, drawn by the same code that makes the final video. A draft preview, never the MP4.
router.post('/projects/:id/frame', frameLimit, asyncHandler(async (req, res) => {
  const p = await mine(req);
  const b = z.object({ scene: z.number().int().min(0).max(29).default(0), at: z.number().min(0).max(30).default(1.5), width: z.number().int().min(160).max(960).default(640), scenes: z.array(sceneInput).min(1).max(30).optional() }).strict().parse(req.body || {});
  const scenes = b.scenes || p.scenes.map((s) => s.toObject());
  if (b.scenes) checkImages(b.scenes, await loadFacts(req, p));
  const i = Math.min(b.scene, scenes.length - 1);
  const starts = scenes.reduce((a, s) => { a.push((a.length ? a[a.length - 1] + scenes[a.length - 1].duration : 0)); return a; }, []);
  const t = starts[i] + Math.min(b.at, scenes[i].duration - 0.01);
  const png = await render.framePng({ scenes: scenes.map((s) => ({ ...s, image: s.image || undefined })), template: p.template, aspect: p.aspect, t, width: b.width });
  res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store', 'X-Preview': 'draft' }).send(png);
}));

// Starts making the video. The same content twice is one job.
router.post('/projects/:id/render', renderLimit, asyncHandler(async (req, res) => {
  const p = await mine(req);
  const b = z.object({ force: z.boolean().optional(), acknowledge: z.boolean().optional() }).strict().parse(req.body || {});
  const facts = await loadFacts(req, p);
  if (!p.scenes.length) throw new HttpError(400, 'Add at least one scene.');
  if (p.scenes.some((s) => s.image && !facts.images.includes(s.image))) throw new HttpError(409, 'A picture used in the video is no longer on the listing. Replace it first.');
  if (facts.kind === 'bankAuction' && !hasDisclaimer(p.scenes)) throw new HttpError(400, 'An auction video must keep its disclaimer scene. Use “Reset to template layout” in the Scenes step to bring it back.');
  // the listing changed since the scenes were made, or a scene states something else: say so before making it
  const changed = !!p.factsHash && facts.hash !== p.factsHash;
  const issues = script.checkScenes(p.scenes.map((s) => s.toObject()), facts, p.template, p.language);
  if ((changed || issues.length) && !b.acknowledge) {
    const message = changed ? 'The listing changed after these scenes were made. Update the scenes, or confirm that they are still right.' : 'Some scene text disagrees with the listing. Fix it, or confirm that you want to keep it.';
    return res.status(409).json({ message, changed, issues });
  }
  if (changed) { p.factsHash = facts.hash; await p.save(); } // confirmed by the person
  if (changed || issues.length) await audit(req.user, 'video_studio_render_confirmed', `project ${p._id}: ${changed ? 'listing changed; ' : ''}${issues.map((i) => i.code).join(', ')}`);
  const { version, created } = await jobs.enqueue(p, { force: !!b.force });
  if (created) await audit(req.user, 'video_studio_render', `project ${p._id} version ${version.number}`);
  res.status(created ? 202 : 200).json({ data: versionView(version), created });
}));

router.get('/projects/:id/versions', asyncHandler(async (req, res) => {
  const p = await mine(req);
  const facts = await adapters.factsFor(p.subject.kind, p.subject.id, req.user);
  if (facts) await markOutdated(p._id, facts.hash);
  const rows = await StudioVersion.find({ project: p._id }).sort({ number: -1 }).limit(50).lean();
  res.json({ data: rows.map(versionView) });
}));

router.get('/versions/:vid', asyncHandler(async (req, res) => res.json({ data: versionView(await mineVersion(req)) })));

router.post('/versions/:vid/cancel', asyncHandler(async (req, res) => {
  const v = await mineVersion(req);
  if (!(await jobs.cancel(v))) throw new HttpError(409, 'This video is not being made.');
  res.json({ message: 'Cancelled' });
}));

router.post('/versions/:vid/retry', renderLimit, asyncHandler(async (req, res) => {
  const v = await mineVersion(req);
  if (!['failed', 'cancelled'].includes(v.status)) throw new HttpError(409, 'Only a video that failed or was cancelled can be tried again.');
  const p = await StudioProject.findOne({ _id: v.project, owner: req.user._id });
  if (!p) throw notFound();
  await usage.assertAllowed(req.user, { template: v.template, aspect: v.aspect, voiceMode: v.voiceMode });
  await jobs.requeue(v, req.user);
  res.json({ data: versionView(v) });
}));

router.delete('/versions/:vid', asyncHandler(async (req, res) => {
  const v = await mineVersion(req);
  if (['queued', 'processing'].includes(v.status)) throw new HttpError(409, 'This video is being made. Cancel it first.');
  await jobs.removeFiles(v); await v.deleteOne();
  await audit(req.user, 'video_studio_version_delete', `project ${v.project} version ${v.number}`);
  res.json({ message: 'Deleted' });
}));

// The finished file: private, owner only.
const sendOwn = (req, res, name, type, filename) => sendMedia(req, res, jobs.BUCKET, name, type, filename);
router.get('/versions/:vid/video', asyncHandler(async (req, res) => {
  const v = await mineVersion(req);
  if (v.status !== 'completed' || !v.file) throw new HttpError(409, 'This video is not finished yet.');
  const safe = String(v.snapshot?.scenes?.[0]?.displayText || 'video').replace(/[^\w]+/g, '-').slice(0, 40) || 'video';
  return sendOwn(req, res, v.file, 'video/mp4', req.query.download ? `rni-${safe}-v${v.number}.mp4` : null);
}));
router.get('/versions/:vid/thumb', asyncHandler(async (req, res) => {
  const v = await mineVersion(req);
  if (v.status !== 'completed' || !v.thumb) throw notFound();
  return sendOwn(req, res, v.thumb, 'image/png');
}));

// --- sound ----------------------------------------------------------------------
const soundLimit = perAccount(Number(process.env.VIDEO_STUDIO_SOUND_PER_10_MIN) || 30, 'Too many voice requests. Please try again in a few minutes.');
const MAX_RECORDINGS = 40;
const maxes = async () => { const st = await settings(); return { maxBytes: st.maxVoiceBytes || 10 * 1024 * 1024, maxSeconds: st.maxVoiceSeconds || 180 }; };

// What the voice provider can really do. The picker shows only this.
router.get('/voice/capabilities', asyncHandler(async (req, res) => res.json({ data: await tts.capabilities() })));

router.post('/voice/sample', soundLimit, asyncHandler(async (req, res) => {
  const b = z.object({ language: z.enum(['ta', 'en']), gender: z.enum(['male', 'female']), speed: z.number().min(0.7).max(1.3).default(1) }).strict().parse(req.body);
  if (!tts.provider()?.configured()) throw new HttpError(503, 'AI voice-over is not set up on this server.');
  const r = await audio.speech(req.user._id, { text: tts.SAMPLE[b.language], language: b.language }, { gender: b.gender, speed: b.speed });
  res.json({ data: { asset: String(r.asset._id), seconds: r.asset.duration } });
}));

// Your own recording. Whole video by default, or one scene with `scene`.
router.post('/projects/:id/voice', soundLimit, audioUpload.single('file'), asyncHandler(async (req, res) => {
  const p = await mine(req);
  if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made.');
  await usage.assertAllowed(req.user, { voiceMode: 'own' });
  if (req.body.consent !== 'true') throw new HttpError(400, 'Confirm that this is your own voice, or that you may use it, to continue.');
  if (!req.file) throw new HttpError(400, 'Choose a recording.');
  if (await StudioAsset.countDocuments({ owner: req.user._id, kind: 'voice' }) >= MAX_RECORDINGS) throw new HttpError(409, 'You have too many saved recordings. Remove some first.');
  const slot = req.body.scene ? p.scenes.find((x) => x.id === req.body.scene) : null;
  if (req.body.scene && !slot) throw new HttpError(400, 'That scene does not exist.');
  const info = await audio.checkRecording(req.file.buffer, await maxes());
  const a = await audio.saveAsset({ owner: req.user._id, kind: 'voice', buffer: req.file.buffer, ext: info.ext, mime: info.mime, duration: info.duration, consent: true });
  const oldId = slot ? slot.voiceAsset : p.voice.asset;
  if (slot) slot.voiceAsset = a._id; else p.voice.asset = a._id;
  p.voice.mode = 'own'; p.voice.consent = true;
  if (['completed', 'preview_ready'].includes(p.status)) p.status = 'draft';
  await p.save();
  if (oldId) { const old = await StudioAsset.findOne({ _id: oldId, owner: req.user._id, kind: 'voice' }); if (old) await audio.removeAsset(old); } // replacing removes the old one
  res.status(201).json({ data: { asset: String(a._id), seconds: a.duration, mime: a.mime, scene: slot?.id || null } });
}));

router.delete('/projects/:id/voice', asyncHandler(async (req, res) => {
  const p = await mine(req);
  if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made.');
  const slot = req.query.scene ? p.scenes.find((x) => x.id === req.query.scene) : null;
  const id = slot ? slot.voiceAsset : p.voice.asset;
  if (!id) throw notFound();
  const a = await StudioAsset.findOne({ _id: id, owner: req.user._id, kind: 'voice' });
  if (slot) slot.voiceAsset = undefined; else p.voice.asset = undefined;
  if (!p.voice.asset && !p.scenes.some((x) => x.voiceAsset) && p.voice.mode === 'own') p.voice.mode = 'none';
  await p.save();
  if (a) await audio.removeAsset(a);
  res.json({ message: 'Removed' });
}));

const clipView = (id, c) => ({ scene: id, asset: c.asset ? String(c.asset._id) : null, seconds: c.seconds });
/** Every clip with the second it starts, laid out the way the mix places it. */
const timed = (scenes, clips) => {
  const out = []; let t = 0;
  for (const sc of scenes) { let at = t + 0.2; for (const c of clips.byScene.get(sc.id) || []) { out.push({ ...clipView(sc.id, c), start: at }); at += (c.seconds || 0) + 0.25; } t += sc.duration; }
  if (clips.whole) out.push({ scene: null, asset: String(clips.whole.asset._id), seconds: clips.whole.seconds, start: 0 });
  return out;
};
const aiReady = async (p) => {
  if (p.voice.mode !== 'ai') throw new HttpError(400, 'Choose an AI voice first.');
  await usage.assertAllowed(null, { voiceMode: 'ai' });
  if (!p.voice.consent) throw new HttpError(400, 'Confirm that your script may be sent to the voice provider to make the narration.');
  const caps = await tts.capabilities();
  if (!caps.configured) throw new HttpError(503, 'AI voice-over is not set up on this server.');
  for (const l of tts.languagesNeeded(p)) if (!caps.languages[l]?.[p.voice.gender]) throw new HttpError(400, `The voice provider has no ${p.voice.gender} ${l === 'ta' ? 'Tamil' : 'English'} voice.`);
};

// Makes (or reuses) the narration for every scene, so it can be heard before rendering.
router.post('/projects/:id/narration', soundLimit, asyncHandler(async (req, res) => {
  const p = await mine(req); await aiReady(p);
  const clips = await audio.clipsFor(p, { generate: true });
  const scenes = p.scenes.map((x) => x.toObject());
  res.json({ data: { plan: audio.plan(scenes, clips), clips: timed(scenes, clips), characters: clips.characters } });
}));

// Where the speech does not fit its scene, without making anything.
router.get('/projects/:id/audio-plan', asyncHandler(async (req, res) => {
  const p = await mine(req);
  const clips = await audio.clipsFor(p, { generate: false });
  const scenes = p.scenes.map((x) => x.toObject());
  res.json({ data: { plan: audio.plan(scenes, clips), clips: timed(scenes, clips).filter((c) => c.asset), mode: p.voice.mode } });
}));

// Lengthens scenes so no line is cut off. Never shortens one.
router.post('/projects/:id/audio/fit', asyncHandler(async (req, res) => {
  const p = await mine(req);
  if (['queued', 'processing'].includes(p.status)) throw new HttpError(409, 'This video is being made.');
  const clips = await audio.clipsFor(p, { generate: false });
  if ([...clips.byScene.values()].some((l) => l.some((c) => c.seconds == null))) throw new HttpError(409, 'Make the narration first, so its length is known.');
  const fit = audio.fitScenes(p.scenes.map((x) => x.toObject()), clips);
  for (const ch of fit.changes) p.scenes.find((x) => x.id === ch.id).duration = ch.to;
  if (fit.changes.length) { if (['completed', 'preview_ready'].includes(p.status)) p.status = 'draft'; await p.save(); }
  res.json({ data: { changes: fit.changes, plan: audio.plan(p.scenes.map((x) => x.toObject()), clips) } });
}));

// Your own recordings and narration: private to you.
router.get('/assets/:aid/audio', asyncHandler(async (req, res) => {
  if (!oid(req.params.aid)) throw notFound();
  const a = await StudioAsset.findOne({ _id: req.params.aid, owner: req.user._id, kind: { $in: ['voice', 'narration'] } }).lean();
  if (!a) throw notFound();
  return sendOwn(req, res, a.file, a.mime || 'audio/mpeg');
}));

// The music library: tracks an administrator added, with their licence on record.
router.get('/music', asyncHandler(async (req, res) => {
  const rows = await StudioMusic.find({ active: true }).sort({ category: 1, title: 1 }).select('title category duration').lean();
  res.json({ data: rows.map((m) => ({ id: String(m._id), title: m.title, category: m.category, duration: m.duration })) });
}));
router.get('/music/:mid/audio', asyncHandler(async (req, res) => {
  if (!oid(req.params.mid)) throw notFound();
  const m = await StudioMusic.findOne({ _id: req.params.mid, active: true }).lean();
  if (!m) throw notFound();
  return sendOwn(req, res, m.file, m.mime || 'audio/mpeg');
}));

module.exports = router;
