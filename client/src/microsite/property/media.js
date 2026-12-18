// Small helpers shared by the sections that pick from a listing's photos and
// by the builder's settings panel, so both agree on what "this property's
// images" means. Everything here reads real listing/microsite data only.

/** Every distinct photo on the listing, cover first. */
export function propertyImages(p) {
  const urls = [p?.cover_image, ...(p?.images || []).map((i) => i?.url)].filter(Boolean);
  return [...new Set(urls)];
}

export const HERO_SLIDE_LIMIT = 3;

/** The hero's background slides: the images picked in the builder if any,
 *  otherwise the listing's own first photos. Never more than HERO_SLIDE_LIMIT. */
export function heroSlides(p, settings = {}) {
  const chosen = Array.isArray(settings.images) ? settings.images.filter(Boolean) : [];
  const urls = chosen.length ? chosen : [settings.backgroundImage, ...propertyImages(p)].filter(Boolean);
  return [...new Set(urls)].slice(0, HERO_SLIDE_LIMIT);
}

export const BROCHURE_FILE_LIMIT = 8;
export const BROCHURE_KINDS = [
  ['brochure', 'Brochure'], ['price-sheet', 'Price sheet'], ['floor-plan', 'Floor plan'],
  ['layout', 'Layout'], ['specification', 'Specifications'], ['other', 'Other'],
];
export const brochureKindLabel = (key) => BROCHURE_KINDS.find(([k]) => k === key)?.[1] || 'Download';

/** What the Download Brochure section offers: the files the lister added, then the
 *  listing's floor plan unless it is already listed or switched off. Only real
 *  http(s) addresses are ever offered. */
export function brochureFiles(p, data = {}) {
  const own = (Array.isArray(data.files) ? data.files : [])
    .filter((f) => f && typeof f === 'object' && /^https?:\/\//i.test(String(f.url || '').trim()))
    .slice(0, BROCHURE_FILE_LIMIT)
    .map((f) => ({
      label: String(f.label || '').trim() || 'Download',
      url: String(f.url).trim(),
      kind: BROCHURE_KINDS.some(([k]) => k === f.kind) ? f.kind : 'other',
    }));
  const plan = p?.floor_plan_url;
  if (plan && data.includeFloorPlan !== false && !own.some((f) => f.url === plan)) {
    own.push({ label: 'Floor plan', url: plan, kind: 'floor-plan' });
  }
  return own;
}

export const HOTSPOT_LIMIT = 12;
export const HOTSPOT_IMAGE_LIMIT = 4;

/** Area of the property a point marks. Must match the server's list in
 *  server/src/services/micrositeSchema.js. */
export const HOTSPOT_CATEGORIES = [
  ['', 'General'], ['living', 'Living room'], ['bedroom', 'Bedroom'], ['kitchen', 'Kitchen'], ['dining', 'Dining'],
  ['balcony', 'Balcony'], ['bathroom', 'Bathroom'], ['study', 'Study'], ['amenity', 'Amenity'], ['other', 'Other'],
];
export const hotspotCategoryLabel = (key) => HOTSPOT_CATEGORIES.find(([k]) => k === key)?.[1] || '';

const clampPct = (n) => Math.min(100, Math.max(0, Number(n) || 0));

/** Image Mapping points as saved by the builder — x/y are percentages of the
 *  image's width/height, so they stay put at any rendered size. Points saved
 *  before categories and photos existed read back with both empty. */
export function normalizeHotspots(hotspots) {
  if (!Array.isArray(hotspots)) return [];
  return hotspots
    .filter((h) => h && typeof h === 'object')
    .slice(0, HOTSPOT_LIMIT)
    .map((h) => ({
      x: clampPct(h.x),
      y: clampPct(h.y),
      label: h.label || '',
      description: h.description || '',
      category: HOTSPOT_CATEGORIES.some(([k]) => k === h.category) ? h.category : '',
      images: Array.isArray(h.images) ? h.images.filter((u) => typeof u === 'string' && u).slice(0, HOTSPOT_IMAGE_LIMIT) : [],
    }));
}

/** The image an Image Mapping section draws its points on: the one picked in
 *  the builder, else the floor plan, else the cover photo. */
export function imageMapSource(p, data = {}) {
  return data.image || p?.floor_plan_url || propertyImages(p)[0] || '';
}

/** A gallery's photos: the ones the lister chose (that the listing still has),
 *  in their order; without a choice, all of them. */
export function galleryImages(p, data = {}) {
  const all = p.images?.length ? p.images.map((i) => i.url) : (p.cover_image ? [p.cover_image] : []);
  const chosen = (Array.isArray(data.images) ? data.images : []).filter((src) => all.includes(src));
  return chosen.length ? chosen : all;
}

export const galleryCaption = (data, src) => (Array.isArray(data?.captions) ? data.captions.find((c) => c?.src === src)?.caption : '') || '';

// the footer's links: [sectionData key, name]
export const FOOTER_LINKS = [['websiteUrl', 'Website'], ['facebookUrl', 'Facebook'], ['instagramUrl', 'Instagram'], ['youtubeUrl', 'YouTube']];

// a single picture's height limit; full width has none
export const PICTURE_HEIGHT = { small: 280, medium: 480 };

export const TILE_SCALE = { small: 0.65, large: 1.5 };
