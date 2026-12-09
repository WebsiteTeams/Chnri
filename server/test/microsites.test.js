// Microsites: safe saving, revisions, draft/published separation, ownership and
// preview rights, public privacy, link safety, plot-map sync and staff tools.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const h = require('./helpers');
const User = require('../src/models/User');
const Property = require('../src/models/Property');
const Project = require('../src/models/Project');
const Microsite = require('../src/models/Microsite');
const MicrositeSection = require('../src/models/MicrositeSection');
const PublishedMap = require('../src/models/PublishedMap');
const AuditLog = require('../src/models/AuditLog');

const { api } = h;
const u = {};
const t = {};
let seq = 0;

const hero = (title, extra = {}) => ({ sectionType: 'hero', sectionData: { title }, settings: {}, ...extra });
const BASE = () => [hero('Original'), { sectionType: 'gallery' }, { sectionType: 'footer' }];

before(async () => {
  await h.start();
  await Promise.all([Microsite.init(), MicrositeSection.init()]);
  const make = async (key, role, extra) => { u[key] = await h.makeUser(role, { name: `Person ${key}`, ...extra }); };
  await make('admin', 'admin');
  await make('owner', 'owner');
  await make('other', 'owner');
  await make('buyer', 'buyer');
  await make('builder', 'builder');
  await make('emp', 'employee', { managedPortals: ['owner'] });
  await make('empB', 'employee', { managedPortals: ['builder'] });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

const listing = (owner = u.owner, extra = {}) => h.makeProperty(owner, extra);
const project = (extra = {}) => {
  seq += 1;
  return Project.create({ builder: u.builder._id, name: `Site Project ${seq}`, slug: `site-project-${seq}-${process.pid}`, locality: 'OMR', city: 'Chennai', verificationStatus: 'verified', ...extra });
};
const create = (entity, { token = t.owner, type = 'property', ...extra } = {}) => api('POST', '/microsites', {
  token, body: { entity_type: type, entity_id: String(entity._id), template_id: 'custom', sections: BASE(), ...extra },
});
async function site(owner = u.owner, token = t.owner, extra = {}) {
  const p = await listing(owner);
  const r = await create(p, { token, ...extra });
  assert.equal(r.status, 201, r.text);
  return { p, m: r.json.data.microsite, id: r.json.data.microsite.id };
}
const get = (id, token = t.owner) => api('GET', `/microsites/${id}`, { token });
const save = (id, body, token = t.owner) => api('PUT', `/microsites/${id}/draft`, { token, body });
const publish = (id, body = {}, token = t.owner) => api('POST', `/microsites/${id}/publish`, { token, body });
const titles = (r) => r.json.data.sections.map((s) => s.sectionData?.title || s.sectionType); // empty bags are not stored
const stored = async (id) => {
  const m = await Microsite.findById(id).lean();
  return MicrositeSection.find({ microsite: id, batch: m.sectionBatch || null }).sort({ sectionOrder: 1 }).lean();
};

/* ---------------------------------------------------------------- create */
describe('creation', () => {
  test('property and project microsites are created once each, even when submitted twice at once', async () => {
    const p = await listing();
    const results = await Promise.all([create(p), create(p), create(p)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
    assert.equal(await Microsite.countDocuments({ property: p._id }), 1);
    const pr = await project();
    assert.equal((await create(pr, { token: t.builder, type: 'project' })).status, 201);
    assert.equal((await create(pr, { token: t.builder, type: 'project' })).status, 409);
  });

  test('invalid template, sections and addresses are refused and nothing is created', async () => {
    const p = await listing();
    for (const body of [
      { template_id: 'nope' }, { sections: [] }, { sections: [{ sectionType: 'mystery' }] },
      { sections: Array.from({ length: 61 }, () => ({ sectionType: 'divider' })) },
      { sections: [hero('x', { sectionData: { title: 'x'.repeat(30000) } })] },
      { slug: 'Not A Slug' }, { slug: 'a--b' }, { theme: { primaryColor: 'red;}body{display:none' } },
    ]) {
      assert.equal((await create(p, body)).status, 422, JSON.stringify(body).slice(0, 80));
    }
    assert.equal(await Microsite.countDocuments({ property: p._id }), 0);
  });

  test('a chosen URL is used, checked for availability and cannot be taken twice', async () => {
    const check = (slug) => api('GET', `/microsites/slug-check?slug=${slug}`, { token: t.owner });
    assert.equal((await check('my-own-address')).json.data.available, true);
    const a = await create(await listing(), { slug: 'my-own-address' });
    assert.equal(a.json.data.microsite.slug, 'my-own-address');
    assert.equal((await check('my-own-address')).json.data.available, false);
    assert.equal((await check('Bad%20One')).json.data.available, false);
    assert.equal((await create(await listing(), { slug: 'my-own-address' })).status, 409);
    assert.equal((await api('GET', '/microsites/slug-check?slug=abc')).status, 401);
  });

  test('a failure while writing sections leaves no half-made microsite', async () => {
    const p = await listing();
    const real = MicrositeSection.insertMany;
    MicrositeSection.insertMany = async () => { throw new Error('simulated'); };
    try { assert.equal((await create(p)).status, 500); } finally { MicrositeSection.insertMany = real; }
    assert.equal(await Microsite.countDocuments({ property: p._id }), 0);
    assert.equal((await create(p)).status, 201);
  });
});

/* ------------------------------------------------------------- link safety */
describe('addresses typed into a microsite', () => {
  const BAD = ['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'vbscript:x'];

  test('script and data addresses are refused everywhere they can be typed', async () => {
    const { id } = await site();
    for (const url of BAD) {
      for (const body of [
        { navbar: { ctaLink: url } }, { navbar: { logoUrl: url } },
        { sections: [hero('x', { sectionData: { buttonLink: url } })] },
        { sections: [hero('x', { settings: { images: ['https://a.example/1.jpg', url] } })] },
        { sections: [{ sectionType: 'splitHero', settings: { backgroundImage: url } }] },
        { sections: [{ sectionType: 'text', sectionData: { blocks: [{ link: url }] } }] },
      ]) {
        assert.equal((await save(id, { revision: 0, ...body })).status, 422, `${JSON.stringify(url)} ${Object.keys(body)}`);
      }
    }
    assert.equal((await get(id)).json.data.microsite.revision, 0);
  });

  test('ordinary links are accepted, and text that merely mentions a colon is not an address', async () => {
    const { id } = await site();
    let revision = 0;
    for (const url of ['', '#ms-enquiry', '/contact', 'https://example.com/a', 'tel:+914400000000', 'mailto:a@example.com', 'www.example.com']) {
      const r = await save(id, { revision, navbar: { ctaLink: url }, sections: [hero('Offer: 2 BHK', { sectionData: { title: 'Offer: 2 BHK', buttonLink: url } })] });
      assert.equal(r.status, 200, `${url} ${r.text}`);
      revision = r.json.data.microsite.revision;
    }
  });

  test('listing media and profile links follow the same rule', async () => {
    const p = await listing();
    for (const field of ['video_url', 'floor_plan_url', 'cover_image']) {
      assert.equal((await api('PUT', `/properties/${p._id}`, { token: t.owner, body: { [field]: 'javascript:alert(1)' } })).status, 422, field);
    }
    assert.equal((await api('PUT', '/auth/profile', { token: t.owner, body: { website: 'javascript:alert(1)' } })).status, 422);
    assert.equal((await api('PUT', '/auth/profile', { token: t.owner, body: { website: 'www.example.com' } })).status, 200);
  });
});

/* ----------------------------------------------------------------- saving */
describe('saving the draft', () => {
  test('order, visibility, content, theme and navbar are saved together as one revision', async () => {
    const { id } = await site();
    const r = await save(id, {
      revision: 0,
      sections: [{ sectionType: 'footer', sectionOrder: 2 }, hero('Second', { sectionOrder: 0, isVisible: false }), { sectionType: 'faq', sectionOrder: 1, sectionData: { items: [{ question: 'q', answer: 'a' }] } }],
      theme: { primaryColor: '#123456' }, navbar: { ctaLabel: 'Call us' },
    });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.microsite.revision, 1);
    const again = await get(id);
    assert.deepEqual(titles(again), ['Second', 'faq', 'footer']);
    assert.equal(again.json.data.sections[0].isVisible, false);
    assert.equal(again.json.data.sections[1].sectionData.items[0].answer, 'a');
    assert.equal(again.json.data.microsite.theme.primaryColor, '#123456');
    assert.equal(again.json.data.microsite.theme.fontStyle, 'modern', 'untouched settings stay');
    assert.equal(new Set(again.json.data.sections.map((s) => s.id)).size, 3);
    assert.equal(await MicrositeSection.countDocuments({ microsite: id }), 3, 'the replaced set is cleared');
  });

  test('an empty or invalid list changes nothing', async () => {
    const { id } = await site();
    for (const sections of [[], [{ sectionType: 'hero' }, { sectionType: 'bogus' }], 'nope']) {
      assert.equal((await save(id, { revision: 0, sections })).status, 422);
      assert.equal((await api('PUT', `/microsites/${id}/sections`, { token: t.owner, body: { sections } })).status, 422);
    }
    assert.deepEqual(titles(await get(id)), ['Original', 'gallery', 'footer']);
  });

  for (const [name, breakIt] of [
    ['the insert fails outright', () => { const real = MicrositeSection.insertMany; MicrositeSection.insertMany = async () => { throw new Error('simulated'); }; return () => { MicrositeSection.insertMany = real; }; }],
    ['the insert fails part-way', () => { const real = MicrositeSection.insertMany; MicrositeSection.insertMany = async function partial(rows) { await real.call(MicrositeSection, rows.slice(0, 1)); throw new Error('simulated'); }; return () => { MicrositeSection.insertMany = real; }; }],
    ['switching to the new set fails', () => { const real = Microsite.findOneAndUpdate; Microsite.findOneAndUpdate = () => { throw new Error('simulated'); }; return () => { Microsite.findOneAndUpdate = real; }; }],
  ]) {
    test(`the previous version survives when ${name}`, async () => {
      const { id } = await site();
      const restore = breakIt();
      let r;
      try { r = await save(id, { revision: 0, sections: [hero('Replacement'), { sectionType: 'footer' }] }); } finally { restore(); }
      assert.equal(r.status, 500);
      const now = await get(id);
      assert.deepEqual(titles(now), ['Original', 'gallery', 'footer']);
      assert.equal(now.json.data.microsite.revision, 0);
      assert.equal(await MicrositeSection.countDocuments({ microsite: id }), 3, 'nothing left over');
    });
  }
});

/* -------------------------------------------------------------- revisions */
describe('concurrent editing', () => {
  test('a stale save is refused with 409 and overwrites nothing', async () => {
    const { id } = await site();
    assert.equal((await save(id, { revision: 0, sections: [hero('First editor')] })).status, 200);
    const stale = await save(id, { revision: 0, sections: [hero('Second editor')], theme: { primaryColor: '#000000' } });
    assert.equal(stale.status, 409);
    assert.match(stale.json.message, /Reload/);
    const now = await get(id);
    assert.deepEqual(titles(now), ['First editor']);
    assert.notEqual(now.json.data.microsite.theme.primaryColor, '#000000');
    assert.equal((await publish(id, { revision: 0 })).status, 409, 'nor published unseen');
  });

  test('of simultaneous saves from the same version exactly one wins', async () => {
    const { id } = await site();
    const results = await Promise.all(Array.from({ length: 5 }, (_, i) => save(id, { revision: 0, sections: [hero(`Editor ${i}`)] })));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 4);
    const winner = results.find((r) => r.status === 200).json.data.sections[0].sectionData.title;
    assert.deepEqual(titles(await get(id)), [winner]);
    assert.equal(await MicrositeSection.countDocuments({ microsite: id }), 1);
  });

  test('the builder must say which version it loaded; older callers may omit it', async () => {
    const { id } = await site();
    assert.equal((await save(id, { sections: [hero('x')] })).status, 422);
    const legacy = await api('PUT', `/microsites/${id}/sections`, { token: t.owner, body: { sections: [hero('Old client')] } });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.json.data.revision, 1);
    assert.equal((await api('PUT', `/microsites/${id}`, { token: t.owner, body: { theme: { primaryColor: '#222222' }, revision: 0 } })).status, 409);
  });
});

/* ------------------------------------------------------ draft vs published */
describe('draft and published page', () => {
  const live = (slug) => api('GET', `/microsites/public/${slug}`);

  test('saving never changes the public page; publishing does; unpublishing removes it', async () => {
    const { id, m } = await site();
    assert.equal((await live(m.slug)).status, 404);
    assert.equal((await publish(id, { revision: 0 })).status, 200);
    assert.deepEqual(titles(await live(m.slug)), ['Original', 'gallery', 'footer']);

    const r = await save(id, { revision: 0, sections: [hero('Work in progress')], theme: { primaryColor: '#abcdef' } });
    assert.equal(r.json.data.microsite.hasUnpublishedChanges, true);
    await save(id, { revision: 1, sections: [hero('Still working')] });
    const visitors = await live(m.slug);
    assert.deepEqual(titles(visitors), ['Original', 'gallery', 'footer']);
    assert.notEqual(visitors.json.data.microsite.theme.primaryColor, '#abcdef');
    const preview = await api('GET', `/microsites/public/${m.slug}?preview=1`, { token: t.owner });
    assert.deepEqual(titles(preview), ['Still working']);
    assert.match(preview.headers.get('x-robots-tag'), /noindex/);

    const done = await publish(id, { revision: 2 });
    assert.equal(done.json.data.hasUnpublishedChanges, false);
    assert.deepEqual(titles(await live(m.slug)), ['Still working']);
    assert.equal(await MicrositeSection.countDocuments({ microsite: id }), 1);

    assert.equal((await api('POST', `/microsites/${id}/unpublish`, { token: t.owner })).status, 200);
    assert.equal((await live(m.slug)).status, 404);
    assert.deepEqual(titles(await get(id)), ['Still working'], 'the draft is kept');
  });

  test('a microsite published before this change keeps working, and its first new save does not alter it', async () => {
    const p = await listing();
    const _id = new mongoose.Types.ObjectId();
    const slug = `legacy-site-${process.pid}`;
    await Microsite.collection.insertOne({ _id, property: p._id, createdBy: u.owner._id, templateId: 'custom', status: 'published', slug, theme: { primaryColor: '#101010' }, navbar: {}, publishedAt: new Date() });
    await MicrositeSection.collection.insertMany([
      { microsite: _id, sectionType: 'hero', sectionOrder: 0, isVisible: true, sectionData: { title: 'Legacy page' }, settings: {} },
      { microsite: _id, sectionType: 'footer', sectionOrder: 0, isVisible: true, sectionData: {}, settings: {} },
    ]);
    assert.deepEqual(titles(await live(slug)), ['Legacy page', 'footer']);
    assert.equal((await get(String(_id))).json.data.microsite.revision, 0);
    const r = await save(String(_id), { revision: 0, sections: [hero('Edited after upgrade')] });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(titles(await live(slug)), ['Legacy page', 'footer']);
    assert.equal((await live(slug)).json.data.microsite.theme.primaryColor, '#101010');
    await publish(String(_id), { revision: 1 });
    assert.deepEqual(titles(await live(slug)), ['Edited after upgrade']);
  });

  test('publishing needs something visible and an approved listing', async () => {
    const { id } = await site();
    await save(id, { revision: 0, sections: [hero('x', { isVisible: false })] });
    assert.equal((await publish(id)).status, 422);
    const p = await listing(u.owner, { status: 'pending' });
    const m = (await create(p)).json.data.microsite;
    const r = await publish(m.id);
    assert.equal(r.status, 422);
    assert.match(r.json.message, /after your property is verified/);
    assert.equal((await Microsite.findById(m.id).lean()).status, 'draft');
    assert.equal((await live(m.slug)).status, 404);
  });
});

/* ---------------------------------------------------------- who may do what */
describe('ownership and preview rights', () => {
  const routes = (id, m) => [
    ['GET', `/microsites/${id}`], ['PUT', `/microsites/${id}/draft`, { revision: 0, theme: {} }],
    ['PUT', `/microsites/${id}`, {}], ['PUT', `/microsites/${id}/sections`, { sections: [hero('x')] }],
    ['POST', `/microsites/${id}/publish`, {}], ['POST', `/microsites/${id}/unpublish`], ['POST', `/microsites/${id}/sync-map`],
    ['DELETE', `/microsites/${id}`], ['GET', `/microsites/public/${m.slug}?preview=1`],
  ];

  test('strangers, buyers and out-of-scope employees get nothing; anonymous callers must sign in', async () => {
    const { id, m, p } = await site();
    for (const [method, url, body] of routes(id, m)) {
      for (const who of ['other', 'buyer', 'builder', 'empB']) {
        const r = await api(method, url, { token: t[who], body });
        assert.ok([404, 403].includes(r.status), `${who} ${method} ${url} → ${r.status}`);
        assert.ok(!r.text.includes(p.title), 'no listing details leak');
      }
      assert.equal((await api(method, url, { body })).status, 401, `anonymous ${method} ${url}`);
      assert.equal((await api(method, url, { token: 'not-a-token', body })).status, 401);
    }
    for (const url of [`/microsites/property/${p._id}/preview`, '/microsites/property/abc/preview']) {
      assert.equal((await api('GET', url, { token: t.other })).status, 404);
    }
    assert.equal((await create(await listing(), { token: t.other })).status, 404);
    assert.ok(await Microsite.exists({ _id: id }));
  });

  test('a draft looks exactly like a missing microsite to the public', async () => {
    const { m, p } = await site();
    const draft = await api('GET', `/microsites/public/${m.slug}`);
    const missing = await api('GET', '/microsites/public/no-such-thing');
    assert.deepEqual([draft.status, draft.json.message], [missing.status, missing.json.message]);
    assert.equal((await api('GET', `/microsites/for-property/${p.slug}`)).json.message, missing.json.message);
    assert.equal((await api('GET', `/microsites/for-property/${p.slug}?preview=1`, { token: t.other })).status, 404);
    assert.equal((await api('GET', `/microsites/for-property/${p.slug}?preview=1`, { token: t.owner })).status, 200);
  });

  test('rights follow the listing owner, not whoever built the microsite', async () => {
    const { id, m } = await site(u.owner, t.emp);
    assert.equal((await get(id, t.owner)).status, 200, 'the owner manages a staff-built microsite');
    assert.ok((await api('GET', '/microsites/mine', { token: t.owner })).json.data.some((x) => x.id === id));
    assert.equal((await get(id, t.admin)).status, 200);
    assert.equal((await get(id, t.emp)).status, 200);
    await User.findByIdAndUpdate(u.emp._id, { managedPortals: ['builder'] });
    try {
      assert.equal((await get(id, t.emp)).status, 404, 'unassigned staff lose access');
      assert.equal((await api('GET', `/microsites/public/${m.slug}?preview=1`, { token: t.emp })).status, 404);
      assert.ok(!(await api('GET', '/microsites/mine', { token: t.emp })).json.data.some((x) => x.id === id));
    } finally { await User.findByIdAndUpdate(u.emp._id, { managedPortals: ['owner'] }); }
  });
});

/* ----------------------------------------------------------- public privacy */
describe('what the public receives', () => {
  const withLinks = () => ({
    navbar: { ctaLink: 'tel:9000000000' },
    sections: [hero('x', { sectionData: { buttonLink: 'https://wa.me/919000000000' } }), { sectionType: 'text', sectionData: { cta: { link: 'mailto:secret@example.com' } } }],
  });
  const secrets = (text, owner) => [owner.phone, owner.email, '9000000000', 'secret@example.com'].filter((v) => text.includes(v));

  test('no editor internals are published', async () => {
    const { id, m } = await site();
    await publish(id);
    await save(id, { revision: 0, theme: { primaryColor: '#999999' } });
    const raw = (await api('GET', `/microsites/public/${m.slug}`)).json.data.microsite;
    for (const key of ['createdBy', 'revision', 'published', 'sectionBatch', 'mapSync', 'hasUnpublishedChanges']) assert.equal(raw[key], undefined, key);
  });

  test('a closed property gives no contact details, not even through the lister\'s own buttons', async () => {
    const { id, m, p } = await site();
    await save(id, { revision: 0, ...withLinks() });
    await publish(id);
    const open = await api('GET', `/microsites/public/${m.slug}`);
    assert.equal(open.json.data.property.owner_phone, u.owner.phone);
    assert.equal(open.json.data.microsite.navbar.ctaLink, 'tel:9000000000');
    await Property.findByIdAndUpdate(p._id, { status: 'sold' });
    for (const url of [`/microsites/public/${m.slug}`, `/microsites/for-property/${p.slug}`]) {
      for (const token of [undefined, t.other, t.buyer]) {
        const r = await api('GET', url, { token });
        assert.equal(r.status, 200);
        assert.deepEqual(secrets(r.text, u.owner), [], url);
      }
    }
    const mine = await api('GET', `/microsites/public/${m.slug}?preview=1`, { token: t.owner });
    assert.equal(mine.json.data.property.owner_phone, u.owner.phone);
  });

  test('project pages hide contact details when the builder is suspended, and the whole page when unverified', async () => {
    const pr = await project();
    const m = (await create(pr, { token: t.builder, type: 'project', ...withLinks() })).json.data.microsite;
    await publish(m.id, {}, t.builder);
    const url = `/microsites/for-project/${pr.slug}`;
    assert.equal((await api('GET', url)).json.data.property.owner_phone, u.builder.phone);
    await User.findByIdAndUpdate(u.builder._id, { status: 'suspended' });
    try {
      for (const route of [url, `/microsites/public/${m.slug}`]) assert.deepEqual(secrets((await api('GET', route)).text, u.builder), [], route);
    } finally { await User.findByIdAndUpdate(u.builder._id, { status: 'active' }); }
    await Project.findByIdAndUpdate(pr._id, { verificationStatus: 'submitted' });
    assert.equal((await api('GET', url)).status, 404);
    assert.equal((await api('GET', `/microsites/public/${m.slug}`)).status, 404);
  });
});

/* ----------------------------------------------------------- plot map sync */
describe('plot map publication', () => {
  async function mapped({ image = true } = {}) {
    const p = await listing(u.owner, { propertyType: 'plot' });
    const m = (await create(p)).json.data.microsite;
    const saved = await api('PUT', `/plot-maps/property/${p._id}`, { token: t.owner, body: image ? { layoutImage: 'https://example.com/l.jpg' } : { layoutImage: 'https://example.com/l.jpg' } });
    return { p, m, mapId: saved.json.data.project._id };
  }
  const snapshot = (p) => PublishedMap.findOne({ property: p._id }).lean();
  const sync = (id, token = t.owner) => api('POST', `/microsites/${id}/sync-map`, { token });

  test('publishing the microsite takes the map live and says so', async () => {
    const { p, m } = await mapped();
    const r = await publish(m.id);
    assert.equal(r.json.data.mapSync.status, 'published');
    assert.ok(await snapshot(p));
    assert.equal((await publish(m.id)).json.data.mapSync.status, 'up_to_date');
  });

  test('a failure is reported and kept, the microsite still publishes, and retry fixes it', async () => {
    const { p, m } = await mapped();
    const real = PublishedMap.findOneAndUpdate;
    PublishedMap.findOneAndUpdate = () => { throw new Error('simulated'); };
    let r;
    try { r = await publish(m.id); } finally { PublishedMap.findOneAndUpdate = real; }
    assert.equal(r.status, 200);
    assert.equal(r.json.data.status, 'published');
    assert.equal(r.json.data.mapSync.status, 'failed');
    assert.ok(!r.json.data.mapSync.message.includes('simulated'), 'no internals');
    assert.equal((await get(m.id)).json.data.microsite.mapSync.status, 'failed');
    assert.equal(await snapshot(p), null);
    assert.equal((await sync(m.id, t.other)).status, 404);
    assert.equal((await sync(m.id)).json.data.mapSync.status, 'published');
    assert.ok(await snapshot(p));
  });

  test('a map taken offline stays offline until its owner asks for it', async () => {
    const { p, m, mapId } = await mapped();
    await publish(m.id);
    await api('POST', `/plot-maps/${mapId}/unpublish`, { token: t.owner });
    assert.equal((await publish(m.id)).json.data.mapSync.status, 'unpublished');
    assert.equal(await snapshot(p), null);
    assert.equal((await sync(m.id)).json.data.mapSync.status, 'published');
  });

  test('listings without a map, drafts and projects', async () => {
    const { id } = await site();
    assert.equal((await sync(id)).status, 409);
    assert.equal((await publish(id)).json.data.mapSync.status, 'not_applicable');
    const pr = await project();
    const m = (await create(pr, { token: t.builder, type: 'project' })).json.data.microsite;
    assert.equal((await publish(m.id, {}, t.builder)).json.data.mapSync, null);
    assert.equal((await sync(m.id, t.builder)).status, 422);
  });
});

/* ------------------------------------------------------------- staff tools */
describe('staff management', () => {
  const list = (query, token = t.admin) => api('GET', `/admin/microsites?${query}`, { token });
  const status = (id, value, token = t.emp) => api('PUT', `/admin/microsites/${id}/status`, { token, body: { status: value } });

  test('filters, scope, publishing, audit and deletion work through the listing owner', async () => {
    const { id, m, p } = await site(u.owner, t.admin); // built by an admin
    const found = await list(`portal=owner&type=property&status=draft&q=${m.slug}`);
    assert.deepEqual(found.json.data.map((x) => x.id), [id]);
    assert.equal((await list(`portal=owner&q=${encodeURIComponent(p.title)}`)).json.data.some((x) => x.id === id), true);
    assert.equal((await list('portal=owner&type=project')).json.data.length, 0);
    assert.equal((await list('status=weird')).status, 400);
    assert.equal((await status(id, 'published', t.empB)).status, 403);
    assert.equal((await status(id, 'published', t.owner)).status, 403);
    assert.equal((await status(id, 'published')).status, 200);
    assert.equal((await api('GET', `/microsites/public/${m.slug}`)).status, 200);
    assert.equal((await status(id, 'draft')).status, 200);
    assert.equal(await AuditLog.countDocuments({ action: 'microsite_status', reason: `/site/${m.slug}` }), 2);
    assert.equal((await api('DELETE', `/admin/microsites/${id}`, { token: t.empB })).status, 403);
    assert.equal((await api('DELETE', `/admin/microsites/${id}`, { token: t.emp })).status, 200);
    assert.equal(await MicrositeSection.countDocuments({ microsite: id }), 0);
    assert.ok(await AuditLog.exists({ action: 'microsite_delete', reason: `/site/${m.slug}` }));
  });

  test('staff cannot publish for an unapproved account', async () => {
    const owner = await h.makeUser('owner');
    const token = await h.login(owner);
    const { id } = await site(owner, token);
    await User.findByIdAndUpdate(owner._id, { approvalStatus: 'rejected' });
    assert.equal((await status(id, 'published', t.admin)).status, 409);
    assert.equal((await publish(id, {}, token)).status, 403);
  });
});

describe('image map points', () => {
  const spot = (extra = {}) => ({ x: 20, y: 30, label: 'Kitchen', description: 'Modular', category: 'kitchen', images: ['https://example.com/k.jpg'], ...extra });
  const withSpots = (hotspots) => [{ sectionType: 'hero', sectionData: { title: 'H' } }, { sectionType: 'imageMap', sectionData: { image: 'https://example.com/fp.jpg', hotspots } }];
  const trySave = async (hotspots) => {
    const { id } = await site();
    return { id, res: await save(id, { revision: 0, sections: withSpots(hotspots) }) };
  };

  test('valid points, with a category and photos, are stored as sent', async () => {
    const { id, res } = await trySave([spot(), spot({ x: 0, y: 100, category: '', images: [] })]);
    assert.equal(res.status, 200, res.text);
    const map = (await stored(id)).find((s) => s.sectionType === 'imageMap');
    assert.equal(map.sectionData.hotspots.length, 2);
    assert.equal(map.sectionData.hotspots[0].category, 'kitchen');
    assert.deepEqual(map.sectionData.hotspots[0].images, ['https://example.com/k.jpg']);
  });

  test('points saved before categories and photos existed are still accepted', async () => {
    assert.equal((await trySave([{ x: 10, y: 10, label: 'Old', description: '' }])).res.status, 200);
  });

  test('bad coordinates, categories, counts, lengths and photos are refused', async () => {
    for (const bad of [
      [spot({ x: 101 })], [spot({ y: -1 })], [spot({ x: 'a' })], [spot({ category: 'garage-of-doom' })],
      [spot({ label: 'x'.repeat(81) })], [spot({ description: 'x'.repeat(601) })],
      [spot({ images: Array(5).fill('https://example.com/a.jpg') })],
      [spot({ images: ['javascript:alert(1)'] })],
      Array.from({ length: 13 }, () => spot()), 'not-a-list',
    ]) {
      const { id, res } = await trySave(bad);
      assert.equal(res.status, 422, JSON.stringify(bad).slice(0, 80));
      assert.deepEqual(titles(await get(id)), ['Original', 'gallery', 'footer'], 'nothing was changed');
    }
  });

  test('other sections are not held to the point rules', async () => {
    const { id } = await site();
    const res = await save(id, { revision: 0, sections: [{ sectionType: 'text', sectionData: { hotspots: 'whatever' } }] });
    assert.equal(res.status, 200, res.text);
  });
});

describe('brochure downloads', () => {
  const file = (extra = {}) => ({ label: 'Project brochure', url: 'https://example.com/brochure.pdf', kind: 'brochure', ...extra });
  const sections = (files, extra = {}) => [{ sectionType: 'hero', sectionData: { title: 'H' } }, { sectionType: 'brochureCta', sectionData: { files, ...extra } }];
  const trySave = async (files, extra) => {
    const { id } = await site();
    return { id, res: await save(id, { revision: 0, sections: sections(files, extra) }) };
  };

  test('a collection of files, a kind and the floor-plan switch are stored as sent', async () => {
    const { id, res } = await trySave([file(), file({ label: 'Price list', url: 'http://example.com/p.pdf', kind: 'price-sheet' })], { includeFloorPlan: false });
    assert.equal(res.status, 200, res.text);
    const s = (await stored(id)).find((x) => x.sectionType === 'brochureCta');
    assert.equal(s.sectionData.files.length, 2);
    assert.equal(s.sectionData.files[1].kind, 'price-sheet');
    assert.equal(s.sectionData.includeFloorPlan, false);
  });

  test('a section saved before the collection existed is still accepted', async () => {
    const { id } = await site();
    assert.equal((await save(id, { revision: 0, sections: [{ sectionType: 'brochureCta', sectionData: { heading: 'Old', buttonText: 'Get it' } }] })).status, 200);
  });

  test('missing names or addresses, unsafe or non-web links, odd kinds and too many files are refused', async () => {
    for (const bad of [
      [file({ label: '' })], [file({ url: '' })], [file({ url: 'javascript:alert(1)' })], [file({ url: 'data:text/html,hi' })],
      [file({ url: 'ftp://example.com/a.pdf' })], [file({ url: '/relative/path.pdf' })], [file({ kind: 'virus' })],
      [file({ label: 'x'.repeat(81) })], [file({ url: `https://example.com/${'a'.repeat(600)}` })],
      Array.from({ length: 9 }, (_, i) => file({ url: `https://example.com/${i}.pdf` })), 'not-a-list',
    ]) {
      const { id, res } = await trySave(bad);
      assert.equal(res.status, 422, JSON.stringify(bad).slice(0, 70));
      assert.deepEqual(titles(await get(id)), ['Original', 'gallery', 'footer'], 'nothing was changed');
    }
  });
});

describe('call and WhatsApp sections after they became floating icons', () => {
  test('microsites that still hold those sections keep saving and loading', async () => {
    const { id } = await site();
    const res = await save(id, { revision: 0, sections: [{ sectionType: 'hero', sectionData: { title: 'H' } }, { sectionType: 'callCta', sectionData: { heading: 'Old' } }, { sectionType: 'whatsappCta' }] });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual((await get(id)).json.data.sections.map((s) => s.sectionType), ['hero', 'callCta', 'whatsappCta']);
  });
});
