// Turns a timeline into pixels and an MP4. Frames are drawn by draw.js and
// piped to FFmpeg, which is always started with an argument list (never a
// shell) and only ever reads what this module gives it.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const store = require('../../utils/fileStore');
const templates = require('./templates');
const draw = require('./draw');
const { uploadedName } = require('./media');

const FFMPEG = process.env.FFMPEG_PATH || require('ffmpeg-static');
const DIMS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080] };
const FPS = Number(process.env.VIDEO_STUDIO_FPS) || 24;
const MAX_SECONDS = 180;

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const dims = (aspect, scale = 1) => { const d = DIMS[aspect]; if (!d) throw new Error('Unknown format'); return [even(d[0] * scale), even(d[1] * scale)]; };

/** A listing picture as a decoded image, or null when it cannot be read. */
async function loadPicture(url) {
  try {
    const name = uploadedName(url);
    if (!name) return null;
    let buf = await store.read(store.PUBLIC_IMAGES, name);
    if (!buf) { const f = path.join(__dirname, '..', '..', '..', 'uploads', name); if (fs.existsSync(f)) buf = fs.readFileSync(f); }
    return buf ? await draw.loadImage(buf) : null;
  } catch { return null; }
}
async function loadPictures(scenes) {
  draw.registerFonts();
  const map = new Map();
  for (const u of new Set(scenes.map((s) => s.image).filter(Boolean))) map.set(u, await loadPicture(u));
  return map;
}

const lookOf = (key) => { const t = templates.get(key); if (!t) throw new Error('Unknown template'); return t.look; };

/** One frame as a PNG. Used for the editor's preview and the thumbnail. */
async function framePng({ scenes, template, aspect, t, width, images }) {
  const [fw, fh] = dims(aspect); const scale = width ? width / fw : 1;
  const [W, H] = dims(aspect, scale);
  const canvas = draw.createCanvas(W, H);
  draw.drawFrame(canvas.getContext('2d'), W, H, lookOf(template), scenes, images || await loadPictures(scenes), t);
  return canvas.encode('png');
}

/**
 * Renders the whole video. Resolves with { bytes, duration }. `audio` is an
 * optional file already mixed to the right length; without it the video has a
 * silent track so every player treats it the same.
 */
async function renderVideo({ scenes, template, aspect, out, audio, scale = 1, fps = FPS, onProgress, isCancelled }) {
  const tl = draw.timeline(scenes);
  if (tl.total > MAX_SECONDS) throw new Error(`The video is longer than ${MAX_SECONDS} seconds.`);
  const [W, H] = dims(aspect, scale);
  const images = await loadPictures(scenes);
  const look = lookOf(template);
  const canvas = draw.createCanvas(W, H); const ctx = canvas.getContext('2d');
  const total = Math.round(tl.total * fps);
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(fps), '-i', 'pipe:0'];
  if (audio) args.push('-i', audio); else args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
  args.push('-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-t', tl.total.toFixed(3), out);
  const ff = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let err = ''; ff.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  const done = new Promise((resolve, reject) => { ff.on('error', reject); ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg stopped (${code}): ${err.trim().split('\n').pop() || 'no detail'}`)))); });
  done.catch(() => {}); // surfaced below; stops an unhandled-rejection if we throw first
  // if FFmpeg dies (no memory, full disk), writing to it errors: unheard, that would stop the whole server
  ff.stdin.on('error', () => {});
  let over = false; const ended = new Promise((resolve) => ff.once('close', () => { over = true; resolve(); }));
  try {
    for (let f = 0; f < total && !over && !ff.stdin.destroyed; f += 1) {
      if (isCancelled && f % 12 === 0 && await isCancelled()) throw Object.assign(new Error('Cancelled'), { cancelled: true });
      ctx.clearRect(0, 0, W, H);
      draw.drawFrame(ctx, W, H, look, scenes, images, Math.min(f / fps, tl.total - 0.001), tl);
      const raw = canvas.data(); // RGBA
      if (!ff.stdin.write(raw)) await Promise.race([new Promise((r) => ff.stdin.once('drain', r)), ended]);
      if (onProgress && f % 12 === 0) await onProgress(Math.min(95, Math.round((f / total) * 95)));
    }
    if (!over && !ff.stdin.destroyed) ff.stdin.end();
    await done; // rejects with FFmpeg's own last line when it failed
  } catch (e) { ff.kill('SIGKILL'); throw e; }
  return { bytes: fs.statSync(out).size, duration: tl.total };
}

module.exports = { renderVideo, framePng, loadPictures, dims, DIMS, FPS, MAX_SECONDS, FFMPEG };
