// The user's own script. It is kept exactly as written; this only reads it,
// reports what disagrees with the listing, and lays its paragraphs over the
// timeline. It never rewrites a word.
const { content, buildScenes, DISCLAIMER } = require('./scenes');

const MAX_SCRIPT = 8000;
const CR = 1e7; const LAKH = 1e5;

const toRupees = (num, unit) => {
  const n = Number(String(num).replace(/,/g, ''));
  if (!Number.isFinite(n)) return null;
  const u = String(unit || '').toLowerCase();
  if (/^(cr|crore|crores|கோடி)/.test(u)) return n * CR;
  if (/^(l|lac|lakh|lakhs|lacs|லட்சம்|இலட்சம்)/.test(u)) return n * LAKH;
  if (/^(k|thousand)/.test(u)) return n * 1000;
  return n;
};
const near = (a, b, tol = 0.005) => Math.abs(a - b) <= Math.max(1, b * tol);
const fmt = (n) => (n >= CR ? `${+(n / CR).toFixed(2)} crore` : n >= LAKH ? `${+(n / LAKH).toFixed(2)} lakh` : `${n}`);

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const AMENITY_WORDS = { pool: /swimming pool|\bpool\b/i, gym: /\bgym\b|fitness/i, lift: /\blift\b|elevator/i, parking: /parking/i, garden: /garden/i, clubhouse: /club ?house/i, security: /security|cctv/i, 'power backup': /power backup|generator/i };
const PROMISES = [
  [/\bguarantee[sd]?\b|உத்தரவாதம்/i, 'A guarantee is not supported by the listing.'],
  [/\b(100|hundred) ?% ?(safe|legal|clear|secure)/i, 'A claim of full safety or clear title is not supported by the listing.'],
  [/\bno (legal )?(issues?|disputes?|litigation)\b/i, 'A claim of no legal issues is not supported by the listing.'],
  [/\bbest price\b|\blowest price\b|\bcheapest\b/i, 'A claim about the best or lowest price is not supported by the listing.'],
  [/\b(assured|guaranteed) (returns?|profit|appreciation)\b|\bdouble your (money|investment)\b/i, 'A promise of returns is not supported by the listing.'],
];
const AUCTION_ONLY = [
  [/\bRNI\b[^.\n]{0,40}\b(conduct|conducts|conducting|organi[sz]e[sd]?|hold|holds|run|runs)\b[^.\n]{0,20}\bauction/i, 'The script says RNI conducts the auction. RNI does not.'],
  [/\b(bid|bids|bidding)\b[^.\n]{0,30}\b(with|through|via|on) RNI\b|RNI\b[^.\n]{0,30}\b(accepts?|takes?) bids?/i, 'The script says bids go through RNI. They do not.'],
];

/**
 * Compares what the script states with the listing. Returns issues:
 *   conflict     states a fact that disagrees with the listing
 *   unsupported  states something the listing does not say
 */
function checkFacts(text, facts) {
  const issues = [];
  const add = (level, code, message, quote) => issues.push({ level, code, message, quote: quote ? String(quote).slice(0, 120) : undefined });
  const s = String(text || '');

  // money
  const known = [facts.price, facts.reservePrice, facts.emd].filter((v) => v != null).map(Number);
  const moneyRx = /(?:₹|rs\.?|inr|rupees?)\s*([\d,]+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lac|l|k|thousand|கோடி|லட்சம்|இலட்சம்)?|([\d,]+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lac|கோடி|லட்சம்|இலட்சம்)\b/gi;
  for (const m of s.matchAll(moneyRx)) {
    const v = toRupees(m[1] ?? m[3], m[2] ?? m[4]);
    if (v == null || v < 1000) continue;
    if (!known.some((k) => near(v, k))) {
      const what = facts.kind === 'bankAuction' ? 'reserve price or EMD' : 'price';
      add('conflict', 'amount', `The script says ${fmt(v)}, which is not this listing’s ${what}${known.length ? ` (${known.map(fmt).join(' / ')})` : ''}.`, m[0]);
    }
  }
  if (facts.kind === 'bankAuction' && /\b(price|cost)\b[^.\n]{0,20}(?:₹|rs\.?)\s*\d/i.test(s)) add('unsupported', 'auction-price', 'An auction has a reserve price, not a sale price. Call it the reserve price.');

  // BHK
  for (const m of s.matchAll(/(\d{1,2})\s*-?\s*bhk/gi)) if (facts.bhk != null && Number(m[1]) !== Number(facts.bhk)) add('conflict', 'bhk', `The script says ${m[1]} BHK; the listing says ${facts.bhk} BHK.`, m[0]);
  for (const m of s.matchAll(/(\d{1,2})\s*-?\s*bhk/gi)) if (facts.bhk == null) add('unsupported', 'bhk', `The listing does not give a BHK, but the script says ${m[1]} BHK.`, m[0]);

  // area
  for (const m of s.matchAll(/([\d,]+(?:\.\d+)?)\s*(sq\.?\s?ft|sqft|square feet|sq\.?\s?yd|sq\.?\s?m|cents?|acres?|சதுர அடி|சென்ட்|ஏக்கர்)/gi)) {
    const v = Number(m[1].replace(/,/g, ''));
    if (facts.area == null) add('unsupported', 'area', 'The listing does not give an area, but the script does.', m[0]);
    else if (!near(v, Number(facts.area), 0.02)) add('conflict', 'area', `The script says ${m[1]} ${m[2]}; the listing says ${facts.area} ${facts.areaUnit}.`, m[0]);
  }

  // places
  if (facts.location) {
    const city = (facts.city || '').toLowerCase();
    const said = [...s.matchAll(/\b(?:in|at|near)\s+([A-Z][A-Za-z]+(?:\s[A-Z][A-Za-z]+)?)/g)].map((m) => m[1]);
    const mine = `${facts.location} ${facts.title || ''}`.toLowerCase();
    for (const p of said) if (!mine.includes(p.toLowerCase()) && !(city && p.toLowerCase().includes(city))) add('unsupported', 'place', `“${p}” is not in this listing’s location.`, p);
  }

  // auction date
  if (facts.kind === 'bankAuction' && facts.auctionAt) {
    const at = new Date(facts.auctionAt);
    const ist = new Date(at.getTime() + 330 * 60000);
    for (const m of s.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{4})/gi)) {
      const same = Number(m[1]) === ist.getUTCDate() && MONTHS.indexOf(m[2].toLowerCase()) === ist.getUTCMonth() && Number(m[3]) === ist.getUTCFullYear();
      if (!same) add('conflict', 'date', `The script says ${m[0]}; the auction date on the listing is ${ist.getUTCDate()} ${MONTHS[ist.getUTCMonth()]} ${ist.getUTCFullYear()}.`, m[0]);
    }
  }

  // named things
  if (facts.kind === 'bankAuction') {
    for (const [rx, msg] of AUCTION_ONLY) if (rx.test(s)) add('conflict', 'rni-role', msg);
    if (facts.bank && /\b(?:state bank|sbi|hdfc|icici|axis bank|canara|indian bank|bank of baroda|punjab national|pnb|union bank|iob)\b/i.test(s)) {
      const said = s.match(/\b(state bank of india|sbi|hdfc bank|icici bank|axis bank|canara bank|indian bank|bank of baroda|punjab national bank|pnb|union bank of india|indian overseas bank)\b/gi) || [];
      for (const b of said) if (!facts.bank.toLowerCase().includes(b.toLowerCase()) && !(b.toLowerCase() === 'sbi' && /state bank of india/i.test(facts.bank))) add('conflict', 'bank', `The script names ${b}; the listing's bank is ${facts.bank}.`, b);
    }
    for (const m of s.matchAll(/notice\s*(?:no\.?|number)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9/\-_.]{3,})/gi)) if (facts.notice && m[1].toLowerCase() !== facts.notice.toLowerCase()) add('conflict', 'notice', `The script gives notice ${m[1]}; the listing's is ${facts.notice}.`, m[0]);
  }

  // amenities
  const have = `${(facts.amenities || []).join(' ')} ${facts.description || ''}`;
  for (const [name, rx] of Object.entries(AMENITY_WORDS)) if (rx.test(s) && !rx.test(have)) add('unsupported', 'amenity', `The listing does not mention ${name}.`, (s.match(rx) || [])[0]);

  // promises nobody can back
  for (const [rx, msg] of PROMISES) if (rx.test(s)) add('unsupported', 'promise', msg, (s.match(rx) || [])[0]);
  return issues;
}

/**
 * What the scenes themselves say that disagrees with the listing. Words the
 * listing already contains (its title, say) and the fixed auction disclaimer
 * are not held against the user.
 */
function checkScenes(scenes, facts, template, language) {
  const words = (list) => {
    let t = list.map((s) => `${s.displayText || ''}\n${s.narration || ''}`).join('\n').replace(/[^\S\n]+/g, ' ');
    for (const d of DISCLAIMER) t = t.split(d).join('');
    return t;
  };
  const key = (i) => `${i.code}|${i.quote || i.message}`;
  const own = new Set(checkFacts(words(buildScenes(template, facts, language)), facts).map(key));
  const seen = new Set();
  return checkFacts(words(scenes), facts).filter((i) => i.level === 'conflict' && !own.has(key(i)) && !seen.has(key(i)) && seen.add(key(i)))
    .map((i) => ({ ...i, message: i.message.replace(/^The script/, 'A scene') }));
}

/** Paragraphs: blank-line separated, else one per line. */
const paragraphs = (text) => {
  const t = String(text || '').replace(/\r\n?/g, '\n').trim();
  const blocks = /\n\s*\n/.test(t) ? t.split(/\n\s*\n/) : t.split('\n');
  return blocks.map((b) => b.trim()).filter(Boolean);
};

/** Reads a text file. It must be UTF-8 text, not another kind of file renamed. */
function decodeTxt(buf) {
  if (!buf.length) return { error: 'The file is empty.' };
  if (buf.includes(0)) return { error: 'This does not look like a plain text file.' };
  let t = buf.toString('utf8');
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  if ((t.match(/�/g) || []).length > 3) return { error: 'The file is not UTF-8 text. Save it as UTF-8 and try again.' };
  if (t.length > MAX_SCRIPT) return { error: `The script is too long (more than ${MAX_SCRIPT} characters).` };
  return { text: t };
}

/**
 * Lays the paragraphs over the timeline as narration, in order, leaving the
 * on-screen text alone. A paragraph beyond the last scene becomes a new
 * picture scene, so nothing the user wrote is dropped.
 */
function applyScript(scenes, text, images = []) {
  const paras = paragraphs(text);
  // the closing card and the auction disclaimer keep their own words; a picture-only scene is skipped
  const slots = scenes.map((s, i) => i).filter((i) => !['closing', 'disclaimer'].includes(scenes[i].kind) && (scenes[i].displayText || scenes[i].narration));
  const out = scenes.map((s) => ({ ...s }));
  // within one block, each line is a piece to speak (a bilingual scene has a Tamil line and an English line)
  const spoken = (p) => p.split('\n').map((x) => x.trim()).filter(Boolean).join('\n\n').slice(0, 1200);
  paras.forEach((p, n) => {
    if (n < slots.length) { out[slots[n]].narration = spoken(p); return; }
    const at = (slots.length ? slots[slots.length - 1] : out.length - 1) + 1 + (n - slots.length);
    out.splice(at, 0, { id: `u${n}${Math.random().toString(36).slice(2, 6)}`, kind: 'gallery', title: 'Your script', duration: 4.5, image: images.length ? images[n % images.length] : undefined,
      displayText: '', narration: spoken(p), transition: out[0]?.transition || 'fade', textAnim: 'fade', imageAnim: 'zoom-in' });
  });
  return out.slice(0, 30);
}

/** A first script from the timeline's own facts, one paragraph per scene that has something to say. */
const draftFrom = (scenes) => scenes.filter((s) => !['closing', 'disclaimer'].includes(s.kind)).map((s) => String(s.narration || '').split(/\n\s*\n/).join('\n')).filter(Boolean).join('\n\n');

module.exports = { MAX_SCRIPT, checkScenes, checkFacts, paragraphs, decodeTxt, applyScript, draftFrom, content };
