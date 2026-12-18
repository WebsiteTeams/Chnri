// Builds a first timeline from a template and a listing's facts. Every line is
// made from a fact that exists; when one is missing the line is left out.
// Names, bank names and notice numbers are copied exactly, never translated.
const crypto = require('crypto');
const { get: getTemplate } = require('./templates');

const UNIT = { sqft: ['sq ft', 'சதுர அடி'], sqyd: ['sq yd', 'சதுர கெஜம்'], sqm: ['sq m', 'சதுர மீட்டர்'], cent: ['cent', 'சென்ட்'], acre: ['acre', 'ஏக்கர்'], hectare: ['hectare', 'ஹெக்டேர்'] };
const TYPE = {
  apartment: ['Apartment', 'அடுக்குமாடி குடியிருப்பு'], villa: ['Villa', 'வில்லா'], 'independent-house': ['Independent house', 'தனி வீடு'], plot: ['Plot', 'மனை'],
  office: ['Office space', 'அலுவலக இடம்'], shop: ['Shop', 'கடை'], warehouse: ['Warehouse', 'கிடங்கு'], farmhouse: ['Farmhouse', 'பண்ணை வீடு'], auction: ['Bank auction property', 'வங்கி ஏல சொத்து'],
};
const PURPOSE = { sale: ['For sale', 'விற்பனைக்கு'], rent: ['For rent', 'வாடகைக்கு'], pg: ['PG', 'பிஜி'], lease: ['For lease', 'குத்தகைக்கு'] };
const LABELS = {
  price: ['Price', 'விலை'], rent: ['Rent', 'வாடகை'], reserve: ['Reserve price', 'இருப்பு விலை'], emd: ['EMD', 'முன்பணம் (EMD)'], notice: ['Notice no.', 'அறிவிப்பு எண்'],
  amenities: ['Highlights', 'சிறப்பம்சங்கள்'], location: ['Location', 'இடம்'], enquire: ['Enquire on RNI Real Estate', 'RNI Real Estate இல் விசாரிக்கவும்'],
  ref: ['Ref', 'குறிப்பு எண்'], on: ['Auction on', 'ஏல நாள்'], neg: ['Negotiable', 'பேசி முடிவு செய்யலாம்'], per: ['/ month', '/ மாதம்'],
};
const DISCLAIMER = [
  'RNI does not conduct this auction or accept bids. Please check the bank’s official notice before you take part.',
  'இந்த ஏலத்தை RNI நடத்தவில்லை, ஏலத்தொகையையும் ஏற்கவில்லை. பங்கேற்கும் முன் வங்கியின் அதிகாரப்பூர்வ அறிவிப்பைச் சரிபார்க்கவும்.',
];

const money = (n, lang) => {
  if (n == null || !Number.isFinite(Number(n))) return null;
  n = Number(n);
  const fmt = (v) => String(Math.round(v * 100) / 100).replace(/\.0+$/, '');
  if (n >= 1e7) return `₹${fmt(n / 1e7)} ${lang === 'ta' ? 'கோடி' : 'Cr'}`;
  if (n >= 1e5) return `₹${fmt(n / 1e5)} ${lang === 'ta' ? 'லட்சம்' : 'Lakh'}`;
  return `₹${n.toLocaleString('en-IN')}`;
};
const date = (d, lang) => {
  if (!d) return null; const x = new Date(d); if (Number.isNaN(x.getTime())) return null;
  return x.toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
};
const area = (f, lang) => (f.area ? `${f.area} ${(UNIT[f.areaUnit] || [f.areaUnit, f.areaUnit])[lang === 'ta' ? 1 : 0]}` : null);

/** One line in the chosen language(s). `fn(lang)` returns the line or null. */
function say(fn, language) {
  const langs = language === 'ta-en' ? ['ta', 'en'] : [language];
  const parts = langs.map(fn).filter(Boolean);
  return [...new Set(parts)]; // a line with nothing to translate (a name, a number) is said once
}
const display = (parts, language) => (language === 'ta-en' ? parts.join('\n') : parts[0] || '');
const narrate = (parts) => parts.join('\n\n');

const id = () => crypto.randomBytes(5).toString('hex');
const TITLES = {
  opening: ['Opening', 'தொடக்கம்'], intro: ['Introduction', 'அறிமுகம்'], highlights: ['Highlights', 'சிறப்பம்சங்கள்'], gallery: ['Gallery', 'படங்கள்'],
  price: ['Price', 'விலை'], details: ['Details', 'விவரங்கள்'], contact: ['Contact', 'தொடர்பு'], closing: ['RNI', 'RNI'], location: ['Location', 'இடம்'], plotSize: ['Plot size', 'மனை அளவு'],
  auctionBank: ['Bank and notice', 'வங்கி மற்றும் அறிவிப்பு'], auctionFinance: ['Reserve price and EMD', 'இருப்பு விலை மற்றும் EMD'], auctionDates: ['Auction date', 'ஏல தேதி'],
  auctionHow: ['Official notice', 'அதிகாரப்பூர்வ அறிவிப்பு'], disclaimer: ['Disclaimer', 'குறிப்பு'],
};

/** Returns the text lines for one kind of scene, or null when there is nothing true to say. */
function content(kind, f, language) {
  const t = (fn) => say(fn, language);
  const type = (l) => (TYPE[f.propertyType] || TYPE.apartment)[l === 'ta' ? 1 : 0];
  switch (kind) {
    case 'opening': {
      const p = t((l) => [f.title, f.location].filter(Boolean).join(l === 'ta' ? ' – ' : ' – '));
      return { text: display(p, language), narration: narrate(p) };
    }
    case 'intro': {
      const p = t((l) => {
        const bits = [f.bhk ? `${f.bhk} BHK` : null, type(l), f.purpose ? PURPOSE[f.purpose]?.[l === 'ta' ? 1 : 0] : null, f.location ? `${LABELS.location[l === 'ta' ? 1 : 0]}: ${f.location}` : null].filter(Boolean);
        return bits.length ? bits.join(' · ') : null;
      });
      return p.length ? { text: display(p, language), narration: narrate(p) } : null;
    }
    case 'highlights': {
      if (!f.amenities?.length && !f.area && !f.bhk) return null;
      const p = t((l) => [f.bhk ? `${f.bhk} BHK` : null, area(f, l), f.facing ? `${f.facing}` : null, ...f.amenities.slice(0, 4)].filter(Boolean).join(' · '));
      return { text: display(p, language), narration: narrate(p) };
    }
    case 'price': {
      const rentLike = ['rent', 'pg', 'lease'].includes(f.purpose);
      const p = t((l) => { const m = money(f.price, l); return m ? `${LABELS[rentLike ? 'rent' : 'price'][l === 'ta' ? 1 : 0]}: ${m}${rentLike ? ` ${LABELS.per[l === 'ta' ? 1 : 0]}` : ''}${f.negotiable ? ` (${LABELS.neg[l === 'ta' ? 1 : 0]})` : ''}` : null; });
      return p.length ? { text: display(p, language), narration: narrate(p) } : null;
    }
    case 'details': {
      const p = t((l) => [f.furnishing, f.bathrooms ? `${f.bathrooms} ${l === 'ta' ? 'குளியலறை' : 'bath'}` : null, area(f, l), ...f.amenities.slice(4, 8)].filter(Boolean).join(' · ') || null);
      return p.length ? { text: display(p, language), narration: narrate(p) } : null;
    }
    case 'location': {
      if (!f.location) return null;
      const p = t((l) => `${LABELS.location[l === 'ta' ? 1 : 0]}: ${f.location}`);
      return { text: display(p, language), narration: narrate(p) };
    }
    case 'plotSize': {
      if (!f.area) return null;
      const p = t((l) => area(f, l));
      return { text: display(p, language), narration: narrate(p) };
    }
    case 'contact': {
      const p = t((l) => LABELS.enquire[l === 'ta' ? 1 : 0]);
      return { text: `${display(p, language)}\n${LABELS.ref[0]}: ${f.reference}`, narration: narrate(p) };
    }
    case 'closing': return { text: 'RNI Real Estate', narration: '' };
    case 'auctionBank': {
      const parts = [f.bank, f.branch, f.notice ? `${LABELS.notice[0]} ${f.notice}` : null].filter(Boolean);
      if (!parts.length) return null;
      return { text: parts.join('\n'), narration: parts.join('. ') }; // identifiers are read as written, never translated
    }
    case 'auctionFinance': {
      const p = t((l) => [money(f.reservePrice, l) && `${LABELS.reserve[l === 'ta' ? 1 : 0]}: ${money(f.reservePrice, l)}`, money(f.emd, l) && `${LABELS.emd[l === 'ta' ? 1 : 0]}: ${money(f.emd, l)}`].filter(Boolean).join('\n') || null);
      return p.length ? { text: display(p, language), narration: narrate(p.map((x) => x.replace(/\n/g, '. '))) } : null;
    }
    case 'auctionDates': {
      const p = t((l) => { const d = date(f.auctionAt, l); return d ? `${LABELS.on[l === 'ta' ? 1 : 0]}: ${d}` : null; });
      return p.length ? { text: display(p, language), narration: narrate(p) } : null;
    }
    case 'auctionHow': {
      if (!f.officialUrl) return null;
      return { text: f.officialUrl, narration: language === 'ta' ? 'அதிகாரப்பூர்வ ஏல அறிவிப்பைப் பார்க்கவும்.' : 'See the bank’s official auction notice.' };
    }
    case 'disclaimer': {
      const p = language === 'ta-en' ? [DISCLAIMER[1], DISCLAIMER[0]] : [DISCLAIMER[language === 'ta' ? 1 : 0]];
      return { text: p.join('\n'), narration: p.join('\n\n') };
    }
    case 'gallery': return { text: '', narration: '' };
    default: return null;
  }
}

const DURATION = { opening: 4.5, intro: 4.5, highlights: 5, gallery: 3.5, price: 4.5, details: 4.5, contact: 4.5, closing: 4, location: 4.5, plotSize: 4.5, auctionBank: 5, auctionFinance: 5, auctionDates: 4.5, auctionHow: 4.5, disclaimer: 6 };

const AUCTION_REQUIRED = ['auctionBank', 'auctionFinance', 'auctionDates', 'auctionHow', 'disclaimer'];

/** True when the scenes still show the auction disclaimer as written. */
const hasDisclaimer = (scenes) => scenes.some((s) => s.kind === 'disclaimer' && DISCLAIMER.some((d) => String(s.displayText || '').replace(/\s+/g, ' ').includes(d)));

/** Scenes for a template, with photos spread across the scenes that show a picture. */
function buildScenes(templateKey, facts, language = 'en') {
  const tpl = getTemplate(templateKey);
  if (!tpl) throw new Error('Unknown template');
  facts = { amenities: [], images: [], ...facts };
  const out = [];
  let g = 0; let n = 0;
  // an auction video always states the auction facts and the disclaimer, whatever the template lists
  let kinds = tpl.scenes;
  if (facts.kind === 'bankAuction') {
    const missing = AUCTION_REQUIRED.filter((k) => !kinds.includes(k));
    const end = kinds.findIndex((k) => k === 'contact' || k === 'closing');
    kinds = [...kinds.slice(0, end < 0 ? kinds.length : end), ...missing, ...(end < 0 ? [] : kinds.slice(end))];
  }
  for (const kind of kinds) {
    const c = content(kind, facts, language);
    if (!c) continue; // nothing true to say: the scene is left out, not made up
    const images = facts.images || [];
    const showsPhoto = kind !== 'closing' && kind !== 'disclaimer' && kind !== 'auctionHow';
    const image = showsPhoto && images.length ? images[(kind === 'gallery' ? g++ : n) % images.length] : null;
    if (showsPhoto && kind !== 'gallery') n++;
    out.push({
      id: id(), kind, title: TITLES[kind][language === 'ta' ? 1 : 0], duration: DURATION[kind] || 4, image,
      displayText: c.text, narration: c.narration, transition: tpl.look.transition, textAnim: tpl.look.textAnim, imageAnim: tpl.look.imageAnim,
    });
  }
  return out;
}

module.exports = { buildScenes, content, money, hasDisclaimer, DISCLAIMER };
