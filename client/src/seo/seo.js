// Page titles, descriptions and sharing tags. Pure functions: a page passes
// what it loaded and gets { title, description, canonical, image, type, jsonLd }
// for useSeo(). Only fields the public API already shows are used here, so a
// private or unpublished detail can never end up in a page's <head> (the pages
// also mark anything that is not live as noindex).
export const SITE_NAME = 'RNI Real Estates';
const DEFAULT_SITE = 'https://www.rnirealestate.com';
const DEFAULT_IMAGE = '/og-default.png';

/** The address pages are filed under. VITE_SITE_URL overrides it per deployment. */
export function siteUrl() {
  const fromEnv = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env.VITE_SITE_URL : '';
  return String(fromEnv || DEFAULT_SITE).replace(/\/+$/, '');
}

const TYPE = {
  apartment: 'Apartment', villa: 'Villa', house: 'House', plot: 'Plot', land: 'Land', commercial: 'Commercial space',
  office: 'Office space', shop: 'Shop', warehouse: 'Warehouse', pg: 'PG', farmhouse: 'Farmhouse', studio: 'Studio',
};
const PURPOSE = { sale: 'for sale', rent: 'for rent', pg: 'PG / co-living', lease: 'for lease' };

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => { const t = clean(s); return t.length <= n ? t : `${t.slice(0, n - 1).replace(/[\s,.;:-]+\S*$/, '')}…`; };
const title = (s) => clean(s).replace(/\b\w/g, (c) => c.toUpperCase());

/** Rupees the way Indian listings write them: 45 Lakh, 1.2 Cr. */
export function rupees(value) {
  const v = Number(value || 0);
  if (!v) return '';
  if (v >= 1e7) return `₹${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (v >= 1e5) return `₹${(v / 1e5).toFixed(2).replace(/\.?0+$/, '')} Lakh`;
  return `₹${v.toLocaleString('en-IN')}`;
}

const absolute = (url, base = siteUrl()) => {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${base}${url.startsWith('/') ? '' : '/'}${url}`;
};

/** Title with the site name added only when it still fits a search result (~60 characters). */
export function withSite(t) {
  const base = clean(t);
  return base.length + SITE_NAME.length + 3 <= 62 ? `${base} | ${SITE_NAME}` : base;
}

function make({ title: t, description, path, image, type = 'website', jsonLd }) {
  const canonical = `${siteUrl()}${path === '/' ? '' : path}` || siteUrl();
  return {
    title: withSite(t), description: clip(description, 158), canonical: path === '/' ? `${siteUrl()}/` : canonical,
    image: absolute(image || DEFAULT_IMAGE), type, ...(jsonLd ? { jsonLd } : {}),
  };
}

/* ------------------------------------------------------------------ pages */

export const HOME = () => make({
  title: 'Buy, Sell & Rent Verified Properties in India',
  description: 'RNI Real Estates Network India: browse verified homes, plots and commercial spaces, and connect with RERA registered agents, builders and trusted home-service partners.',
  path: '/',
});

const STATIC = {
  '/about': ['About us', 'Who we are: RNI Real Estates Network India connects buyers, owners, agents, builders and service partners through verified listings.'],
  '/contact': ['Contact us', 'Talk to the RNI Real Estates team about buying, selling, renting or listing a property. Send an enquiry or call us.'],
  '/agents': ['Verified Real Estate Agents', 'Find RERA registered real estate agents across India. Compare experience, listings and reviews, then connect directly.'],
  '/builders': ['Builders and Developers', 'Explore builders and developers with verified projects. See their ongoing and completed projects and get in touch.'],
  '/projects': ['New Projects and Apartments', 'Browse verified builder projects: apartments, villas and plots, with prices, locations, amenities and RERA details.'],
  '/services': ['Home Services', 'Find trusted home-service professionals: painting, interiors, legal, loans, packers and more, listed by verified providers.'],
};
export const staticPage = (path) => (STATIC[path] ? make({ title: STATIC[path][0], description: STATIC[path][1], path }) : null);

/** The /properties search page. Filters that make a page worth its own title are named in it. */
export function propertiesList({ purpose = 'sale', city = '', type = '' } = {}) {
  const what = type ? `${TYPE[type] || title(type)}s` : 'Properties';
  const how = { sale: 'for Sale', rent: 'for Rent', pg: 'PG & Co-living', lease: 'for Lease' }[purpose] || 'for Sale';
  const where = clean(city);
  const t = where ? `${what} ${how} in ${where}` : `${what} ${how} in India`;
  const query = new URLSearchParams();
  if (purpose && purpose !== 'sale') query.set('purpose', purpose); else if (where) query.set('purpose', 'sale');
  if (where) query.set('city', where);
  if (type) query.set('type', type);
  const qs = query.toString();
  return make({
    title: t,
    description: `Browse ${what.toLowerCase()} ${how.toLowerCase()}${where ? ` in ${where}` : ' across India'}. Verified listings with photos, prices, locality details and direct contact with the lister.`,
    path: `/properties${qs ? `?${qs}` : ''}`,
  });
}

/** A listing. Not a live one (preview by its owner, sold, paused) is not for search engines: see `indexable`. */
export function property(p) {
  const bhk = p.bhk ? `${p.bhk} BHK ` : '';
  const type = TYPE[p.property_type] || title(p.property_type || 'Property');
  const where = [p.locality, p.city].filter(Boolean).join(', ');
  const what = clean(p.title) && clean(p.title).length <= 48 ? clean(p.title) : `${bhk}${type}`.trim();
  const t = `${what}${PURPOSE[p.purpose] ? ` ${PURPOSE[p.purpose]}` : ''}${where ? ` in ${where}` : ''}`;
  const facts = [
    p.built_up_area ? `${Number(p.built_up_area).toLocaleString('en-IN')} ${p.area_unit || 'sqft'}` : '',
    p.price ? `${rupees(p.price)}${p.purpose === 'rent' ? ' per month' : ''}` : '',
    p.furnishing ? title(String(p.furnishing).replace(/[-_]/g, ' ')) : '',
  ].filter(Boolean).join(' · ');
  const body = clean(p.description).split(/(?<=[.!?])\s/)[0] || '';
  const description = [`${bhk}${type}${where ? ` in ${where}` : ''}`, facts, body].filter(Boolean).join('. ').replace(/\.\./g, '.');
  const path = `/property/${p.slug || p.id}`;
  const seo = make({ title: t, description, path, image: p.cover_image, type: 'article' });
  seo.jsonLd = {
    '@context': 'https://schema.org', '@type': 'RealEstateListing', name: clean(p.title) || t, url: seo.canonical,
    ...(seo.image ? { image: seo.image } : {}), description: seo.description,
    ...(p.price ? { offers: { '@type': 'Offer', price: p.price, priceCurrency: 'INR' } } : {}),
    ...(where ? { address: { '@type': 'PostalAddress', addressLocality: p.locality || undefined, addressRegion: p.city } } : {}),
  };
  return seo;
}
/** Only a live listing is for search engines. */
export const indexable = (p) => !!p && p.status === 'active' && !p.preview;

export function project(p) {
  const where = [p.locality, p.city].filter(Boolean).join(', ');
  const from = p.min_price ? ` Prices from ${rupees(p.min_price)}.` : '';
  const seo = make({
    title: `${clean(p.name)}${where ? `, ${where}` : ''}`,
    description: `${clean(p.name)}${p.builder_name ? ` by ${clean(p.builder_name)}` : ''}${where ? ` in ${where}` : ''}.${from} ${clean(p.description).split(/(?<=[.!?])\s/)[0] || 'Project details, floor plans, amenities and RERA information.'}`,
    path: `/project/${p.slug || p.id}`, image: p.cover_image,
  });
  return seo;
}

export function profile(u, id) {
  const role = { agent: 'Real estate agent', builder: 'Builder', owner: 'Property owner', service: 'Service provider' }[u.role] || 'Member';
  const name = clean(u.company_name) || clean(u.name);
  return make({
    title: `${name} — ${role}${u.city ? ` in ${u.city}` : ''}`,
    description: clean(u.about) || `${name} is a ${role.toLowerCase()}${u.city ? ` based in ${u.city}` : ''} on RNI Real Estates. See their listings, experience and reviews.`,
    path: `/profile/${id || u.id}`, image: u.avatar_url,
  });
}

/** A published Community article. `path` is its own address; `cover` a lasting image address. */
export function article(p, { path, cover }) {
  const text = clean(String(p.content || '').replace(/^##\s+/gm, ''));
  const seo = make({ title: p.title, description: text, path, image: cover, type: 'article' });
  const publisher = { '@type': 'Organization', name: SITE_NAME, url: siteUrl() };
  seo.jsonLd = {
    '@context': 'https://schema.org', '@type': 'Article', headline: clip(p.title, 110), description: seo.description,
    mainEntityOfPage: seo.canonical, ...(cover ? { image: seo.image } : {}),
    datePublished: p.published_at, dateModified: p.updated_at || p.published_at,
    author: p.author ? { '@type': 'Person', name: p.author.name } : publisher, publisher,
    ...(p.tags?.length ? { keywords: p.tags.join(', ') } : {}),
  };
  return seo;
}

export function microsite(m) {
  const name = clean(m.title || m.name || m.property?.title || 'Property');
  const where = [m.property?.locality, m.property?.city].filter(Boolean).join(', ');
  return make({
    title: `${name}${where ? ` in ${where}` : ''}`,
    description: clean(m.tagline || m.description || m.property?.description) || `${name}${where ? ` in ${where}` : ''}: photos, floor plans, location and enquiry form.`,
    path: `/site/${m.slug}`, image: m.cover_image || m.property?.cover_image,
  });
}

/** Pages with nothing to index: not found, sign-in, accounts, dashboards. */
export const NOT_FOUND = { title: `Page not found | ${SITE_NAME}`, description: 'The page you are looking for does not exist or has moved. Browse properties, projects and services on RNI Real Estates.', canonical: '', image: '' };
export const PRIVATE_PREFIXES = ['/dashboard', '/staff', '/account', '/rentals', '/login', '/register', '/forgot-password', '/reset-password', '/embed', '/property-microsite', '/community'];
// published Community articles are the one public part of a private prefix
export const isPrivatePath = (pathname) => !pathname.startsWith('/community/article/')
  && PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
export const privateTitle = (pathname) => (pathname.startsWith('/login') || pathname.startsWith('/staff/login') ? `Login | ${SITE_NAME}` : `${SITE_NAME}`);
