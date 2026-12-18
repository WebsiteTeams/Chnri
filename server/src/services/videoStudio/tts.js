// Text-to-speech behind one small interface. A provider says which voices it
// really has; nothing here assumes a language or a gender exists. Credentials
// come from the environment only and are never returned by any route.
const crypto = require('crypto');
const { HttpError } = require('../../utils/helpers');

const LANG_CODES = { ta: ['ta-IN'], en: ['en-IN', 'en-GB', 'en-US'] };
const RANK = [/Chirp3-HD/i, /Neural2/i, /Wavenet/i, /Standard/i];
const SAMPLE = { ta: 'வணக்கம், இது RNI Real Estate இன் குரல் மாதிரி.', en: 'Hello, this is a sample of the RNI Real Estate voice-over.' };
const hasTamil = (t) => /[஀-௿]/.test(t);

function wav(seconds, rate = 22050) {
  const n = Math.max(1, Math.round(seconds * rate)); const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 220 * i) / rate) * 6000 * Math.min(1, i / 400, (n - i) / 400)), 44 + i * 2);
  return b;
}

const mock = {
  name: 'mock', configured: () => true,
  async voices() { return ['ta-IN', 'en-IN'].flatMap((l) => ['MALE', 'FEMALE'].map((g) => ({ id: `mock-${l}-${g}`, lang: l, gender: g.toLowerCase() }))); },
  async synthesize({ text, speed }) { return { audio: wav(Math.max(0.6, text.length * 0.06) / (speed || 1)), mime: 'audio/wav', ext: 'wav' }; },
};

const google = {
  name: 'google', configured: () => !!process.env.GOOGLE_TTS_API_KEY,
  async call(path, init) {
    const r = await fetch(`https://texttospeech.googleapis.com/v1/${path}`, { ...init, headers: { 'X-Goog-Api-Key': process.env.GOOGLE_TTS_API_KEY, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new HttpError(502, `The voice provider refused the request (${r.status}).`);
    return r.json();
  },
  async voices() {
    const out = [];
    for (const code of ['ta-IN', 'en-IN', 'en-GB', 'en-US']) {
      const j = await this.call(`voices?languageCode=${code}`);
      for (const v of j.voices || []) if (v.languageCodes?.includes(code)) out.push({ id: v.name, lang: code, gender: String(v.ssmlGender).toLowerCase() });
    }
    return out;
  },
  async synthesize({ text, voiceId, lang, speed }) {
    const j = await this.call('text:synthesize', { method: 'POST', body: JSON.stringify({ input: { text }, voice: { languageCode: lang, name: voiceId }, audioConfig: { audioEncoding: 'MP3', speakingRate: speed || 1 } }) });
    if (!j.audioContent) throw new HttpError(502, 'The voice provider returned no audio.');
    return { audio: Buffer.from(j.audioContent, 'base64'), mime: 'audio/mpeg', ext: 'mp3' };
  },
};

const PROVIDERS = { google, mock };
const provider = () => PROVIDERS[String(process.env.TTS_PROVIDER || '').toLowerCase()] || null;

let cache = { at: 0, name: '', voices: [] };
async function voiceList() {
  const p = provider(); if (!p || !p.configured()) return [];
  if (cache.name === p.name && Date.now() - cache.at < 3600e3) return cache.voices;
  const voices = await p.voices(); cache = { at: Date.now(), name: p.name, voices };
  return voices;
}
const resetCache = () => { cache = { at: 0, name: '', voices: [] }; };

/** The best real voice for a language and gender, or null when the provider has none. */
async function pickVoice(language, gender) {
  const all = await voiceList();
  for (const code of LANG_CODES[language] || []) {
    const mine = all.filter((v) => v.lang === code && v.gender === gender);
    if (mine.length) { mine.sort((a, b) => (RANK.findIndex((r) => r.test(a.id)) + 100) % 100 - (RANK.findIndex((r) => r.test(b.id)) + 100) % 100 || a.id.localeCompare(b.id)); return { ...mine[0], language }; }
  }
  return null;
}

/** What the picker may offer: only what the provider really has. */
async function capabilities() {
  const p = provider();
  if (!p || !p.configured()) return { provider: p?.name || null, configured: false, languages: { ta: { male: false, female: false }, en: { male: false, female: false } } };
  const languages = {};
  for (const l of ['ta', 'en']) languages[l] = { male: !!(await pickVoice(l, 'male')), female: !!(await pickVoice(l, 'female')) };
  return { provider: p.name, configured: true, languages };
}

/** The languages a project's narration needs, from its own text. */
const languagesNeeded = (project) => (project.language === 'ta' ? ['ta'] : project.language === 'en' ? ['en'] : ['ta', 'en']);

/** Splits a scene's narration into the pieces to speak, each with its language. */
const segments = (narration) => String(narration || '').split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).map((text) => ({ text, language: hasTamil(text) ? 'ta' : 'en' }));

const hashOf = (...parts) => crypto.createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40);

async function speak(segment, { gender, speed }) {
  const p = provider(); if (!p || !p.configured()) throw new HttpError(503, 'AI voice-over is not set up on this server.');
  const v = await pickVoice(segment.language, gender);
  if (!v) throw new HttpError(400, `The voice provider has no ${gender} ${segment.language === 'ta' ? 'Tamil' : 'English'} voice.`);
  const r = await p.synthesize({ text: segment.text, voiceId: v.id, lang: v.lang, speed });
  return { ...r, voiceId: v.id, provider: p.name };
}

module.exports = { PROVIDERS, provider, capabilities, pickVoice, languagesNeeded, segments, speak, hashOf, resetCache, SAMPLE, wav };
