// Draws one frame of a video. The same function makes the editor's preview
// pictures and the frames of the final render, so what you see is what you get.
// Ten layouts, one per template: they differ in composition, type and motion,
// not only colour.
const path = require('path');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');

const FONT_DIR = path.join(__dirname, '..', '..', '..', 'assets', 'fonts');
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  for (const [file, name] of [['NotoSans-Regular.ttf', 'RNI Sans'], ['NotoSans-Bold.ttf', 'RNI Sans Bold'], ['NotoSerif-Bold.ttf', 'RNI Serif'], ['NotoSansTamil-Regular.ttf', 'RNI Tamil'], ['NotoSansTamil-Bold.ttf', 'RNI Tamil Bold']]) GlobalFonts.registerFromPath(path.join(FONT_DIR, file), name);
  fontsReady = true;
}
const FONTS = {
  regular: '"RNI Sans","RNI Tamil"', bold: '"RNI Sans Bold","RNI Tamil Bold"', serif: '"RNI Serif","RNI Tamil Bold"',
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (x) => 1 - (1 - clamp(x)) ** 3;
const TRANSITION_SECONDS = 0.6;

/** Start time of every scene, and the whole length. */
function timeline(scenes) {
  let t = 0;
  const starts = scenes.map((s) => { const at = t; t += s.duration; return at; });
  return { starts, total: t };
}

// --- text -----------------------------------------------------------------
const graphemes = (x) => [...new Intl.Segmenter().segment(x)].map((g) => g.segment);
/** A word wider than the box (a web address) is cut after / ? & = . _ - where possible, else between letters. */
function breakWord(ctx, word, maxW) {
  const out = []; let cur = '';
  for (const part of word.split(/(?<=[/?&=._-])/)) {
    for (const unit of ctx.measureText(part).width > maxW ? graphemes(part) : [part]) {
      if (cur && ctx.measureText(cur + unit).width > maxW) { out.push(cur); cur = unit; } else cur += unit;
    }
  }
  if (cur) out.push(cur);
  return out;
}
function wrap(ctx, str, maxW) {
  const out = [];
  for (const para of String(str).split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(word).width > maxW) {
        if (line) out.push(line);
        const pieces = breakWord(ctx, word, maxW); line = pieces.pop(); out.push(...pieces);
      } else if (line && ctx.measureText(test).width > maxW) { out.push(line); line = word; } else line = test;
    }
    out.push(line);
  }
  return out;
}

/** The motion a line of text has at this moment: opacity, offset, scale and how much is shown. */
function motion(c, delay = 0) {
  const a = ease((c.local - 0.2 - delay) / 0.7);
  const kind = c.scene.textAnim || 'fade';
  const m = { alpha: a, dx: 0, dy: 0, scale: 1, reveal: 1 };
  if (kind === 'none') m.alpha = 1;
  if (kind === 'rise') m.dy = (1 - a) * 46 * c.s;
  if (kind === 'slide') m.dx = (1 - a) * -90 * c.s;
  if (kind === 'pop') m.scale = 0.82 + 0.18 * a;
  if (kind === 'typewriter') { m.alpha = a > 0 ? 1 : 0; m.reveal = clamp((c.local - 0.2 - delay) / 1.6); }
  return m;
}

/** Draws wrapped text; returns the y below it. y is the top of the block. */
function text(c, str, x, y, maxW, o = {}) {
  const { ctx, s } = c;
  if (!str) return y;
  const size = (o.size || 44) * s; const lh = size * (o.lh || 1.28);
  ctx.save();
  ctx.font = `${size}px ${FONTS[o.font || 'bold']}`;
  ctx.textBaseline = 'top'; ctx.textAlign = o.align || 'left';
  let shown = o.upper ? String(str).toUpperCase() : String(str);
  const m = motion(c, o.delay || 0);
  if (m.reveal < 1) shown = shown.slice(0, Math.ceil(shown.length * m.reveal));
  let lines = wrap(ctx, shown, maxW);
  if (o.maxLines && lines.length > o.maxLines) { lines = lines.slice(0, o.maxLines); lines[lines.length - 1] = `${lines[lines.length - 1].replace(/\s+\S*$/, '')}…`; }
  const h = lines.length * lh;
  const ax = o.align === 'center' ? x + maxW / 2 : o.align === 'right' ? x + maxW : x;
  ctx.globalAlpha = clamp(m.alpha) * (o.alpha ?? 1);
  ctx.translate(ax + m.dx, y + m.dy + h / 2); ctx.scale(m.scale, m.scale); ctx.translate(-ax, -(y + h / 2));
  if (o.shadow) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 14 * s; ctx.shadowOffsetY = 3 * s; }
  ctx.fillStyle = o.color || c.pal.ink;
  lines.forEach((l, i) => ctx.fillText(l, ax, y + i * lh));
  ctx.restore();
  return y + h;
}
const measure = (c, str, size, font, maxW) => { c.ctx.save(); c.ctx.font = `${size * c.s}px ${FONTS[font]}`; const n = wrap(c.ctx, str, maxW).length; c.ctx.restore(); return n * size * c.s * 1.28; };

// --- pictures ---------------------------------------------------------------
/** A picture covering a box, never stretched, moving a little (Ken Burns). */
function photo(c, x, y, w, h, o = {}) {
  const { ctx } = c; const img = c.img;
  ctx.save();
  if (o.radius) { ctx.beginPath(); ctx.roundRect(x, y, w, h, o.radius * c.s); ctx.clip(); } else { ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); }
  if (!img) {
    const g = ctx.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, c.pal.accent); g.addColorStop(1, c.pal.bg);
    ctx.globalAlpha = 0.35; ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
  } else {
    const p = clamp(c.local / c.scene.duration);
    const kind = c.scene.imageAnim || 'zoom-in';
    let k = 1.0; let ox = 0; let oy = 0;
    if (kind === 'zoom-in') k = 1.04 + 0.1 * p;
    else if (kind === 'zoom-out') k = 1.14 - 0.1 * p;
    else { k = 1.12; const d = (p - 0.5) * 0.06; if (kind === 'pan-left') ox = -d; if (kind === 'pan-right') ox = d; if (kind === 'pan-up') oy = -d; }
    const base = Math.max(w / img.width, h / img.height) * k;
    const dw = img.width * base; const dh = img.height * base;
    ctx.drawImage(img, x + (w - dw) / 2 + ox * w, y + (h - dh) / 2 + oy * h, dw, dh);
  }
  ctx.restore();
}
const fade = (c, x, y, w, h, stops, dir = 'v') => {
  const g = dir === 'v' ? c.ctx.createLinearGradient(0, y, 0, y + h) : c.ctx.createLinearGradient(x, 0, x + w, 0);
  for (const [at, col] of stops) g.addColorStop(at, col);
  c.ctx.fillStyle = g; c.ctx.fillRect(x, y, w, h);
};
const rect = (c, x, y, w, h, color, alpha = 1, r = 0) => { c.ctx.save(); c.ctx.globalAlpha = alpha; c.ctx.fillStyle = color; if (r) { c.ctx.beginPath(); c.ctx.roundRect(x, y, w, h, r * c.s); c.ctx.fill(); } else c.ctx.fillRect(x, y, w, h); c.ctx.restore(); };
const lines = (scene) => String(scene.displayText || '').split('\n').filter(Boolean);
const brandMark = (c, x, y, color, size = 26, align = 'left') => text({ ...c, local: 99 }, 'RNI Real Estate', x, y, 600 * c.s, { size, font: 'bold', color, align, alpha: 0.9 });
const isEnd = (c) => c.scene.kind === 'closing';

/** The closing card is the same idea in every template: the brand, large. */
function closing(c) {
  const { W, H, s, pal } = c;
  rect(c, 0, 0, W, H, pal.bg);
  const cx = W / 2;
  c.ctx.save(); c.ctx.globalAlpha = ease((c.local - 0.1) / 0.6);
  c.ctx.fillStyle = pal.accent; c.ctx.beginPath(); c.ctx.roundRect(cx - 70 * s, H * 0.36, 140 * s, 140 * s, 28 * s); c.ctx.fill();
  c.ctx.restore();
  text({ ...c, local: c.local + 0.2 }, 'RNI', cx - 200 * s, H * 0.36 + 28 * s, 400 * s, { size: 74, color: pal.bg, align: 'center', font: 'bold' });
  text(c, 'Real Estate', cx - 400 * s, H * 0.36 + 190 * s, 800 * s, { size: 52, align: 'center', font: 'bold', delay: 0.15 });
  text(c, 'rnirealestate.com', cx - 400 * s, H * 0.36 + 270 * s, 800 * s, { size: 30, align: 'center', font: 'regular', alpha: 0.75, delay: 0.3 });
}

// --- the ten layouts ----------------------------------------------------------
const LAYOUTS = {
  // 1 Luxury Estate: full photo, gold hairline frame, serif title low on the left
  'lower-third'(c) {
    const { W, H, s, pal, safe } = c; const L = lines(c.scene);
    photo(c, 0, 0, W, H); fade(c, 0, H * 0.35, W, H * 0.65, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.82)']]);
    c.ctx.strokeStyle = pal.accent; c.ctx.lineWidth = 2 * s; c.ctx.strokeRect(28 * s, 28 * s, W - 56 * s, H - 56 * s);
    const w = W - safe.x * 2; let y = H - safe.bottom - measure(c, L[0] || '', 54, 'serif', w) - (L.length > 1 ? 70 * s : 0);
    if (c.scene.title) { text(c, c.scene.title.toUpperCase(), safe.x, y - 44 * s, w, { size: 22, color: pal.accent, font: 'bold' }); }
    rect(c, safe.x, y - 12 * s, 90 * s * ease((c.local - 0.1) / 0.6), 3 * s, pal.accent);
    y = text(c, L[0], safe.x, y, w, { size: 54, font: 'serif', shadow: true, maxLines: 3 });
    for (const [i, l] of L.slice(1).entries()) y = text(c, l, safe.x, y + 10 * s, w, { size: 30, font: 'regular', delay: 0.15 * (i + 1), alpha: 0.9 });
  },
  // 2 Modern Living: split panel and photo, accent chips
  split(c) {
    const { W, H, s, pal, safe, portrait } = c; const L = lines(c.scene);
    rect(c, 0, 0, W, H, pal.bg);
    const px = portrait ? 0 : W * 0.46; const py = portrait ? H * 0.5 : 0;
    photo(c, px, 0, portrait ? W : W - px, portrait ? H * 0.52 : H);
    const bx = portrait ? safe.x : safe.x; const by = portrait ? H * 0.56 : H * 0.2; const bw = (portrait ? W : W * 0.46) - safe.x * 2;
    rect(c, bx, by - 30 * s, 64 * s, 8 * s, pal.accent, 1, 4);
    let y = text(c, (c.scene.title || '').toUpperCase(), bx, by, bw, { size: 22, color: pal.accent, font: 'bold' });
    y = text(c, L[0], bx, y + 18 * s, bw, { size: 46, color: pal.ink, font: 'bold', maxLines: 4 });
    for (const [i, l] of L.slice(1).entries()) {
      rect(c, bx, y + 18 * s, Math.min(bw, 30 * s + l.length * 15 * s), 54 * s, pal.accent, 0.14 * ease((c.local - 0.4 - i * 0.12) / 0.4), 27);
      y = text(c, l, bx + 20 * s, y + 28 * s, bw - 40 * s, { size: 26, color: pal.accent, font: 'bold', delay: 0.3 + i * 0.12 }) + 12 * s;
    }
    brandMark(c, bx, H - safe.bottom, pal.ink, 22);
  },
  // 3 Elegant Minimal: white, matted photo, tiny caption underneath
  'caption-below'(c) {
    const { W, H, s, pal, safe, portrait } = c; const L = lines(c.scene);
    rect(c, 0, 0, W, H, pal.bg);
    const m = (portrait ? 70 : 110) * s; const ph = H * (portrait ? 0.6 : 0.68);
    photo(c, m, m, W - m * 2, ph);
    const y0 = m + ph + 44 * s; const w = W - m * 2;
    let y = text(c, L[0], m, y0, w, { size: 36, font: 'regular', color: pal.ink, maxLines: 2 });
    for (const [i, l] of L.slice(1).entries()) y = text(c, l, m, y + 8 * s, w, { size: 22, font: 'regular', color: pal.accent, delay: 0.2 * (i + 1) });
    rect(c, m, H - m + 6 * s, 40 * s, 2 * s, pal.ink, 0.5);
    brandMark(c, m + 60 * s, H - m - 6 * s, pal.accent, 18);
  },
  // 4 Corporate Commercial: full photo, solid side bar, information card
  'info-cards'(c) {
    const { W, H, s, pal, safe, portrait } = c; const L = lines(c.scene);
    photo(c, 0, 0, W, H); rect(c, 0, 0, W, H, '#000', 0.25);
    rect(c, 0, 0, 22 * s, H, pal.accent);
    const cw = portrait ? W - safe.x * 2 : W * 0.5; const cx = portrait ? safe.x : safe.x + 20 * s;
    const ch = 90 * s + Math.min(L.length, 4) * 70 * s + measure(c, L[0] || '', 44, 'bold', cw - 60 * s) * 0.6;
    const cy = H - safe.bottom - ch; const slide = (1 - ease((c.local - 0.1) / 0.6)) * 80 * s;
    rect(c, cx - slide, cy, cw, ch, pal.bg, 0.94, 10); rect(c, cx - slide, cy, cw, 8 * s, pal.accent, 1);
    let y = text(c, (c.scene.title || '').toUpperCase(), cx + 30 * s, cy + 30 * s, cw - 60 * s, { size: 20, color: pal.accent, font: 'bold' });
    y = text(c, L[0], cx + 30 * s, y + 10 * s, cw - 60 * s, { size: 40, font: 'bold', maxLines: 3 });
    for (const [i, l] of L.slice(1, 5).entries()) { rect(c, cx + 30 * s, y + 12 * s, cw - 60 * s, 1.5 * s, '#fff', 0.2); y = text(c, l, cx + 30 * s, y + 20 * s, cw - 60 * s, { size: 26, font: 'regular', delay: 0.15 * (i + 1) }); }
  },
  // 5 Social Reel: huge uppercase headline on a highlight bar, centred low
  'full-bleed-headline'(c) {
    const { W, H, s, pal, safe } = c; const L = lines(c.scene);
    photo(c, 0, 0, W, H); fade(c, 0, H * 0.45, W, H * 0.55, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.7)']]);
    rect(c, safe.x, safe.top, 150 * s, 46 * s, '#000', 0.55, 23); text({ ...c, local: 99 }, 'RNI', safe.x + 30 * s, safe.top + 6 * s, 100 * s, { size: 28, font: 'bold' });
    if (!L[0]) return; // a picture-only scene
    const w = W - safe.x * 2; const size = c.portrait ? 84 : 70;
    const h = measure(c, L[0] || '', size, 'bold', w - 50 * s);
    const y = H - safe.bottom - h - (L.length > 1 ? 90 * s : 0);
    rect(c, safe.x - 10 * s, y - 14 * s, w + 20 * s, h + 28 * s, pal.accent, 0.95 * ease((c.local - 0.05) / 0.3), 14);
    let by = text(c, L[0], safe.x + 25 * s, y, w - 50 * s, { size, upper: true, font: 'bold', color: '#fff', maxLines: 3 });
    for (const [i, l] of L.slice(1).entries()) by = text(c, l, safe.x, by + 26 * s, w, { size: 36, font: 'bold', color: '#fff', shadow: true, delay: 0.2 * (i + 1) });
  },
  // 6 Land & Plot: photo, corner ticks, location pill at the top
  'location-badge'(c) {
    const { W, H, s, pal, safe } = c; const L = lines(c.scene);
    photo(c, 0, 0, W, H); fade(c, 0, H * 0.5, W, H * 0.5, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,20,8,.85)']]);
    const t = 56 * s; const pad = 30 * s; c.ctx.strokeStyle = pal.accent; c.ctx.lineWidth = 5 * s;
    for (const [px, py, dx, dy] of [[pad, pad, 1, 1], [W - pad, pad, -1, 1], [pad, H - pad, 1, -1], [W - pad, H - pad, -1, -1]]) { c.ctx.beginPath(); c.ctx.moveTo(px + dx * t, py); c.ctx.lineTo(px, py); c.ctx.lineTo(px, py + dy * t); c.ctx.stroke(); }
    const label = (c.scene.title || '').toUpperCase(); c.ctx.font = `${24 * s}px ${FONTS.bold}`;
    const pw = c.ctx.measureText(label).width + 80 * s; rect(c, safe.x, safe.top + 20 * s, pw, 52 * s, pal.accent, 0.95 * ease((c.local) / 0.4), 26);
    text({ ...c, local: 99 }, label, safe.x + 40 * s, safe.top + 32 * s, pw, { size: 24, color: '#0b1d12', font: 'bold' });
    const w = W - safe.x * 2; let y = H - safe.bottom - measure(c, L[0] || '', 52, 'bold', w) - (L.length > 1 ? 60 * s : 0);
    y = text(c, L[0], safe.x, y, w, { size: 52, font: 'bold', shadow: true, align: 'center', maxLines: 3 });
    for (const [i, l] of L.slice(1).entries()) y = text(c, l, safe.x, y + 10 * s, w, { size: 30, color: pal.accent, font: 'bold', align: 'center', delay: 0.2 * (i + 1) });
  },
  // 7 Cinematic Showcase: letterbox bars, centred spaced capitals that type on
  letterbox(c) {
    const { W, H, s, pal, safe } = c; const L = lines(c.scene); const bar = H * 0.12;
    rect(c, 0, 0, W, H, '#000'); photo(c, 0, bar, W, H - bar * 2);
    fade(c, 0, bar, W, H - bar * 2, [[0, 'rgba(0,0,0,.35)'], [0.5, 'rgba(0,0,0,.05)'], [1, 'rgba(0,0,0,.55)']]);
    const w = W - safe.x * 2; const my = H / 2 - measure(c, L[0] || '', 50, 'serif', w) / 2;
    const y = text(c, L[0], safe.x, my, w, { size: 50, font: 'serif', upper: true, align: 'center', shadow: true, maxLines: 3 });
    rect(c, W / 2 - 60 * s, y + 20 * s, 120 * s * ease((c.local - 0.8) / 0.5), 2 * s, pal.accent);
    let yy = y + 44 * s; for (const [i, l] of L.slice(1).entries()) yy = text(c, l, safe.x, yy, w, { size: 28, font: 'regular', align: 'center', delay: 0.9 + i * 0.2, color: '#e5e5e5' });
    text({ ...c, local: 99 }, (c.scene.title || '').toUpperCase(), safe.x, bar * 0.35, w, { size: 18, font: 'regular', align: 'center', color: pal.accent });
    brandMark(c, safe.x, H - bar * 0.72, '#fff', 18, 'center');
  },
  // 8 Rental Spotlight: rounded photo on cream, round price badge, friendly type
  'price-badge'(c) {
    const { W, H, s, pal, safe, portrait } = c; const L = lines(c.scene);
    rect(c, 0, 0, W, H, pal.bg); const m = 46 * s; const ph = H * (portrait ? 0.52 : 0.62);
    photo(c, m, m, W - m * 2, ph, { radius: 36 });
    const r = 112 * s; const bx = W - m - r * 2 - 14 * s; const by = m + ph - r * 0.7; const pop = 0.7 + 0.3 * ease((c.local - 0.1) / 0.5);
    c.ctx.save(); c.ctx.translate(bx + r, by + r); c.ctx.scale(pop, pop); c.ctx.fillStyle = pal.accent; c.ctx.beginPath(); c.ctx.arc(0, 0, r, 0, Math.PI * 2); c.ctx.fill(); c.ctx.restore();
    text({ ...c, local: 99 }, (c.scene.title || '').split(' ')[0].toUpperCase(), bx, by + r - 38 * s, r * 2, { size: 26, font: 'bold', color: '#fff', align: 'center' });
    const w = W - m * 2 - (portrait ? 0 : r); let y = m + ph + 40 * s;
    y = text(c, L[0], m, y, w, { size: 42, font: 'bold', color: pal.ink, maxLines: 3 });
    for (const [i, l] of L.slice(1).entries()) y = text(c, l, m, y + 10 * s, w, { size: 28, font: 'regular', color: pal.accent, delay: 0.15 * (i + 1) });
    brandMark(c, m, H - m - 30 * s, pal.ink, 20);
  },
  // 9 Bank Auction Pro: a dark notice sheet, hazard stripe, labelled rows
  'notice-sheet'(c) {
    const { W, H, s, pal, safe, portrait } = c; const L = lines(c.scene);
    rect(c, 0, 0, W, H, pal.bg);
    for (let i = -2; i < W / (40 * s); i++) { c.ctx.save(); c.ctx.fillStyle = i % 2 ? pal.accent : '#1c1917'; c.ctx.beginPath(); const x = i * 40 * s; c.ctx.moveTo(x, 0); c.ctx.lineTo(x + 40 * s, 0); c.ctx.lineTo(x + 20 * s, 18 * s); c.ctx.lineTo(x - 20 * s, 18 * s); c.ctx.fill(); c.ctx.restore(); }
    const hasPhoto = !!c.img; const pw = hasPhoto ? (portrait ? W - safe.x * 2 : W * 0.36) : 0; const ph = hasPhoto ? (portrait ? H * 0.3 : H - 220 * s) : 0;
    if (hasPhoto) photo(c, W - safe.x - pw, portrait ? 60 * s : 80 * s, pw, ph, { radius: 8 });
    const tx = safe.x; const tw = portrait ? W - safe.x * 2 : W - safe.x * 2 - pw - 40 * s; const top = portrait ? (hasPhoto ? 60 * s + ph + 36 * s : 90 * s) : 100 * s;
    let y = text(c, 'BANK AUCTION NOTICE', tx, top, tw, { size: 20, color: pal.accent, font: 'bold' });
    y = text(c, (c.scene.title || '').toUpperCase(), tx, y + 6 * s, tw, { size: 28, font: 'regular', alpha: 0.8 });
    rect(c, tx, y + 14 * s, tw * ease((c.local - 0.1) / 0.5), 2 * s, pal.accent); y += 34 * s;
    for (const [i, l] of L.entries()) { const link = c.scene.kind === 'auctionHow'; const big = !link && (L.length <= 2 || i === 0); y = text(c, l, tx, y + 6 * s, tw, { size: big ? 40 : 30, font: big ? 'bold' : 'regular', delay: 0.12 * i, color: i === 0 ? '#fff' : '#d6d3d1', maxLines: link ? 0 : 5 }) + 8 * s; }
    text({ ...c, local: 99 }, 'RNI does not conduct this auction or accept bids.', tx, H - safe.bottom, W - safe.x * 2, { size: 17, font: 'regular', alpha: 0.7, color: '#d6d3d1' });
  },
  // 10 Signature Premium: brand blue overlay with the RNI bar along the bottom
  'brand-bar'(c) {
    const { W, H, s, pal, safe } = c; const L = lines(c.scene); const bh = 108 * s;
    photo(c, 0, 0, W, H); fade(c, 0, 0, W, H, [[0, 'rgba(11,59,143,.2)'], [0.55, 'rgba(11,59,143,.55)'], [1, 'rgba(8,36,92,.95)']]);
    const w = W - safe.x * 2;
    if (c.scene.kind === 'disclaimer' || c.scene.kind === 'auctionHow') { // long, and every letter must be readable
      const size = 32; let y = H - bh - safe.bottom * 0.5 - L.reduce((n, l) => n + measure(c, l, size, 'bold', w) + 16 * s, 0);
      for (const l of L) y = text(c, l, safe.x, y, w, { size, font: 'bold', shadow: true }) + 16 * s;
    } else {
      let y = H - bh - safe.bottom * 0.5 - measure(c, L[0] || '', 54, 'bold', w) - (L.length > 1 ? 70 * s : 0);
      y = text(c, L[0], safe.x, y, w, { size: 54, font: 'bold', shadow: true, maxLines: 3 });
      for (const [i, l] of L.slice(1).entries()) y = text(c, l, safe.x, y + 8 * s, w, { size: 30, color: pal.accent, font: 'bold', delay: 0.15 * (i + 1) });
    }
    rect(c, 0, H - bh, W, bh, '#fff'); rect(c, 0, H - bh, 14 * s, bh, pal.accent);
    text({ ...c, local: 99 }, 'RNI', safe.x, H - bh + 26 * s, 300 * s, { size: 44, color: pal.bg, font: 'bold' });
    text({ ...c, local: 99 }, (c.scene.title || '').toUpperCase(), safe.x, H - bh + 36 * s, W - safe.x * 2, { size: 22, color: pal.bg, font: 'bold', align: 'right', alpha: 0.8 });
  },
};

// --- frames ---------------------------------------------------------------------
function context(W, H, look, scene, local, img) {
  const s = Math.min(W, H) / 1080; const portrait = H > W * 1.2;
  return { W, H, s, portrait, look, pal: look.palette, scene, local, img,
    safe: { x: Math.round(W * 0.07), top: Math.round(H * 0.06), bottom: Math.round(H * (portrait ? 0.14 : 0.08)) } };
}
function drawScene(ctx, W, H, look, scene, local, img) {
  const c = { ...context(W, H, look, scene, local, img), ctx };
  if (scene.kind === 'closing') return closing(c);
  const sheet = !img && ['plain'].includes(look.layout);
  return (LAYOUTS[look.layout] || LAYOUTS['lower-third'])(c, sheet);
}

/**
 * Draws the frame at time t (seconds). `images` maps a picture's URL to a decoded image.
 * Scenes join by the outgoing scene's transition, which plays over the first moments of the next scene.
 */
function drawFrame(ctx, W, H, look, scenes, images, t, tl = timeline(scenes)) {
  let i = tl.starts.findIndex((st, n) => t >= st && (n === scenes.length - 1 || t < tl.starts[n + 1]));
  if (i < 0) i = scenes.length - 1;
  const sc = scenes[i]; const local = Math.max(0, t - tl.starts[i]);
  const img = (u) => (u ? images.get(u) || null : null);
  const kind = sc.transition || 'fade';
  if (i > 0 && kind !== 'cut' && local < TRANSITION_SECONDS) {
    const prev = scenes[i - 1]; const q = ease(local / TRANSITION_SECONDS);
    drawScene(ctx, W, H, look, prev, prev.duration, img(prev.image));
    ctx.save();
    if (kind === 'fade' || kind === 'dissolve') ctx.globalAlpha = q;
    else if (kind === 'slide') ctx.translate((1 - q) * W, 0);
    else if (kind === 'zoom') { ctx.globalAlpha = q; ctx.translate(W / 2, H / 2); ctx.scale(0.8 + 0.2 * q, 0.8 + 0.2 * q); ctx.translate(-W / 2, -H / 2); }
    else if (kind === 'wipe') { ctx.beginPath(); ctx.rect(0, 0, W * q, H); ctx.clip(); }
    drawScene(ctx, W, H, look, sc, local, img(sc.image));
    ctx.restore();
  } else drawScene(ctx, W, H, look, sc, local, img(sc.image));
  return i;
}

module.exports = { wrap, registerFonts, drawFrame, drawScene, timeline, createCanvas, loadImage, TRANSITION_SECONDS };
