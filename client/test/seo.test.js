// SEO-01 and SEO-03: page titles and descriptions, and the hosting rules for unknown addresses.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as SEO from '../src/seo/seo.js';

const SITE = 'https://www.rnirealestate.com';
const flat = {
  id: '1', slug: 'sea-breeze-3bhk-adyar', title: '3 BHK Premium Apartment in Adyar with Sea Breeze', purpose: 'sale', property_type: 'apartment', bhk: 3,
  locality: 'Adyar', city: 'Chennai', built_up_area: 1450, area_unit: 'sqft', price: 18500000, furnishing: 'semi-furnished',
  description: 'Bright corner flat close to the beach. Ready to move in.', cover_image: '/uploads/a.jpg', status: 'active',
  owner_phone: '9999999999', owner_email: 'private@example.com', survey_number: 'S-77',
};

describe('property pages', () => {
  test('title and description are specific and a sensible length', () => {
    const s = SEO.property(flat);
    assert.match(s.title, /Adyar/); assert.match(s.title, /Chennai/); assert.match(s.title, /for sale/);
    assert.ok(s.title.length <= 75, s.title);
    assert.match(s.description, /1,450 sqft/); assert.match(s.description, /1\.85 Cr/); assert.match(s.description, /Adyar, Chennai/);
    assert.ok(s.description.length <= 160, String(s.description.length));
  });

  test('the canonical address is the public site and the listing\'s slug', () => {
    assert.equal(SEO.property(flat).canonical, `${SITE}/property/sea-breeze-3bhk-adyar`);
    assert.equal(SEO.property({ ...flat, slug: undefined }).canonical, `${SITE}/property/1`);
  });

  test('images are absolute and a default is used when there is none', () => {
    assert.equal(SEO.property(flat).image, `${SITE}/uploads/a.jpg`);
    assert.equal(SEO.property({ ...flat, cover_image: '' }).image, `${SITE}/og-default.png`);
    assert.equal(SEO.property({ ...flat, cover_image: 'https://cdn.test/x.jpg' }).image, 'https://cdn.test/x.jpg');
  });

  test('no private detail reaches the tags', () => {
    const s = JSON.stringify(SEO.property(flat));
    for (const secret of ['9999999999', 'private@example.com', 'S-77']) assert.ok(!s.includes(secret), secret);
  });

  test('two different listings never share a title or description', () => {
    const other = SEO.property({ ...flat, slug: 'other', title: '2 BHK Flat in Velachery', bhk: 2, locality: 'Velachery', price: 7500000, built_up_area: 900 });
    const a = SEO.property(flat);
    assert.notEqual(a.title, other.title); assert.notEqual(a.description, other.description);
  });

  test('rent listings say per month; missing fields leave no "undefined" or empty gaps', () => {
    assert.match(SEO.property({ ...flat, purpose: 'rent', price: 25000 }).description, /per month/);
    const bare = SEO.property({ id: '9', title: 'Plot', purpose: 'sale', property_type: 'plot' });
    assert.doesNotMatch(JSON.stringify(bare), /undefined|null|NaN/);
    assert.ok(bare.title.length > 3);
  });

  test('only a live listing is for search engines', () => {
    assert.equal(SEO.indexable(flat), true);
    for (const status of ['pending', 'rejected', 'sold', 'inactive']) assert.equal(SEO.indexable({ ...flat, status }), false, status);
    assert.equal(SEO.indexable({ ...flat, preview: true }), false);
    assert.equal(SEO.indexable(null), false);
  });
});

describe('other pages', () => {
  test('the home page and the directory pages have their own titles and descriptions', () => {
    const titles = new Set(['/', '/about', '/contact', '/agents', '/builders', '/projects', '/services'].map((p) => (p === '/' ? SEO.HOME() : SEO.staticPage(p)).title));
    assert.equal(titles.size, 7);
    assert.equal(SEO.staticPage('/dashboard'), null);
    assert.equal(SEO.HOME().canonical, `${SITE}/`);
  });

  test('the property search is named by what is searched', () => {
    assert.match(SEO.propertiesList({ purpose: 'rent', city: 'Coimbatore' }).title, /for Rent in Coimbatore/);
    assert.match(SEO.propertiesList({ purpose: 'sale', type: 'villa' }).title, /Villas for Sale/);
    assert.equal(SEO.propertiesList({ purpose: 'sale', city: 'Chennai' }).canonical, `${SITE}/properties?purpose=sale&city=Chennai`);
    assert.equal(SEO.propertiesList({}).canonical, `${SITE}/properties`);
  });

  test('projects, profiles and microsites', () => {
    const p = SEO.project({ id: 'p1', slug: 'green-park', name: 'Green Park', builder_name: 'Acme Builders', locality: 'OMR', city: 'Chennai', min_price: 6500000, description: 'Gated community. Clubhouse.' });
    assert.match(p.title, /Green Park/); assert.match(p.description, /Acme Builders/); assert.match(p.description, /65 Lakh/);
    assert.equal(p.canonical, `${SITE}/project/green-park`);
    const u = SEO.profile({ id: 'u1', role: 'agent', name: 'Maya Raman', city: 'Madurai' }, 'u1');
    assert.match(u.title, /Maya Raman/); assert.match(u.title, /Madurai/);
    assert.ok(!JSON.stringify(u).match(/phone|email/i));
    const m = SEO.microsite({ slug: 'sea-breeze', title: 'Sea Breeze', property: { locality: 'Adyar', city: 'Chennai', description: 'Lovely.' } });
    assert.equal(m.canonical, `${SITE}/site/sea-breeze`);
  });

  test('private areas are marked and not-found has its own title', () => {
    for (const p of ['/dashboard', '/dashboard/leads', '/staff/login', '/login', '/register/owner', '/account/settings', '/rentals/x', '/embed/map/1', '/reset-password']) assert.equal(SEO.isPrivatePath(p), true, p);
    for (const p of ['/', '/properties', '/property/x', '/site/x', '/dashboards-are-fun', '/projects']) assert.equal(SEO.isPrivatePath(p), false, p);
    assert.match(SEO.NOT_FOUND.title, /not found/i);
  });

  test('titles stay within a search result when the name allows', () => {
    assert.match(SEO.withSite('Short title'), /\| RNI Real Estates$/);
    assert.ok(!SEO.withSite('A very long title that would run past what a search result can show comfortably').includes('RNI Real Estates'));
  });
});

describe('hosting: unknown addresses answer 404, known ones keep working', () => {
  const app = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const spa = vercel.rewrites.filter((r) => r.destination === '/index.html').map((r) => new RegExp(`^${r.source}$`));
  const served = (path) => path === '/' || spa.some((re) => re.test(path));

  test('every top-level route in the app is covered by a rewrite', () => {
    const top = new Set([...app.matchAll(/<Route path="\/([^"/:*]+)/g)].map((m) => m[1]));
    assert.ok(top.size >= 15, [...top].join(','));
    for (const t of top) assert.ok(served(`/${t}`) && served(`/${t}/anything`), `/${t} would answer 404`);
  });

  test('example deep links still work', () => {
    for (const p of ['/', '/properties', '/property/sea-breeze-3bhk', '/project/green-park', '/site/sea-breeze', '/embed/map/abc', '/dashboard/leads', '/staff/login', '/forgot-password', '/reset-password', '/bank-auction-properties/x', '/profile/65f', '/service/painting']) assert.ok(served(p), p);
  });

  test('unknown addresses are not rewritten, so the host answers 404', () => {
    for (const p of ['/nothing-here', '/properties-old', '/admin', '/wp-login.php', '/dashboardx', '/uploads/x']) assert.ok(!served(p), p);
  });

  test('the sitemap is forwarded to the API and robots.txt is a static file', () => {
    assert.ok(vercel.rewrites.some((r) => r.source === '/sitemap.xml' && /\/api\/seo\/sitemap\.xml$/.test(r.destination)));
    const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
    assert.match(robots, /^Sitemap: https:\/\/www\.rnirealestate\.com\/sitemap\.xml$/m);
    for (const p of ['dashboard', 'staff', 'login', 'register', 'account', 'embed/']) assert.match(robots, new RegExp(`^Disallow: /${p}`, 'm'));
    for (const p of ['properties', 'property', 'project', 'site', 'assets']) assert.doesNotMatch(robots, new RegExp(`^Disallow: /${p}(/|$)`, 'm'));
  });

  test('the build makes a 404.html from the app page', () => {
    assert.match(readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8'), /404\.html/);
  });

  test('the Phase 1 security headers are still there, and /embed stays frameable', () => {
    const rule = (src) => vercel.headers.find((h) => h.source === src);
    assert.match(rule('/embed/(.*)').headers[0].value, /frame-ancestors \*/);
    const all = rule('/(.*)').headers.map((h) => h.key);
    for (const k of ['Strict-Transport-Security', 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy']) assert.ok(all.includes(k), k);
    assert.ok(rule('/((?!embed/).*)').headers.some((h) => h.key === 'X-Frame-Options'));
  });
});
