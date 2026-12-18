// The ten templates. Each one is a different design, not a recolour: its own
// scene order, type system, layout, motion and transitions. The renderer reads
// `look` to draw it; the scene builder reads `scenes` to lay it out.
const T = (o) => Object.freeze(o);

const TEMPLATES = [
  T({ key: 'luxury-estate', name: 'Luxury Estate', description: 'Slow cinematic reveals and refined serif titles for villas and premium homes.',
    categories: ['villa', 'apartment', 'independent-house', 'farmhouse'], purposes: ['sale', 'rent', 'lease'], subjects: ['property'], aspects: ['16:9', '9:16', '1:1'], seconds: 48,
    look: { layout: 'lower-third', font: 'serif', palette: { bg: '#0b0b0f', ink: '#f5ecd6', accent: '#c9a45c' }, frame: 'thin-gold', textAnim: 'fade', imageAnim: 'zoom-in', transition: 'dissolve' },
    scenes: ['opening', 'intro', 'highlights', 'gallery', 'gallery', 'price', 'details', 'contact', 'closing'] }),
  T({ key: 'modern-living', name: 'Modern Living', description: 'Clean split layouts with animated highlight chips for apartments and houses.',
    categories: ['apartment', 'independent-house', 'villa'], purposes: ['sale', 'rent', 'lease'], subjects: ['property'], aspects: ['16:9', '9:16', '1:1'], seconds: 40,
    look: { layout: 'split', font: 'sans', palette: { bg: '#f4f7fb', ink: '#0f172a', accent: '#2563eb' }, frame: 'none', textAnim: 'slide', imageAnim: 'pan-right', transition: 'slide' },
    scenes: ['opening', 'intro', 'highlights', 'gallery', 'gallery', 'price', 'contact', 'closing'] }),
  T({ key: 'elegant-minimal', name: 'Elegant Minimal', description: 'White space, small type and quiet motion. Lets the photographs lead.',
    categories: ['apartment', 'villa', 'independent-house', 'plot', 'office', 'shop'], purposes: ['sale', 'rent', 'lease'], subjects: ['property'], aspects: ['16:9', '1:1', '9:16'], seconds: 32,
    look: { layout: 'caption-below', font: 'light', palette: { bg: '#ffffff', ink: '#222222', accent: '#8a8a8a' }, frame: 'matte', textAnim: 'fade', imageAnim: 'zoom-out', transition: 'fade' },
    scenes: ['opening', 'gallery', 'highlights', 'gallery', 'price', 'contact'] }),
  T({ key: 'corporate-commercial', name: 'Corporate Commercial', description: 'Information cards and strong headings for offices, shops and warehouses.',
    categories: ['office', 'shop', 'warehouse'], purposes: ['sale', 'rent', 'lease'], subjects: ['property'], aspects: ['16:9', '1:1', '9:16'], seconds: 40,
    look: { layout: 'info-cards', font: 'sans-bold', palette: { bg: '#0f2a44', ink: '#ffffff', accent: '#38bdf8' }, frame: 'side-bar', textAnim: 'rise', imageAnim: 'pan-left', transition: 'wipe' },
    scenes: ['opening', 'intro', 'details', 'gallery', 'highlights', 'price', 'contact', 'closing'] }),
  T({ key: 'social-reel', name: 'Social Reel', description: 'Fast, big, bold headlines made for phones. Vertical first.',
    categories: ['apartment', 'villa', 'independent-house', 'plot', 'office', 'shop'], purposes: ['sale', 'rent', 'pg', 'lease'], subjects: ['property'], aspects: ['9:16', '1:1', '16:9'], seconds: 22,
    look: { layout: 'full-bleed-headline', font: 'display', palette: { bg: '#111111', ink: '#ffffff', accent: '#ff3d71' }, frame: 'none', textAnim: 'pop', imageAnim: 'zoom-in', transition: 'zoom' },
    scenes: ['opening', 'highlights', 'gallery', 'price', 'contact'] }),
  T({ key: 'land-plot', name: 'Land & Plot', description: 'Wide landscapes, plot size and location first. Shows a map only when coordinates exist.',
    categories: ['plot', 'farmhouse'], purposes: ['sale', 'lease'], subjects: ['property'], aspects: ['16:9', '1:1', '9:16'], seconds: 36,
    look: { layout: 'location-badge', font: 'sans', palette: { bg: '#10281c', ink: '#f2f7ef', accent: '#8bc34a' }, frame: 'corner-ticks', textAnim: 'slide', imageAnim: 'pan-right', transition: 'slide' },
    scenes: ['opening', 'location', 'plotSize', 'gallery', 'highlights', 'price', 'contact', 'closing'] }),
  T({ key: 'cinematic-showcase', name: 'Cinematic Showcase', description: 'Letterboxed frames, dramatic titles and slow camera moves.',
    categories: ['villa', 'apartment', 'independent-house', 'farmhouse', 'office'], purposes: ['sale', 'rent', 'lease'], subjects: ['property'], aspects: ['16:9', '9:16', '1:1'], seconds: 52,
    look: { layout: 'letterbox', font: 'serif-caps', palette: { bg: '#000000', ink: '#ffffff', accent: '#e11d48' }, frame: 'letterbox', textAnim: 'typewriter', imageAnim: 'pan-up', transition: 'dissolve' },
    scenes: ['opening', 'intro', 'gallery', 'gallery', 'highlights', 'gallery', 'price', 'contact', 'closing'] }),
  T({ key: 'rental-spotlight', name: 'Rental Spotlight', description: 'Rent, BHK, size and area up front, with a clear call to contact.',
    categories: ['apartment', 'independent-house', 'villa', 'office', 'shop'], purposes: ['rent', 'pg', 'lease'], subjects: ['property'], aspects: ['9:16', '1:1', '16:9'], seconds: 30,
    look: { layout: 'price-badge', font: 'sans-bold', palette: { bg: '#fff7ed', ink: '#1f2937', accent: '#ea580c' }, frame: 'rounded', textAnim: 'pop', imageAnim: 'zoom-out', transition: 'slide' },
    scenes: ['opening', 'price', 'highlights', 'gallery', 'contact'] }),
  T({ key: 'bank-auction-pro', name: 'Bank Auction Pro', description: 'Bank, notice number, reserve price, EMD and date, with the required disclaimer.',
    categories: ['auction'], purposes: [], subjects: ['bankAuction'], aspects: ['16:9', '1:1', '9:16'], seconds: 44,
    look: { layout: 'notice-sheet', font: 'sans-bold', palette: { bg: '#1c1917', ink: '#fafaf9', accent: '#f59e0b' }, frame: 'hazard-line', textAnim: 'rise', imageAnim: 'pan-left', transition: 'wipe' },
    scenes: ['opening', 'auctionBank', 'gallery', 'auctionFinance', 'auctionDates', 'location', 'auctionHow', 'disclaimer', 'closing'] }),
  T({ key: 'signature-premium', name: 'Signature Premium', description: 'The RNI blue-and-white house style, with a strong closing call to action.',
    categories: ['apartment', 'villa', 'independent-house', 'plot', 'office', 'shop', 'warehouse', 'farmhouse', 'auction'], purposes: ['sale', 'rent', 'pg', 'lease'], subjects: ['property', 'bankAuction'], aspects: ['16:9', '9:16', '1:1'], seconds: 40,
    look: { layout: 'brand-bar', font: 'sans', palette: { bg: '#0b3b8f', ink: '#ffffff', accent: '#7cc4ff' }, frame: 'brand-bar', textAnim: 'rise', imageAnim: 'zoom-in', transition: 'fade' },
    scenes: ['opening', 'intro', 'highlights', 'gallery', 'price', 'details', 'contact', 'closing'] }),
];

const byKey = new Map(TEMPLATES.map((t) => [t.key, t]));
const get = (key) => byKey.get(key) || null;

/** True when this template can be used for this subject (a normal property or an auction). */
const fits = (t, facts) => t.subjects.includes(facts.kind) && (facts.kind !== 'property' || !t.purposes.length || t.purposes.includes(facts.purpose));

/** What the picker shows, flagged for the chosen property. */
const catalogue = (facts, disabled = []) => TEMPLATES.map((t) => ({
  key: t.key, name: t.name, description: t.description, categories: t.categories, aspects: t.aspects, seconds: t.seconds, look: t.look,
  enabled: !disabled.includes(t.key),
  suitable: !!facts && fits(t, facts),
  recommended: !!facts && fits(t, facts) && (facts.kind === 'bankAuction' || t.categories.includes(facts.propertyType)),
}));

module.exports = { TEMPLATES, get, fits, catalogue };
