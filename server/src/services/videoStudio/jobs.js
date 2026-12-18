// Rendering runs in the background, one video at a time by default. A version
// is the job: it is claimed with one conditional update, shows a heartbeat while
// it works, and goes back in the queue if the server dies mid-way. The same
// content asked for twice is one job, never two.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { StudioProject, StudioVersion, StudioSettings } = require('../../models/VideoStudio');
const store = require('../../utils/fileStore');
const render = require('./render');
const { notify } = require('../notify');
const { HttpError } = require('../../utils/helpers');
const audio = require('./audio');
const tts = require('./tts');
const usage = require('./usage');
const User = require('../../models/User');
const mongoose = require('mongoose');

const BUCKET = 'studio_media';
const MAX_ATTEMPTS = 3;
const STALE_MS = 2 * 60 * 1000;
let running = 0;
let timer = null;

const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 24);
const plainScene = (s) => ({ id: s.id, kind: s.kind, title: s.title, duration: s.duration, image: s.image || null, voiceAsset: s.voiceAsset ? String(s.voiceAsset) : null, displayText: s.displayText || '', narration: s.narration || '', transition: s.transition, textAnim: s.textAnim, imageAnim: s.imageAnim });
const limitOf = async () => Number((await StudioSettings.findOne({ key: 'studio' }).lean())?.concurrency) || 1;

/**
 * Queues a render of the project as it is now. Asking again for the same
 * content returns the same job (or, if it failed or was cancelled, queues it
 * again). `force` makes a new version of content that already rendered.
 */
/** The sound the project asks for must be possible now, so a render never starts on a promise it cannot keep. */
async function assertSound(project, snap) {
  const v = snap.voice;
  if (v.mode === 'ai') {
    if (!v.consent) throw new HttpError(400, 'Confirm that your script may be sent to the voice provider to make the narration.');
    const caps = await tts.capabilities();
    if (!caps.configured) throw new HttpError(503, 'AI voice-over is not set up on this server.');
    if (!v.gender) throw new HttpError(400, 'Choose a male or a female voice.');
    for (const l of tts.languagesNeeded(project)) if (!caps.languages[l]?.[v.gender]) throw new HttpError(400, `The voice provider has no ${v.gender} ${l === 'ta' ? 'Tamil' : 'English'} voice.`);
  }
  if (v.mode === 'own' && !v.asset && !snap.scenes.some((s) => s.voiceAsset)) throw new HttpError(400, 'Upload your recording first.');
  if (snap.music.track && !snap.music.muted && !(await audio.musicTrack(snap.music.track))) throw new HttpError(400, 'That music track is not available.');
}

async function enqueue(project, { force = false } = {}) {
  const snapshot = { scenes: project.scenes.map(plainScene), template: project.template, aspect: project.aspect, language: project.language, voice: { mode: project.voice?.mode || 'none', gender: project.voice?.gender || null, speed: project.voice?.speed || 1, volume: project.voice?.volume ?? 1, asset: project.voice?.asset ? String(project.voice.asset) : null, consent: !!project.voice?.consent }, music: { track: project.music?.track ? String(project.music.track) : null, volume: project.music?.volume ?? 0.25, muted: !!project.music?.muted } };
  await assertSound(project, snapshot);
  const total = snapshot.scenes.reduce((n, s) => n + s.duration, 0);
  if (total > render.MAX_SECONDS) throw new HttpError(400, `The video would be ${Math.round(total)} seconds. The longest is ${render.MAX_SECONDS}.`);
  let key = `${project._id}:${sha(snapshot)}`;
  const same = await StudioVersion.findOne({ key });
  if (same && ['queued', 'processing'].includes(same.status)) return { version: same, created: false };
  if (same && same.status === 'completed' && !force) return { version: same, created: false };
  if (same && same.status === 'removed' && !force) throw new HttpError(403, 'An administrator removed this video.');
  const user = await User.findById(project.owner).select('role').lean();
  const limits = await usage.assertAllowed(user, { template: project.template, aspect: project.aspect, voiceMode: snapshot.voice.mode });
  await assertRoom(user, project, limits, !same || same.status === 'completed' || same.status === 'removed');
  if (same && ['failed', 'cancelled'].includes(same.status)) {
    await requeue(same, user);
    return { version: same, created: false };
  }
  if (same) key = `${key}:${Date.now().toString(36)}`; // a deliberate new version of finished content
  const number = (project.latestVersion || 0) + 1;
  const _id = new mongoose.Types.ObjectId();
  await usage.charge(user, _id);
  let v;
  try {
    v = await StudioVersion.create({ _id, project: project._id, owner: project.owner, number, key, aspect: project.aspect, template: project.template, language: project.language, voiceMode: snapshot.voice.mode, factsHash: project.factsHash, snapshot });
  } catch (e) {
    await usage.refund(_id);
    if (e.code === 11000) return { version: await StudioVersion.findOne({ key }), created: false }; // asked twice at once
    throw e;
  }
  await StudioProject.updateOne({ _id: project._id }, { status: 'queued', latestVersion: number });
  setImmediate(pump);
  return { version: v, created: true };
}

/** How many times one video may be made again, and how many finished videos are kept. */
async function assertRoom(user, project, limits, isNew) {
  if (user?.role === 'admin') return;
  if (!isNew) return;
  if (await StudioVersion.countDocuments({ project: project._id, status: { $in: ['queued', 'processing', 'completed', 'removed'] } }) > limits.regenerationsPerProject) throw new HttpError(403, `This video has been made again ${limits.regenerationsPerProject} times, which is the limit.`);
  if (await StudioVersion.countDocuments({ owner: project.owner, status: { $in: ['queued', 'processing', 'completed'] } }) >= limits.maxStoredVideos) throw new HttpError(403, `You keep ${limits.maxStoredVideos} videos at most. Delete an old one first.`);
}

/** Puts a failed or cancelled version back in the queue. It is charged again: it was given back when it stopped. */
async function requeue(v, user) {
  await usage.charge(user, v._id);
  v.status = 'queued'; v.attempts = 0; v.progress = 0; v.error = undefined; await v.save();
  await StudioProject.updateOne({ _id: v.project, latestVersion: v.number }, { status: 'queued' });
  setImmediate(pump);
}

async function removeFiles(v) {
  if (v.file) await store.remove(BUCKET, v.file);
  if (v.thumb) await store.remove(BUCKET, v.thumb);
}

/** Deletes finished videos older than the retention period, when the administrator set one. */
async function expire(now = new Date()) {
  const { retentionDays } = await usage.settings();
  if (!retentionDays) return 0;
  const old = await StudioVersion.find({ status: 'completed', updatedAt: { $lt: new Date(now - retentionDays * 86400000) } }).limit(50);
  for (const v of old) { await removeFiles(v); await v.deleteOne(); }
  return old.length;
}

async function claimNext() {
  return StudioVersion.findOneAndUpdate({ status: 'queued' }, { $set: { status: 'processing', heartbeat: new Date(), progress: 0 }, $inc: { attempts: 1 } }, { sort: { createdAt: 1 }, new: true });
}

/** Starts as many queued jobs as the limit allows. Safe to call at any time. */
async function pump() {
  try {
    const limit = await limitOf();
    while (running < limit) {
      const v = await claimNext();
      if (!v) return;
      running += 1;
      runVersion(v).catch((e) => console.error('[video studio] job crashed:', e.message)).finally(() => { running -= 1; setImmediate(pump); });
    }
  } catch (e) { console.error('[video studio] pump:', e.message); }
}

async function runVersion(v) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rni-video-'));
  const out = path.join(dir, 'video.mp4');
  await StudioProject.updateOne({ _id: v.project }, { status: 'processing' });
  try {
    const scale = Number(process.env.VIDEO_STUDIO_SCALE) || 1;
    const snap = v.snapshot;
    let scenes = snap.scenes.map((s) => ({ ...s, image: s.image || undefined }));
    // sound: make or fetch the narration, give scenes the time it needs, mix with the music
    const clips = await audio.clipsFor({ owner: v.owner, scenes, voice: snap.voice, language: snap.language }, { generate: true });
    scenes = audio.fitScenes(scenes, clips).scenes;
    const total = scenes.reduce((n, s) => n + s.duration, 0);
    const track = snap.music.track && !snap.music.muted ? await audio.musicTrack(snap.music.track) : null;
    const mixed = await audio.mix({ placed: audio.placement(scenes, clips, snap.voice.volume), music: track ? { name: track.file, volume: snap.music.volume } : null, total, dir, loudness: snap.voice.mode === 'ai' });
    if (clips.characters) await StudioVersion.updateOne({ _id: v._id }, { provider: { tts: tts.provider()?.name, characters: clips.characters } });
    const result = await render.renderVideo({
      scenes, template: snap.template, aspect: snap.aspect, out, scale, audio: mixed || undefined,
      onProgress: (n) => StudioVersion.updateOne({ _id: v._id, status: 'processing' }, { progress: n, heartbeat: new Date() }),
      isCancelled: async () => (await StudioVersion.findById(v._id).select('status').lean())?.status === 'cancelled',
    });
    const fresh = await StudioVersion.findById(v._id).select('status').lean();
    if (fresh?.status === 'cancelled') return;
    const file = `v-${v._id}.mp4`; const thumb = `t-${v._id}.png`;
    await store.put(BUCKET, file, out, 'video/mp4');
    const png = await render.framePng({ scenes, template: snap.template, aspect: snap.aspect, t: Math.min(2, result.duration / 2), width: 480 });
    await store.put(BUCKET, thumb, png, 'image/png');
    const done = await StudioVersion.findOneAndUpdate({ _id: v._id, status: 'processing' }, { status: 'completed', progress: 100, file, thumb, bytes: result.bytes, duration: result.duration, error: undefined }, { new: true });
    if (!done) { await store.remove(BUCKET, file); await store.remove(BUCKET, thumb); return; } // cancelled while saving
    await StudioProject.updateOne({ _id: v.project, latestVersion: v.number }, { status: 'completed' });
    await notify({ user_id: v.owner, kind: 'video', title: 'Your video is ready', body: 'Open Video Studio to watch and download it.', link: `/dashboard/video-studio/${v.project}` }).catch(() => {});
  } catch (e) {
    if (e.cancelled) return;
    const permanent = v.attempts >= MAX_ATTEMPTS;
    await StudioVersion.updateOne({ _id: v._id, status: 'processing' }, { status: permanent ? 'failed' : 'queued', error: String(e.message).slice(0, 500), progress: 0 });
    if (permanent) {
      await usage.refund(v._id);
      await StudioProject.updateOne({ _id: v.project, latestVersion: v.number }, { status: 'failed' });
      await notify({ user_id: v.owner, kind: 'video', title: 'Your video could not be made', body: 'Open Video Studio to try again.', link: `/dashboard/video-studio/${v.project}` }).catch(() => {});
    }
    console.error(`[video studio] version ${v._id} attempt ${v.attempts}: ${e.message}`);
  } finally {
    fs.rm(dir, { recursive: true, force: true }, () => {});
  }
}

/** Jobs whose worker went quiet (server restarted) go back in the queue, or fail after the last attempt. */
async function releaseStuck(now = new Date()) {
  const stale = await StudioVersion.find({ status: 'processing', heartbeat: { $lt: new Date(now - STALE_MS) } }).lean();
  for (const v of stale) {
    const permanent = v.attempts >= MAX_ATTEMPTS;
    const r = await StudioVersion.updateOne({ _id: v._id, status: 'processing', heartbeat: v.heartbeat }, { status: permanent ? 'failed' : 'queued', error: 'The render stopped unexpectedly.' });
    if (r.modifiedCount && permanent) { await usage.refund(v._id); await StudioProject.updateOne({ _id: v.project, latestVersion: v.number }, { status: 'failed' }); }
  }
  return stale.length;
}

async function cancel(v) {
  const r = await StudioVersion.updateOne({ _id: v._id, status: { $in: ['queued', 'processing'] } }, { status: 'cancelled' });
  if (!r.modifiedCount) return false;
  await usage.refund(v._id);
  const last = await StudioVersion.findOne({ project: v.project, status: 'completed' }).lean();
  await StudioProject.updateOne({ _id: v.project, latestVersion: v.number }, { status: last ? 'completed' : 'cancelled' });
  return true;
}

function startScheduler() {
  if (timer) return;
  const tick = async () => { await releaseStuck().catch(() => {}); await expire().catch(() => {}); await pump(); };
  tick();
  timer = setInterval(tick, 60 * 1000); timer.unref();
}

module.exports = { enqueue, pump, runVersion, releaseStuck, cancel, startScheduler, requeue, removeFiles, expire, BUCKET, MAX_ATTEMPTS, plainScene };
