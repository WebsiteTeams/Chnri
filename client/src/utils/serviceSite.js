// The service microsite: turning a form into a preview, colours, contact links
// and the page's search/sharing details. Pure, so it can be tested.
import { safeUrl } from './safeUrl.js';

export const OFFERING_BLANK = {
  title: '', category: '', description: '', tagline: '', price_from: '', price_unit: 'starting', pricing_note: '', city: 'Chennai',
  cover_image: '', gallery: [], features: [], process_steps: [], inclusions: [], service_areas: [], working_hours: '', packages: [], faqs: [], provider_name: '', logo: '', experience_years: '', brand_color: '', status: 'active',
  contact: { phone: '', whatsapp: '', email: '', website: '', location: '', hide_account_phone: false },
  social: { facebook: '', instagram: '', linkedin: '', youtube: '' },
};

/** A saved listing → form values. */
export function toForm(saved) {
  const out = { ...OFFERING_BLANK };
  for (const key of Object.keys(OFFERING_BLANK)) if (saved[key] !== null && saved[key] !== undefined) out[key] = saved[key];
  out.contact = { ...OFFERING_BLANK.contact, ...saved.contact };
  out.social = { ...OFFERING_BLANK.social, ...saved.social };
  out.packages = out.packages.map((p) => ({ name: p.name || '', price: p.price ?? '', unit: p.unit || '', text: p.text || '' }));
  return out;
}

const filledBlocks = (list) => list.filter((b) => b.title.trim() || b.text?.trim());
const filledLines = (list) => list.map((l) => l.trim()).filter(Boolean);
const lists = (f) => ({
  gallery: f.gallery.filter(Boolean),
  features: filledBlocks(f.features),
  process_steps: filledBlocks(f.process_steps),
  inclusions: filledLines(f.inclusions),
  service_areas: filledLines(f.service_areas),
  packages: f.packages.filter((p) => p.name.trim() || p.text.trim() || p.price !== ''),
  faqs: f.faqs.filter((q) => q.question.trim() || q.answer.trim()),
});

/** Form values → request body. Every field is sent, so clearing one sticks. */
export const toPayload = (f) => ({ ...f, ...lists(f) });

/** What the microsite would show for unsaved form values. Verification is never
 *  claimed in a preview: only the server can say that. */
export function previewSite(f, user = {}, saved = null) {
  const name = f.provider_name || user.company_name || user.name || 'Your business';
  const phone = f.contact.phone || (f.contact.hide_account_phone ? null : user.phone || null);
  const experience = f.experience_years === '' ? user.experience_years ?? null : Number(f.experience_years);
  return {
    ...f,
    ...lists(f),
    id: saved?.id || null,
    preview: true,
    price_from: f.price_from === '' ? null : Number(f.price_from),
    provider: {
      name, contact_person: user.name, avatar: f.logo || user.avatar_url || null, about: user.about || null,
      profession: null, experience_years: experience, verified: false, credentials: [],
    },
    contact: {
      phone, whatsapp: f.contact.whatsapp || null, email: f.contact.email || null,
      website: f.contact.website || null, location: f.contact.location || f.city || null,
    },
    related: [],
  };
}

/** Text colour that stays readable on a background of `hex`, and whether `hex`
 *  itself is dark enough to be used for text on white. */
export function brandColours(hex) {
  const colour = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#0e2a4e';
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const onWhite = 1.05 / (luminance + 0.05);
  const onInk = (luminance + 0.05) / 0.0603; // contrast against #0f1b2d
  return { brand: colour, onBrand: onWhite >= onInk ? '#ffffff' : '#0f1b2d', accentText: onWhite >= 4.5 ? colour : '#0e2a4e' };
}

const digits = (v) => String(v || '').replace(/\D/g, '');
export const telLink = (phone) => (digits(phone) ? `tel:${String(phone).replace(/[^\d+]/g, '')}` : null);
export function whatsappLink(number, title) {
  let n = digits(number);
  if (n.length === 10) n = `91${n}`;
  return n.length >= 11 ? `https://wa.me/${n}?text=${encodeURIComponent(`Hi, I am interested in "${title}".`)}` : null;
}
export const mapLink = (location) => (location ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}` : null);
export const webLink = (v) => (v && /^https?:\/\//i.test(v) ? safeUrl(v) : null) || null;

/** The sections this listing has content for, in page order. */
export function sectionsOf(site) {
  return [
    ['home', 'Home', true],
    ['about', 'About', true],
    ['services', 'Services', site.related?.length > 0],
    ['why', 'Why choose us', site.features?.length > 0],
    ['gallery', 'Gallery', site.gallery?.length > 0 || site.preview],
    ['process', 'How it works', site.process_steps?.length > 0],
    ['pricing', 'Pricing', true],
    ['faq', 'FAQ', site.faqs?.length > 0],
    ['contact', 'Contact', true],
  ].filter(([, , shown]) => shown).map(([id, label]) => ({ id, label }));
}

const absolute = (url, origin) => (!url ? null : /^https?:\/\//i.test(url) ? url : `${origin}${url.startsWith('/') ? '' : '/'}${url}`);

/** Title, description, canonical address, sharing image and structured data.
 *  Only facts on the page are described: no ratings, no invented prices. */
export function seoFor(site, origin) {
  const name = site.provider?.name || 'Service provider';
  const description = String(site.tagline || site.description || `${site.category}${site.city ? ` in ${site.city}` : ''} by ${name}`)
    .replace(/\s+/g, ' ').trim().slice(0, 160);
  const canonical = `${origin}/service/${site.slug || site.id}`;
  const image = absolute(site.cover_image, origin);
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Service', name: site.title, serviceType: site.category, description, url: canonical,
    ...(image ? { image } : {}),
    ...(site.city ? { areaServed: site.city } : {}),
    provider: { '@type': 'Organization', name, ...(site.contact?.website ? { url: site.contact.website } : {}), ...(site.contact?.phone ? { telephone: site.contact.phone } : {}) },
    ...(site.price_from > 0 ? { offers: { '@type': 'Offer', priceCurrency: 'INR', priceSpecification: { '@type': 'PriceSpecification', minPrice: site.price_from, priceCurrency: 'INR' } } } : {}),
  };
  return { title: `${site.title} · ${name}`, description, canonical, image, jsonLd };
}
