// What a microsite may contain. Everything a builder sends is checked here
// before anything stored is touched.
const { z } = require('zod');
const { isSafeUrl, UNSAFE_URL_MESSAGE } = require('../utils/safeUrl');

// the keys of client/src/microsite/property/registry.js
const SECTION_TYPES = [
  'hero', 'splitHero', 'overview', 'highlights', 'imageMap', 'gallery', 'masonryGallery', 'amenities', 'floorPlan',
  'location', 'ownerInfo', 'pricing', 'enquiryForm', 'callCta', 'whatsappCta', 'siteVisitCta', 'brochureCta',
  'testimonials', 'faq', 'text', 'image', 'imageText', 'divider', 'spacer', 'footer',
];
const TEMPLATE_IDS = ['property-showcase', 'premium-luxury', 'modern-real-estate', 'lead-generation', 'editorial', 'custom'];
const MAX_SECTIONS = 60;
const MAX_SECTION_BYTES = 20 * 1024;

// keys whose string values are used as addresses (image, images, backgroundImage, buttonLink …)
const URL_KEY = /(image|images|link|url|src|href)$/i;

/** The first unsafe address anywhere inside `value`, as a dotted path, or null. */
function unsafeUrlPath(value, key = '', path = '', depth = 0) {
  if (depth > 6) return path;
  if (typeof value === 'string') return URL_KEY.test(key) && !isSafeUrl(value) ? path : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const bad = unsafeUrlPath(value[i], key, `${path}.${i}`, depth + 1);
      if (bad) return bad;
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const bad = unsafeUrlPath(v, k, path ? `${path}.${k}` : k, depth + 1);
      if (bad) return bad;
    }
  }
  return null;
}

const bag = z.record(z.any()).optional().default({});

const sectionInput = z.object({
  sectionType: z.enum(SECTION_TYPES, { errorMap: () => ({ message: 'Unknown section type' }) }),
  // No .default() on purpose — omitted means "where it is in the list".
  sectionOrder: z.number().int().min(0).max(1000).optional(),
  isVisible: z.boolean().default(true),
  sectionData: bag,
  settings: bag,
}).superRefine((s, ctx) => {
  const content = { sectionData: s.sectionData, settings: s.settings };
  if (Buffer.byteLength(JSON.stringify(content)) > MAX_SECTION_BYTES) {
    ctx.addIssue({ code: 'custom', message: 'This section holds too much content' });
    return;
  }
  const bad = unsafeUrlPath(content);
  if (bad) ctx.addIssue({ code: 'custom', path: bad.split('.'), message: UNSAFE_URL_MESSAGE });
});

const sectionsInput = z.array(sectionInput)
  .min(1, 'A microsite needs at least one section')
  .max(MAX_SECTIONS, `A microsite can have at most ${MAX_SECTIONS} sections`);

const color = z.string().regex(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i, 'Use a hex colour such as #0e2a4e');
const address = z.string().max(400).refine(isSafeUrl, UNSAFE_URL_MESSAGE);

const themeInput = z.object({
  primaryColor: color.optional(),
  secondaryColor: color.optional(),
  backgroundColor: color.optional(),
  textColor: color.optional(),
  buttonStyle: z.enum(['solid', 'outline', 'pill']).optional(),
  borderRadius: z.enum(['none', 'sm', 'md', 'lg', 'full']).optional(),
  fontStyle: z.enum(['classic', 'modern', 'editorial']).optional(),
  sectionSpacing: z.enum(['compact', 'normal', 'spacious']).optional(),
}).partial();

const navbarInput = z.object({
  showLogo: z.boolean().optional(),
  logoUrl: address.optional(),
  ctaLabel: z.string().max(40).optional(),
  ctaLink: address.optional(),
  background: color.optional(),
  sticky: z.boolean().optional(),
  items: z.array(z.object({
    key: z.string().max(40),
    label: z.string().max(60), // may be empty while it is being retyped
    visible: z.boolean().default(true),
    order: z.number().int().default(0),
  })).max(30).optional(),
}).partial();

const slugInput = z.string().trim().min(2, 'The address is too short').max(240)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lower-case letters, numbers and single hyphens');

const revisionInput = z.number().int().min(0);

module.exports = {
  SECTION_TYPES, TEMPLATE_IDS, sectionInput, sectionsInput, themeInput, navbarInput, slugInput, revisionInput, unsafeUrlPath,
};
