// SEO-02: sitemap.xml and robots.txt come from the API and list only public pages.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Property = require('../src/models/Property');
const Project = require('../src/models/Project');
const ServiceOffering = require('../src/models/ServiceOffering');
const Microsite = require('../src/models/Microsite');
const User = require('../src/models/User');

let owner; let builder; let xml; let urls;
const get = () => h.api('GET', '/seo/sitemap.xml');
const locs = (text) => [...text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
const SITE = 'https://www.example-rni.test';

before(async () => {
  await h.start();
  process.env.SITE_URL = SITE;
  owner = await h.makeUser('owner');
  builder = await h.makeUser('builder');
  const slug = (n) => `${n}-${process.pid}`;
  global.fx = {
    live: await h.makeProperty(owner, { slug: slug('live-flat'), city: 'Chennai' }),
    amp: await h.makeProperty(owner, { slug: slug('rock-&-roll'), city: 'Tiruchi & Co' }),
    pending: await h.makeProperty(owner, { slug: slug('pending-flat'), status: 'pending' }),
    rejected: await h.makeProperty(owner, { slug: slug('rejected-flat'), status: 'rejected' }),
    sold: await h.makeProperty(owner, { slug: slug('sold-flat'), status: 'sold' }),
    inactive: await h.makeProperty(owner, { slug: slug('paused-flat'), status: 'inactive' }),
  };
  const suspended = await h.makeUser('owner', { status: 'suspended' });
  const unapproved = await h.makeUser('owner', { approvalStatus: 'pending' });
  global.fx.fromSuspended = await h.makeProperty(suspended, { slug: slug('suspended-owner') });
  global.fx.fromUnapproved = await h.makeProperty(unapproved, { slug: slug('unapproved-owner') });
  global.fx.project = await Project.create({ builder: builder._id, name: 'Verified Towers', slug: slug('verified-towers'), verificationStatus: 'verified', locality: 'Adyar', city: 'Chennai' });
  global.fx.draftProject = await Project.create({ builder: builder._id, name: 'Draft Towers', slug: slug('draft-towers'), verificationStatus: 'submitted', locality: 'Adyar', city: 'Chennai' });
  global.fx.service = await ServiceOffering.create({ user: owner._id, title: 'Painting', slug: slug('painting-service'), category: 'painting', status: 'active', city: 'Chennai' }).catch(() => null);
  global.fx.agent = await h.makeUser('agent');
  global.fx.pendingAgent = await h.makeUser('agent', { approvalStatus: 'pending' });
  const site = (extra) => Microsite.create({ createdBy: owner._id, status: 'published', ...extra });
  global.fx.siteLive = await site({ slug: slug('site-live'), property: global.fx.live._id });
  global.fx.siteDraft = await site({ slug: slug('site-draft'), property: (await h.makeProperty(owner, { slug: slug('draft-site-flat') }))._id, status: 'draft' });
  global.fx.sitePending = await site({ slug: slug('site-pending'), property: global.fx.pending._id });
  const r = await get();
  xml = r.text; urls = locs(xml); global.fx.res = r;
});
after(async () => { delete process.env.SITE_URL; delete global.fx; await h.stop(); });
const has = (path) => urls.includes(`${SITE}${path}`);

describe('sitemap.xml', () => {
  test('answers 200 with XML and a short cache time', () => {
    assert.equal(global.fx.res.status, 200);
    assert.match(global.fx.res.headers.get('content-type'), /application\/xml/);
    assert.match(global.fx.res.headers.get('cache-control'), /max-age/);
    assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.match(xml, /<\/urlset>\n$/);
  });

  test('lists the main public pages', () => {
    for (const p of ['/', '/properties', '/projects', '/agents', '/builders', '/services', '/bank-auction-properties', '/about', '/contact']) assert.ok(has(p), p);
  });

  test('lists live listings and not pending, rejected, sold, paused or deleted ones', async () => {
    assert.ok(has(`/property/${global.fx.live.slug}`));
    for (const k of ['pending', 'rejected', 'sold', 'inactive']) assert.ok(!has(`/property/${global.fx[k].slug}`), k);
    const gone = await h.makeProperty(owner, { slug: `gone-${process.pid}` });
    await Property.deleteOne({ _id: gone._id });
    assert.ok(!(await get()).text.includes(`gone-${process.pid}`));
  });

  test('listings of suspended or unapproved accounts are left out', () => {
    assert.ok(!has(`/property/${global.fx.fromSuspended.slug}`));
    assert.ok(!has(`/property/${global.fx.fromUnapproved.slug}`));
  });

  test('only verified projects, public services and approved agents are listed', () => {
    assert.ok(has(`/project/${global.fx.project.slug}`));
    assert.ok(!has(`/project/${global.fx.draftProject.slug}`));
    if (global.fx.service) assert.ok(has(`/service/${global.fx.service.slug}`));
    assert.ok(has(`/profile/${global.fx.agent._id}`));
    assert.ok(!has(`/profile/${global.fx.pendingAgent._id}`));
    assert.ok(!has(`/profile/${owner._id}`), 'owner accounts have no listed profile');
  });

  test('a microsite is listed only when published and its listing is public', () => {
    assert.ok(has(`/site/${global.fx.siteLive.slug}`));
    assert.ok(!has(`/site/${global.fx.siteDraft.slug}`));
    assert.ok(!has(`/site/${global.fx.sitePending.slug}`));
  });

  test('city and purpose pages are listed for cities that have live listings', () => {
    assert.ok(has('/properties?purpose=sale&city=Chennai'));
    assert.ok(has('/properties?purpose=rent&city=Chennai'));
    assert.ok(has('/properties?purpose=sale'));
  });

  test('private areas are never listed', () => {
    for (const bad of ['/dashboard', '/admin', '/login', '/register', '/forgot-password', '/reset-password', '/staff', '/account', '/rentals', '/embed', '/property-microsite']) {
      assert.ok(!urls.some((u) => u.startsWith(`${SITE}${bad}`)), bad);
    }
  });

  test('every address is https, unique, absolute and correctly escaped', () => {
    assert.ok(urls.length > 10);
    assert.ok(urls.every((u) => u.startsWith('https://')));
    assert.equal(new Set(urls).size, urls.length, 'no duplicates');
    assert.ok(!/<loc>[^<]*[&](?!amp;|lt;|gt;|apos;|quot;)/.test(xml), 'every & is escaped');
    assert.ok(urls.some((u) => u.includes('Tiruchi%20%26%20Co')), 'a city with & is percent-encoded in the address');
    assert.ok(xml.includes('&amp;city='), 'the query separator is escaped in XML');
    assert.match(xml, /<lastmod>\d{4}-\d\d-\d\dT[\d:.]+Z<\/lastmod>/);
  });

  test('without a site address it answers 503 rather than listing relative paths', async () => {
    const saved = { s: process.env.SITE_URL, c: process.env.CLIENT_URL };
    delete process.env.SITE_URL; process.env.CLIENT_URL = '';
    try { assert.equal((await get()).status, 503); } finally { process.env.SITE_URL = saved.s; process.env.CLIENT_URL = saved.c; }
  });

  test('the address base falls back to CLIENT_URL when SITE_URL is not set', async () => {
    const saved = process.env.SITE_URL; delete process.env.SITE_URL;
    try { assert.ok(locs((await get()).text).every((u) => u.startsWith(process.env.CLIENT_URL.split(',')[0].replace(/\/+$/, '')))); } finally { process.env.SITE_URL = saved; }
  });
});

describe('robots.txt', () => {
  test('allows the public site, blocks private areas, and names the sitemap', async () => {
    const r = await h.api('GET', '/seo/robots.txt');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/plain/);
    assert.match(r.text, /^User-agent: \*\nAllow: \//);
    for (const p of ['/dashboard', '/staff', '/login', '/register', '/reset-password', '/account', '/embed/']) assert.match(r.text, new RegExp(`Disallow: ${p}\\n`), p);
    assert.match(r.text, new RegExp(`Sitemap: ${SITE}/sitemap\\.xml`));
    for (const p of ['/properties', '/property', '/project', '/site', '/uploads', '/assets']) assert.ok(!new RegExp(`Disallow: ${p}(\\n|/)`).test(r.text), `${p} must stay crawlable`);
  });
});
