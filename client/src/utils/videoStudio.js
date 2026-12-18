// Words and small helpers for the Video Studio screens. The server checks
// everything again; these only label things and answer before a request.
export const STATUS = {
  draft: ['Draft', 'badge-outline'], queued: ['Queued', 'badge-blue'], processing: ['Processing', 'badge-blue'], preview_ready: ['Preview ready', 'badge-amber'],
  completed: ['Completed', 'badge-green'], failed: ['Failed', 'badge-red'], cancelled: ['Cancelled', 'badge-outline'], outdated: ['Outdated', 'badge-amber'], removed: ['Removed', 'badge-red'],
};
export const LANGS = [['en', 'English', 'Narration and text in English'], ['ta', 'தமிழ்', 'Narration and text in Tamil'], ['ta-en', 'Tamil + English', 'Each line in Tamil, then English']];
export const LANG_LABEL = Object.fromEntries(LANGS.map(([k, v]) => [k, v]));
export const ASPECTS = {
  '9:16': { name: 'Vertical', size: '1080 × 1920', use: 'Reels · Shorts · WhatsApp Status' },
  '16:9': { name: 'Landscape', size: '1920 × 1080', use: 'YouTube · Website' },
  '1:1': { name: 'Square', size: '1080 × 1080', use: 'Social posts' },
};
export const MUSIC_CATEGORIES = {
  'luxury-cinematic': 'Luxury Cinematic', corporate: 'Corporate Professional', 'modern-lifestyle': 'Modern Lifestyle', 'elegant-piano': 'Elegant Piano',
  ambient: 'Ambient', energetic: 'Energetic Promotional', minimal: 'Minimal Background',
};
export const TRANSITIONS = [['cut', 'Cut'], ['fade', 'Fade'], ['dissolve', 'Dissolve'], ['slide', 'Slide'], ['zoom', 'Zoom'], ['wipe', 'Wipe']];
export const TEXT_ANIMS = [['none', 'None'], ['fade', 'Fade in'], ['rise', 'Rise'], ['slide', 'Slide in'], ['typewriter', 'Typewriter'], ['pop', 'Pop']];
export const IMAGE_ANIMS = [['none', 'Still'], ['zoom-in', 'Slow zoom in'], ['zoom-out', 'Slow zoom out'], ['pan-left', 'Pan left'], ['pan-right', 'Pan right'], ['pan-up', 'Pan up']];

export const seconds = (n) => { const v = Math.round(Number(n || 0)); return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`; };
export const bytes = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round((n || 0) / 1024)} KB`);
export const newSceneId = () => Math.random().toString(16).slice(2, 12);
export const when = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }) : '—');
export const total = (scenes) => scenes.reduce((n, s) => n + Number(s.duration || 0), 0);

/** Starts of each scene on the timeline. */
export const starts = (scenes) => { let t = 0; return scenes.map((s) => { const at = t; t += Number(s.duration || 0); return at; }); };

export const RECORDING_TYPES = '.mp3,.wav,.m4a,.aac,audio/mpeg,audio/wav,audio/mp4,audio/aac';
