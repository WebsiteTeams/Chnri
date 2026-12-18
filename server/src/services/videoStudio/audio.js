// Sound for a video: checking an uploaded recording, making narration once and
// reusing it, fitting scene lengths so narration is never cut, and mixing
// narration with music (music ducks under the voice, fades in and out, never
// clips). FFmpeg always gets an argument list, never a shell; numbers in a
// filter come from this code, never from a user's text.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { pipeline } = require('stream/promises');
const { StudioAsset, StudioMusic } = require('../../models/VideoStudio');
const store = require('../../utils/fileStore');
const tts = require('./tts');
const usage = require('./usage');
const { FFMPEG } = require('./render');
const { HttpError } = require('../../utils/helpers');

const BUCKET = 'studio_media';
const FFPROBE = process.env.FFPROBE_PATH || require('ffprobe-static').path;
const PAD = 0.6; // seconds of calm after a line, before the scene ends
const GAP = 0.25; // between two spoken pieces in one scene

/** The kind of audio file these bytes are, by content and not by name. */
function detectAudio(b) {
  if (!b || b.length < 16) return null;
  if (b.subarray(0, 3).toString('latin1') === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0 && (b[1] & 0x06) !== 0)) {
    return (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) ? { mime: 'audio/aac', ext: 'aac' } : { mime: 'audio/mpeg', ext: 'mp3' };
  }
  if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WAVE') return { mime: 'audio/wav', ext: 'wav' };
  if (b.subarray(4, 8).toString('latin1') === 'ftyp' && ['M4A ', 'M4B ', 'mp42', 'isom', 'mp41', 'M4P '].includes(b.subarray(8, 12).toString('latin1'))) return { mime: 'audio/mp4', ext: 'm4a' };
  return null;
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rni-audio-'));
const rm = (d) => fs.rm(d, { recursive: true, force: true }, () => {});
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 4e6, windowsHide: true, timeout: 120000 }, (e, out, err) => (e ? reject(new Error(String(err || e.message).trim().split('\n').pop())) : resolve(out))));

/** What FFmpeg finds inside: it must be audio only, with a length. */
async function probe(buf, ext = 'bin') {
  const dir = tmpDir(); const f = path.join(dir, `in.${ext}`);
  try {
    fs.writeFileSync(f, buf);
    const j = JSON.parse(await run(FFPROBE, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]));
    const a = (j.streams || []).find((s) => s.codec_type === 'audio');
    const hasVideo = (j.streams || []).some((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
    const duration = Number(j.format?.duration);
    if (!a || hasVideo || !(duration > 0)) return null;
    return { duration, codec: a.codec_name };
  } catch { return null; } finally { rm(dir); }
}

/** A recording from a person: type by content, size, real audio, length. Returns what to store. */
async function checkRecording(buf, { maxBytes, maxSeconds }) {
  if (!buf?.length) throw new HttpError(400, 'The file is empty.');
  if (buf.length > maxBytes) throw new HttpError(400, `The recording is larger than ${Math.round(maxBytes / 1048576)} MB.`);
  const kind = detectAudio(buf);
  if (!kind) throw new HttpError(400, 'Use an MP3, WAV, M4A or AAC recording.');
  const info = await probe(buf, kind.ext);
  if (!info) throw new HttpError(400, 'This file is not a playable audio recording.');
  if (info.duration > maxSeconds) throw new HttpError(400, `The recording is longer than ${Math.round(maxSeconds / 60 * 10) / 10} minutes.`);
  return { ...kind, duration: info.duration };
}

async function saveAsset({ owner, kind, buffer, ext, mime, duration, consent = false, hash, provider }) {
  const a = await StudioAsset.create({ owner, kind, file: 'pending', mime, bytes: buffer.length, duration, consent, hash, provider });
  const file = `a-${a._id}.${ext}`;
  await store.put(BUCKET, file, buffer, mime);
  a.file = file; await a.save();
  return a;
}
async function removeAsset(a) { await store.remove(BUCKET, a.file); await a.deleteOne(); }

/** One piece of speech, made once per owner and wording, then reused. */
async function speech(owner, segment, voice) {
  const v = await tts.pickVoice(segment.language, voice.gender);
  if (!v) throw new HttpError(400, `The voice provider has no ${voice.gender} ${segment.language === 'ta' ? 'Tamil' : 'English'} voice.`);
  const hash = tts.hashOf(tts.provider().name, v.id, voice.speed, segment.text);
  const hit = await StudioAsset.findOne({ owner, kind: 'narration', hash });
  if (hit) return { asset: hit, created: false, characters: 0 };
  const undo = await usage.takeCharacters(owner, segment.text.length); // counted before anything is sent
  let r; let info;
  try {
    r = await tts.speak(segment, voice);
    info = await probe(r.audio, r.ext);
    if (!info) throw new HttpError(502, 'The voice provider returned something that is not audio.');
  } catch (e) { await undo(); throw e; }
  const asset = await saveAsset({ owner, kind: 'narration', buffer: r.audio, ext: r.ext, mime: r.mime, duration: info.duration, hash, provider: r.provider });
  return { asset, created: true, characters: segment.text.length };
}

/**
 * The spoken clips of a project: for each scene, what plays and for how long.
 * AI voice: made now (or taken from what was already made). Own voice: the
 * recordings the person assigned. Returns { byScene: Map(sceneId -> [{asset, seconds}]), whole, characters }.
 */
async function clipsFor(project, { generate = true } = {}) {
  const byScene = new Map(); let characters = 0; let whole = null;
  const v = project.voice || {};
  if (v.mode === 'ai') {
    for (const s of project.scenes) {
      const list = [];
      for (const seg of tts.segments(s.narration)) {
        if (generate) { const r = await speech(project.owner, seg, { gender: v.gender, speed: v.speed || 1 }); characters += r.characters; list.push({ asset: r.asset, seconds: r.asset.duration }); }
        else {
          const voice = await tts.pickVoice(seg.language, v.gender);
          const a = voice && tts.provider() && await StudioAsset.findOne({ owner: project.owner, kind: 'narration', hash: tts.hashOf(tts.provider().name, voice.id, v.speed || 1, seg.text) });
          list.push({ asset: a || null, seconds: a ? a.duration : null });
        }
      }
      if (list.length) byScene.set(s.id, list);
    }
  } else if (v.mode === 'own') {
    for (const s of project.scenes) if (s.voiceAsset) { const a = await StudioAsset.findOne({ _id: s.voiceAsset, owner: project.owner, kind: 'voice' }); if (a) byScene.set(s.id, [{ asset: a, seconds: a.duration }]); }
    if (v.asset) { const a = await StudioAsset.findOne({ _id: v.asset, owner: project.owner, kind: 'voice' }); if (a) whole = { asset: a, seconds: a.duration }; }
  }
  return { byScene, whole, characters };
}

const spokenSeconds = (list) => list.reduce((n, c, i) => n + (c.seconds || 0) + (i ? GAP : 0), 0);

/**
 * Scene lengths that let every line finish. A scene never gets shorter; it grows
 * to the speech plus a pause. A whole-video recording longer than the video
 * extends the last scene. Returns the new scenes and what changed.
 */
function fitScenes(scenes, clips) {
  const changes = [];
  const out = scenes.map((s) => {
    const list = clips.byScene.get(s.id); if (!list) return s;
    const need = Math.ceil((spokenSeconds(list) + PAD) * 10) / 10;
    if (need > s.duration + 0.05) { changes.push({ id: s.id, from: s.duration, to: Math.min(30, need) }); return { ...s, duration: Math.min(30, need) }; }
    return s;
  });
  if (clips.whole) {
    const total = out.reduce((n, s) => n + s.duration, 0); const need = clips.whole.seconds + PAD;
    if (need > total + 0.05) { const last = out.length - 1; const to = Math.min(30, out[last].duration + (need - total)); changes.push({ id: out[last].id, from: out[last].duration, to }); out[last] = { ...out[last], duration: to }; }
  }
  return { scenes: out, changes };
}

/** Per scene: how long the speech is, how long the scene is, and whether it would be cut. */
function plan(scenes, clips) {
  let t = 0;
  const rows = scenes.map((s) => {
    const list = clips.byScene.get(s.id); const speech = list ? spokenSeconds(list) : 0; const unknown = list ? list.some((c) => c.seconds == null) : false;
    const row = { id: s.id, start: t, duration: s.duration, speechSeconds: list ? Math.round(speech * 100) / 100 : 0, pending: unknown, overflow: !!list && !unknown && speech + PAD > s.duration + 0.05, suggested: list && !unknown ? Math.min(30, Math.ceil((speech + PAD) * 10) / 10) : s.duration };
    t += s.duration; return row;
  });
  const total = t; const w = clips.whole ? clips.whole.seconds : 0;
  return { scenes: rows, total, wholeVideoSeconds: w, wholeOverflow: w + PAD > total + 0.05 };
}

const fetchTo = async (name, dest) => { const f = await store.find(BUCKET, name); if (!f) throw new Error('A sound file is missing.'); await pipeline(store.openDownload(BUCKET, f), fs.createWriteStream(dest)); };

/**
 * Mixes the voice and the music into one file as long as the video.
 * `placed` is [{ name, start, gain }] (stored file names, start in seconds).
 */
async function mix({ placed, music, total, dir, loudness }) {
  if (!placed.length && !music) return null;
  const out = path.join(dir, 'mix.m4a'); const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  const chains = []; let n = 0; const voices = [];
  for (const c of placed) { const f = path.join(dir, `v${n}`); await fetchTo(c.name, f); args.push('-i', f); const ms = Math.round(c.start * 1000); chains.push(`[${n}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${c.gain.toFixed(3)},adelay=${ms}|${ms}[n${n}]`); voices.push(`[n${n}]`); n += 1; }
  const T = total.toFixed(3);
  if (voices.length) chains.push(`${voices.join('')}amix=inputs=${voices.length}:normalize=0:dropout_transition=0,apad=whole_dur=${T}[narr]`);
  if (music) {
    const f = path.join(dir, 'music'); await fetchTo(music.name, f); args.push('-stream_loop', '-1', '-i', f);
    const fadeOut = Math.max(0, total - 2).toFixed(3);
    chains.push(`[${n}:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=0:${T},asetpts=N/SR/TB,volume=${music.volume.toFixed(3)},afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOut}:d=2[mus]`);
    if (voices.length) {
      chains.push('[narr]asplit=2[nk][nm]');
      chains.push('[mus][nk]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=600:makeup=1[duck]'); // music drops while someone speaks
      chains.push('[duck][nm]amix=inputs=2:normalize=0[pre]');
    } else chains.push('[mus]anull[pre]');
  } else chains.push('[narr]anull[pre]');
  chains.push(`[pre]${loudness ? 'loudnorm=I=-16:TP=-1.5:LRA=11,' : ''}alimiter=limit=0.95:level=0,atrim=0:${T},apad=whole_dur=${T}[out]`);
  args.push('-filter_complex', chains.join(';'), '-map', '[out]', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', out);
  await new Promise((resolve, reject) => { const p = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true }); let e = ''; p.stderr.on('data', (d) => { e = (e + d).slice(-1500); }); p.on('error', reject); p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`Audio mixing failed: ${e.trim().split('\n').pop()}`)))); });
  return out;
}

/** Where each clip starts on the timeline, with its gain. */
function placement(scenes, clips, volume) {
  const placed = []; let t = 0;
  for (const s of scenes) {
    const list = clips.byScene.get(s.id) || []; let at = t + 0.2;
    for (const c of list) { if (c.asset) { placed.push({ name: c.asset.file, start: at, gain: volume }); at += c.seconds + GAP; } }
    t += s.duration;
  }
  if (clips.whole?.asset) placed.push({ name: clips.whole.asset.file, start: 0, gain: volume });
  return placed;
}

const musicTrack = (id) => StudioMusic.findOne({ _id: id, active: true }).lean();

module.exports = { BUCKET, PAD, detectAudio, probe, checkRecording, saveAsset, removeAsset, speech, clipsFor, fitScenes, plan, mix, placement, musicTrack, spokenSeconds };
