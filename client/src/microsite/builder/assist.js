// Helpers behind the template picker and the builder: section descriptions and
// search, colour palettes, and suggestions for a stronger page. All pure.

export const SECTION_INFO = {
  hero: 'Full-width photo with your title',
  splitHero: 'Title beside a photo',
  overview: 'About the property and key facts',
  highlights: 'Your best selling points',
  imageMap: 'Numbered points on a picture or plan',
  gallery: 'Photos in an even grid',
  masonryGallery: 'Photos in a staggered wall',
  amenities: 'What the property offers',
  floorPlan: 'The layout drawing',
  location: 'Where it is',
  ownerInfo: 'Who is selling or building',
  pricing: 'Price and charges',
  enquiryForm: 'Collect names and numbers',
  callCta: 'A big call button',
  whatsappCta: 'Start a WhatsApp chat',
  siteVisitCta: 'Ask visitors to book a visit',
  brochureCta: 'Offer the brochure',
  testimonials: 'What buyers say',
  faq: 'Common questions answered',
  text: 'Your own words',
  image: 'A single picture',
  imageText: 'A picture with words beside it',
  divider: 'A thin separating line',
  spacer: 'Some breathing room',
  footer: 'Closing contact details',
};

/** `entries` are [type, { label, group }] pairs; every typed word must match. */
export function filterSections(entries, query) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter(([type, v]) => {
    const text = `${v.label} ${v.group} ${SECTION_INFO[type] || ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export const countByType = (sections) => sections.reduce((all, s) => ({ ...all, [s.sectionType]: (all[s.sectionType] || 0) + 1 }), {});

/** The section `step` places away (-1 above, 1 below), or null at either end. */
export function neighbourId(sections, id, step) {
  const at = sections.findIndex((s) => s._localId === id);
  return at < 0 ? null : sections[at + step]?._localId || null;
}

export const PALETTES = [
  { id: 'navy', label: 'Navy & Gold', primaryColor: '#0e2a4e', secondaryColor: '#e4a11b', backgroundColor: '#ffffff', textColor: '#111827' },
  { id: 'forest', label: 'Forest', primaryColor: '#14432f', secondaryColor: '#c9a45c', backgroundColor: '#f7f6f1', textColor: '#17211b' },
  { id: 'ocean', label: 'Ocean', primaryColor: '#0b4f6c', secondaryColor: '#17b3a3', backgroundColor: '#ffffff', textColor: '#102a35' },
  { id: 'terracotta', label: 'Terracotta', primaryColor: '#7c2d12', secondaryColor: '#ea8c55', backgroundColor: '#fbf6f1', textColor: '#2a1a12' },
  { id: 'plum', label: 'Plum', primaryColor: '#3b1d5a', secondaryColor: '#e0a3c8', backgroundColor: '#ffffff', textColor: '#1f1530' },
  { id: 'charcoal', label: 'Charcoal', primaryColor: '#18181b', secondaryColor: '#d4af37', backgroundColor: '#fafafa', textColor: '#18181b' },
];

const sameColor = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();

/** A new primary colour. The navbar follows only if it was already tied to the
 *  old one, so a deliberately plain white or cream bar stays plain. */
export function withAccent(theme, navbar, color) {
  if (!color) return { theme, navbar };
  const branded = sameColor(navbar?.background, theme?.primaryColor);
  return {
    theme: { ...theme, primaryColor: color },
    navbar: branded ? { ...navbar, background: color } : navbar,
  };
}

export const matchesPalette = (theme, p) => ['primaryColor', 'secondaryColor', 'backgroundColor', 'textColor']
  .every((k) => sameColor(theme?.[k], p[k]));

/** All four colours at once, as one change to the builder's document. */
export function applyPalette(doc, p) {
  const { theme, navbar } = withAccent(doc.theme, doc.navbar, p.primaryColor);
  const { secondaryColor, backgroundColor, textColor } = p;
  return { ...doc, theme: { ...theme, secondaryColor, backgroundColor, textColor }, navbar };
}

const blank = (v) => !String(v ?? '').trim();
const LISTS = { highlights: ['items'], testimonials: ['items'], faq: ['items'] };

function isEmpty(section) {
  const data = section.sectionData || {};
  if (section.sectionType === 'text') return blank(data.text);
  if (!LISTS[section.sectionType]) return false;
  const items = Array.isArray(data.items) ? data.items : [];
  return items.every((i) => (typeof i === 'string' ? blank(i) : Object.values(i || {}).every(blank)));
}

const LEAD = ['enquiryForm', 'callCta', 'whatsappCta', 'siteVisitCta'];

/** What would make this page better. Advice only: nothing here blocks saving
 *  or publishing. `add` names a section to add, `open` one to go and fill in. */
export function suggestions(sections, { hasPhotos = false, labelFor = (t) => t } = {}) {
  const shown = sections.filter((s) => s.isVisible !== false);
  const has = (...types) => shown.some((s) => types.includes(s.sectionType));
  const out = [];
  if (!has('hero', 'splitHero')) out.push({ key: 'hero', text: 'Open with a hero so visitors see the property first', add: 'hero' });
  if (!has(...LEAD)) out.push({ key: 'lead', text: 'Give visitors a way to contact you', add: 'enquiryForm' });
  if (hasPhotos && !has('gallery', 'masonryGallery')) out.push({ key: 'gallery', text: 'Show your photos in a gallery', add: 'gallery' });
  if (!has('location')) out.push({ key: 'location', text: 'Tell visitors where it is', add: 'location' });
  for (const s of shown) {
    if (isEmpty(s)) out.push({ key: `empty:${s._localId}`, text: `${labelFor(s.sectionType)} has no content yet`, open: s._localId });
  }
  return out;
}
