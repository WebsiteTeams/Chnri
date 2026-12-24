// Investment microsite builder, Phase 1: drafts, validation, mandatory sections,
// bound data, versions, restore, and who may touch whose page.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Mic = require('../src/models/InvestmentMicrosite');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const MINE = '/investments/opportunities/mine';
const MS = '/investments/microsites';
const file = (field, buf, name, type) => { const f = new FormData(); f.append(field, new Blob([buf], { type }), name); return f; };
const pdf = h.PDF || Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');

const DRAFT = {
  projectName: 'Lakeview Residences', title: 'Lakeview Residences – construction funding', category: 'apartments',
  description: 'A 48-unit apartment project near the lake, with approved plans and construction already under way on the first block.',
  city: 'Chennai', locality: 'Adyar', address: '12 Lake Road, Adyar, Chennai', mapUrl: 'https://maps.google.com/?q=13.0,80.2',
  totalProjectValuePaise: 70000000000, projectStatus: 'under_construction', expectedCompletion: '2028-03-31',
  totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000,
  durationMonths: 24, startDate: '2027-01-15', closingDate: '2027-06-30',
  riskDisclosure: 'Real estate projects can be delayed or make a loss. You may lose some or all of the money you invest.',
  terms: { model: 'net_profit_sharing', sharePercent: '10', revenueDefinition: 'Sale proceeds of units', costDefinition: 'Land, construction and approvals', returnFrequency: 'on_completion', repaymentConditions: 'Paid within 60 days of the final sale', exitConditions: 'No exit before completion' },
};

let oppId; let msId; let ctx; let imageName; let docId; let otherOpp;

const section = (c, type) => c.draft.sections.find((s) => s.type === type);
const save = (name, id, body) => as(name, 'PUT', `${MS}/${id}/draft`, body);

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  await Promise.all(Object.values(Mic).filter((m) => m.init).map((m) => m.init()));
  const people = { kumar: ['builder'], outsider: ['builder'], asha: ['buyer'], admin: ['admin'] };
  for (const [name, [role]] of Object.entries(people)) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  for (const name of ['kumar', 'outsider']) {
    const p = await Inv.InvestmentProfile.create({ user: who[name]._id });
    p.roles.provider = { status: 'approved', appliedAt: new Date() };
    await p.save();
  }
  const c = await as('kumar', 'POST', MINE, DRAFT);
  assert.equal(c.status, 201, c.text);
  oppId = c.json.data.id;
  const img = await as('kumar', 'POST', `${MINE}/${oppId}/images`, file('image', h.PNG, 'a.png', 'image/png'));
  assert.equal(img.status, 201, img.text);
  const d = await as('kumar', 'POST', `${MINE}/${oppId}/documents`, (() => { const f = file('file', pdf, 'deed.pdf', 'application/pdf'); f.append('kind', 'ownership'); f.append('label', 'Deed'); return f; })());
  assert.equal(d.status, 201, d.text);
  docId = d.json.data.id;
  const o = await Inv.InvestmentOpportunity.findById(oppId).lean();
  imageName = o.images[0];
  otherOpp = (await as('outsider', 'POST', MINE, DRAFT)).json.data.id;
});
after(() => h.stop());

test('only an approved provider reaches the builder, and only for their own listing', async () => {
  assert.equal((await h.api('POST', `${MS}/opportunity/${oppId}`)).status, 401);
  assert.equal((await as('asha', 'POST', `${MS}/opportunity/${oppId}`)).status, 403);
  assert.equal((await as('outsider', 'POST', `${MS}/opportunity/${oppId}`)).status, 404); // not theirs
  assert.equal((await as('kumar', 'POST', `${MS}/opportunity/not-an-id`)).status, 422);
  const r = await as('kumar', 'POST', `${MS}/opportunity/${oppId}`);
  assert.equal(r.status, 201, r.text);
  ctx = r.json.data; msId = ctx.id;
  assert.equal(ctx.draft.number, 1);
  assert.deepEqual(ctx.documents.map((x) => x.id), [docId]);
  assert.equal((await as('kumar', 'POST', `${MS}/opportunity/${oppId}`)).status, 200); // idempotent
  assert.equal(await Mic.InvestmentMicrosite.countDocuments({ opportunity: oppId }), 1);
});

test('a new page starts with every section, the mandatory ones on', async () => {
  const types = ctx.draft.sections.map((s) => s.type);
  assert.equal(types.length, 16);
  for (const t of ['overview', 'structure', 'risk', 'disclaimers', 'cta']) assert.equal(section(ctx, t).enabled, true, t);
  const cat = await as('kumar', 'GET', `${MS}/catalog`);
  assert.equal(cat.status, 200);
  assert.equal(cat.json.sections.filter((s) => s.mandatory).length, 5);
  // what "reset this section" restores: every type has defaults, and they are valid as they stand
  assert.equal(Object.keys(cat.json.defaults).length, 16);
  assert.equal(cat.json.defaults.hero.settings.layout, 'full');
  assert.equal(cat.json.defaults.cta.content.buttonLabel, 'Express interest');
});

test("another provider cannot read or change this page", async () => {
  for (const [m, u, b] of [['PUT', `${MS}/${msId}/draft`, { revision: 0, design: { accent: 'teal' } }], ['GET', `${MS}/${msId}/versions`], ['GET', `${MS}/${msId}/versions/${ctx.draft.id}`], ['POST', `${MS}/${msId}/versions/${ctx.draft.id}/restore`, {}]]) {
    assert.equal((await as('outsider', m, u, b)).status, 404, `${m} ${u}`);
  }
  assert.equal((await as('asha', 'GET', `${MS}/${msId}/versions`)).status, 403);
});

test('saving needs the current revision, and bumps it', async () => {
  const ok = await save('kumar', msId, { revision: 0, design: { accent: 'teal', theme: 'premium-dark' } });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.data.revision, 1);
  assert.equal(ok.json.data.design.accent, 'teal');
  assert.equal(ok.json.data.design.buttonStyle, 'solid'); // untouched settings survive
  assert.equal((await save('kumar', msId, { revision: 0, design: { accent: 'navy' } })).status, 409); // stale
  assert.equal((await save('kumar', msId, { design: { accent: 'navy' } })).status, 400); // revision is required
});

test('design accepts only approved choices', async () => {
  for (const bad of [{ accent: '#ff0000' }, { accent: 'pink' }, { theme: 'neon' }, { css: 'body{display:none}' }, { radius: 'huge' }]) {
    const r = await save('kumar', msId, { revision: 1, design: bad });
    assert.equal(r.status, 422, JSON.stringify(bad) + r.text);
  }
});

const edit = async (fn) => {
  const cur = await as('kumar', 'POST', `${MS}/opportunity/${oppId}`);
  const sections = fn(JSON.parse(JSON.stringify(cur.json.data.draft.sections)));
  return save('kumar', msId, { revision: cur.json.data.draft.revision, sections });
};

test('section content is checked against that section\'s own schema', async () => {
  const bads = [
    ['unknown key', (s) => { s.find((x) => x.type === 'hero').content.href = 'https://evil.example'; return s; }],
    ['html', (s) => { s.find((x) => x.type === 'projectOverview').content.heading = '<script>alert(1)</script>'; return s; }],
    ['web address in text', (s) => { s.find((x) => x.type === 'faq').content.groups = [{ title: 'A', items: [{ question: 'Q', answer: 'See www.example.com/pay' }] }]; return s; }],
    ['promise of returns', (s) => { s.find((x) => x.type === 'overview').content.intro = 'Guaranteed returns every month'; return s; }],
    ['too long', (s) => { s.find((x) => x.type === 'hero').content.headline = 'x'.repeat(500); return s; }],
    ['bad layout', (s) => { s.find((x) => x.type === 'hero').settings.layout = 'sideways'; return s; }],
    ['unknown type', (s) => [...s, { id: 'zz-1234', type: 'script', enabled: true, content: {}, settings: {} }]],
    ['bad id', (s) => { s[0].id = '../x'; return s; }],
    ['duplicate singleton', (s) => [...s, { ...s.find((x) => x.type === 'location'), id: 'dup-0001' }]],
    ['duplicate id', (s) => { s[1].id = s[0].id; return s; }],
    ['not a list', () => 'sections'],
  ];
  for (const [name, fn] of bads) {
    const r = await edit(fn);
    assert.ok([400, 422].includes(r.status), `${name}: ${r.status} ${r.text}`);
  }
  // none of the failures changed anything
  const cur = await as('kumar', 'POST', `${MS}/opportunity/${oppId}`);
  assert.equal(cur.json.data.draft.revision, 1);
});

test('a repeatable section can be added, edited and reordered', async () => {
  const r = await edit((s) => {
    s.find((x) => x.type === 'hero').content.headline = 'Fund Phase 1 of Lakeview';
    s.push({ id: 'faq-extra01', type: 'faq', enabled: true, content: { heading: 'More questions', groups: [{ title: 'Basics', items: [{ question: 'When is the closing date?', answer: 'It is shown at the top of this page.' }] }] }, settings: {} });
    s.reverse();
    return s;
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.data.sections.filter((s) => s.type === 'faq').length, 2);
  assert.equal(r.json.data.sections.find((s) => s.type === 'hero').content.headline, 'Fund Phase 1 of Lakeview');
});

test('mandatory sections cannot be removed or switched off', async () => {
  const r = await edit((s) => s.filter((x) => !['risk', 'cta', 'disclaimers'].includes(x.type)).map((x) => (x.type === 'overview' || x.type === 'structure' ? { ...x, enabled: false } : x)));
  assert.equal(r.status, 200, r.text);
  const secs = r.json.data.sections;
  for (const t of ['overview', 'structure', 'risk', 'disclaimers', 'cta']) {
    const s = secs.find((x) => x.type === t);
    assert.ok(s, `${t} is back`);
    assert.equal(s.enabled, true, `${t} is on`);
  }
});

test('pictures and files must belong to this listing', async () => {
  const hero = (image) => edit((s) => { s.find((x) => x.type === 'hero').content.image = image; return s; });
  assert.equal((await hero('/uploads/other.png')).status, 422);
  assert.equal((await hero('https://evil.example/x.png')).status, 422);
  assert.equal((await hero(imageName)).status, 200);
  const gal = (images) => edit((s) => { s.find((x) => x.type === 'gallery').content.images = images; return s; });
  assert.equal((await gal([imageName, 'nope.png'])).status, 422);
  assert.equal((await gal([imageName])).status, 200);

  const docs = (list) => edit((s) => { s.find((x) => x.type === 'documents').content.groups = [{ title: 'Title papers', docs: list }]; return s; });
  assert.equal((await docs([docId])).status, 200);
  assert.equal((await docs(['507f1f77bcf86cd799439011'])).status, 422);
  // a document of someone else's listing cannot be pulled in
  const od = await as('outsider', 'POST', `${MINE}/${otherOpp}/documents`, (() => { const f = file('file', pdf, 'x.pdf', 'application/pdf'); f.append('kind', 'ownership'); return f; })());
  assert.equal(od.status, 201, od.text);
  assert.equal((await docs([od.json.data.id])).status, 422);
});

test('the microsite cannot carry or change financial terms', async () => {
  const before = await Inv.InvestmentOpportunity.findById(oppId).lean();
  // no money-like keys are accepted anywhere in a section
  const r = await edit((s) => { s.find((x) => x.type === 'overview').content.minInvestmentPaise = 1; return s; });
  assert.equal(r.status, 422);
  const top = await save('kumar', msId, { revision: 99, terms: { sharePercent: '99' } });
  assert.equal(top.status, 400);
  const after = await Inv.InvestmentOpportunity.findById(oppId).lean();
  assert.equal(after.terms.sharePercent, before.terms.sharePercent);
  assert.equal(after.minInvestmentPaise, before.minInvestmentPaise);
  assert.equal(String(after.updatedAt), String(before.updatedAt));
});

test('a template re-orders and switches sections without losing content', async () => {
  const cur = await as('kumar', 'POST', `${MS}/opportunity/${oppId}`);
  const headline = section(cur.json.data, 'hero').content.headline;
  const r = await save('kumar', msId, { revision: cur.json.data.draft.revision, template: 'minimal' });
  assert.equal(r.status, 200, r.text);
  const on = r.json.data.sections.filter((s) => s.enabled).map((s) => s.type);
  assert.deepEqual(on, ['hero', 'overview', 'structure', 'risk', 'disclaimers', 'cta']);
  assert.equal(r.json.data.sections.find((s) => s.type === 'hero').content.headline, headline);
  assert.equal(r.json.data.sections.find((s) => s.type === 'gallery').content.images[0], imageName); // hidden, not erased
  assert.equal(r.json.data.design.template, 'minimal');
  assert.equal((await save('kumar', msId, { revision: r.json.data.revision, template: 'bogus' })).status, 422);
});

test('versions are listed, restore makes a new draft, history is never rewritten', async () => {
  const cur = await as('kumar', 'POST', `${MS}/opportunity/${oppId}`);
  const first = cur.json.data.draft;
  // a "published" earlier version, as the workflow will leave it
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: first.id }, { $set: { status: 'published' } });
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { draft: 1 }, $set: { live: first.id } });
  const nd = await Mic.InvestmentMicrositeVersion.create({ microsite: msId, opportunity: oppId, number: 2, status: 'draft', sections: first.sections, design: first.design, revision: 3 });
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $set: { draft: nd._id, nextNumber: 3 } });

  const list = await as('kumar', 'GET', `${MS}/${msId}/versions`);
  assert.deepEqual(list.json.data.map((v) => [v.number, v.status]), [[2, 'draft'], [1, 'published']]);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${first.id}/restore`, {})).status, 409); // draft has changes
  const r = await as('kumar', 'POST', `${MS}/${msId}/versions/${first.id}/restore`, { replaceDraft: true });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.data.number, 3);
  assert.equal(r.json.data.status, 'draft');
  assert.equal(r.json.data.source, 'restored');
  assert.equal(r.json.data.revision, 0);
  const after = await as('kumar', 'GET', `${MS}/${msId}/versions`);
  assert.deepEqual(after.json.data.map((v) => [v.number, v.status]), [[3, 'draft'], [2, 'previous'], [1, 'published']]);
  assert.equal(await Mic.InvestmentMicrositeVersion.countDocuments({ microsite: msId, status: 'draft' }), 1);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/507f1f77bcf86cd799439011/restore`, {})).status, 404);
});

test('restoring drops pictures that were removed from the listing', async () => {
  const cur = await as('kumar', 'POST', `${MS}/opportunity/${oppId}`);
  const live = await Mic.InvestmentMicrositeVersion.findOne({ microsite: msId, number: 1 });
  const secs = JSON.parse(JSON.stringify(live.sections));
  secs.find((s) => s.type === 'gallery').content.images = [imageName, 'removed.png'];
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: live._id }, { $set: { sections: secs } });
  const r = await as('kumar', 'POST', `${MS}/${msId}/versions/${live._id}/restore`, { replaceDraft: true });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.json.data.sections.find((s) => s.type === 'gallery').content.images, [imageName]);
  assert.ok(cur.json.data.id);
});

test('Phase 4: new layouts, timeline progress and the suggested starters', async () => {
  // layouts: the new ones are accepted, anything else is not
  const layout = (type, value) => edit((s) => { s.find((x) => x.type === type).settings.layout = value; return s; });
  assert.equal((await layout('gallery', 'featured')).status, 200);
  assert.equal((await layout('financials', 'breakdown')).status, 200);
  assert.equal((await layout('gallery', 'spiral')).status, 422);
  assert.equal((await layout('financials', 'pie')).status, 422);
  // timeline progress is a yes/no, nothing else
  const prog = (v) => edit((s) => { s.find((x) => x.type === 'timeline').content.showProgress = v; return s; });
  assert.equal((await prog(true)).status, 200);
  assert.equal((await prog('yes')).status, 422);

  // starters the builder offers are valid as they stand, and pass the same wording checks as the provider's own text
  const cat = (await as('kumar', 'GET', `${MS}/catalog`)).json;
  assert.ok(cat.starters.faq[0].items.length >= 3);
  assert.equal(cat.starters.timeline.length, 5);
  const r = await edit((s) => {
    s.find((x) => x.type === 'faq').content.groups = cat.starters.faq;
    s.find((x) => x.type === 'timeline').content.items = cat.starters.timeline;
    return s;
  });
  assert.equal(r.status, 200, r.text);
  const svc = require('../src/services/investment/microsite/service');
  for (const group of cat.starters.faq) for (const it of group.items) assert.equal(svc.textProblem(it), null, it.question);
});
