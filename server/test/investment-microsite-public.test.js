// Investment microsite builder, Phase 2: what visitors are given.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Mic = require('../src/models/InvestmentMicrosite');

const who = {}; const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const MINE = '/investments/opportunities/mine';
const MS = '/investments/microsites';
const file = (field, buf, name, type, fields = {}) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); f.append(field, new Blob([buf], { type }), name); return f; };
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

let opp; let slug; let msId; let imageName; let doc; let version;

before(async () => {
  await h.start();
  await Promise.all([...Object.values(Inv), ...Object.values(Mic)].filter((m) => m && m.init).map((m) => m.init()));
  for (const [name, role] of Object.entries({ admin: 'admin', kumar: 'builder', other: 'builder', asha: 'buyer' })) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  for (const name of ['kumar', 'other']) { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); p.roles.provider = { status: 'approved', appliedAt: new Date() }; await p.save(); }
  const c = await as('kumar', 'POST', MINE, DRAFT); assert.equal(c.status, 201, c.text); opp = c.json.data.id;
  assert.equal((await as('kumar', 'POST', `${MINE}/${opp}/images`, file('image', h.PNG, 'a.png', 'image/png'))).status, 201);
  const d = await as('kumar', 'POST', `${MINE}/${opp}/documents`, file('file', pdf, 'deed.pdf', 'application/pdf', { kind: 'ownership', visibility: 'investors', label: 'Sale deed' }));
  assert.equal(d.status, 201, d.text); doc = d.json.data.id;
  assert.equal((await as('kumar', 'POST', `${MINE}/${opp}/action`, { action: 'submit' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${doc}/review`, { status: 'verified' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/opportunities/${opp}/decision`, { decision: 'approve' })).status, 200);
  assert.equal((await as('kumar', 'POST', `${MINE}/${opp}/action`, { action: 'publish' })).status, 200);
  const o = await Inv.InvestmentOpportunity.findById(opp).lean(); slug = o.slug; imageName = o.images[0];
  const ms = await as('kumar', 'POST', `${MS}/opportunity/${opp}`); msId = ms.json.data.id; version = ms.json.data.draft;
  // an investor (approved) for the documents check
  const p = await Inv.InvestmentProfile.create({ user: who.asha._id }); p.roles.investor = { status: 'approved', appliedAt: new Date() }; await p.save();
});
after(() => h.stop());

const publicPage = (name) => (name ? as(name, 'GET', `/investments/opportunities/${slug}`) : h.api('GET', `/investments/opportunities/${slug}`));
const publish = async (v) => { await Mic.InvestmentMicrositeVersion.updateOne({ _id: v }, { $set: { status: 'published', publishedAt: new Date() } }); await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $set: { live: v }, $unset: { draft: 1 } }); };

test('a draft is never shown to visitors: the standard page is used until a version is published', async () => {
  const save = await as('kumar', 'PUT', `${MS}/${msId}/draft`, { revision: 0, design: { accent: 'burgundy' } });
  assert.equal(save.status, 200, save.text);
  const r = await publicPage();
  assert.equal(r.status, 200);
  assert.equal(r.json.data.microsite, null);
  assert.equal(r.json.data.title, DRAFT.title); // the listing itself is unchanged
});

test('a published version is served with only enabled sections, and mandatory ones always present', async () => {
  const cur = (await as('kumar', 'GET', `${MS}/${msId}/versions/${version.id}`)).json.data;
  // damage the stored page directly: mandatory sections off or missing
  const sections = cur.sections.filter((s) => s.type !== 'risk').map((s) => (s.type === 'cta' ? { ...s, enabled: false } : s));
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: version.id }, { $set: { sections } });
  await publish(version.id);
  const r = await publicPage();
  const m = r.json.data.microsite;
  assert.ok(m, r.text);
  const types = m.sections.map((s) => s.type);
  for (const t of ['overview', 'structure', 'risk', 'disclaimers', 'cta']) assert.ok(types.includes(t), `${t} shown`);
  assert.ok(m.sections.every((s) => s.enabled), 'only enabled sections are sent');
  assert.equal(m.design.accent, 'burgundy'); // the design saved on this version
});

test('amounts and terms come from the listing, never from the microsite', async () => {
  const v = await Mic.InvestmentMicrositeVersion.findById(version.id);
  const original = JSON.parse(JSON.stringify(v.sections));
  const secs = JSON.parse(JSON.stringify(v.sections));
  // slip money-like keys into a stored page, as a bug or a tampered record could
  secs.find((s) => s.type === 'overview').content.totalInvestmentPaise = 1;
  secs.find((s) => s.type === 'structure').content.sharePercent = '99';
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: v._id }, { $set: { sections: secs } });
  const r = await publicPage();
  // a stored page that fails its schema falls back to the standard layout, not an error
  assert.equal(r.status, 200);
  assert.equal(r.json.data.totalInvestmentPaise, DRAFT.totalInvestmentPaise);
  assert.equal(r.json.data.terms.sharePercent, '10');
  assert.equal(r.json.data.minInvestmentPaise, DRAFT.minInvestmentPaise);
  const txt = JSON.stringify(r.json.data.microsite);
  assert.ok(!txt.includes('"sharePercent"') && !txt.includes('"totalInvestmentPaise"'));
  assert.equal(r.json.data.microsite.sections.length > 0, true);
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: v._id }, { $set: { sections: original } });
});

test('a version that names a picture or file no longer on the listing still loads, without it', async () => {
  const v = await Mic.InvestmentMicrositeVersion.findById(version.id);
  const secs = JSON.parse(JSON.stringify(v.sections));
  secs.find((s) => s.type === 'hero').content.image = 'gone.png';
  secs.find((s) => s.type === 'gallery').content.images = [imageName, 'gone.png'];
  secs.find((s) => s.type === 'gallery').enabled = true;
  secs.find((s) => s.type === 'documents').content.groups = [{ title: 'Papers', docs: [doc, '507f1f77bcf86cd799439011'] }];
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: v._id }, { $set: { sections: secs } });
  const m = (await publicPage()).json.data.microsite;
  assert.equal(m.sections.find((s) => s.type === 'hero').content.image, '');
  assert.deepEqual(m.sections.find((s) => s.type === 'gallery').content.images, [imageName]);
  assert.deepEqual(m.sections.find((s) => s.type === 'documents').content.groups[0].docs, [doc]);
});

test('document access is unchanged by the microsite', async () => {
  const anon = (await publicPage()).json.data;
  assert.deepEqual(anon.documents, []);
  assert.equal(anon.canSeeDocuments, false);
  const investor = (await publicPage('asha')).json.data;
  assert.equal(investor.documents.length, 1);
  const bytes = await as('asha', 'GET', `/investments/opportunities/${slug}/documents/${doc}/file`);
  assert.equal(bytes.status, 200);
  assert.equal((await h.api('GET', `/investments/opportunities/${slug}/documents/${doc}/file`)).status, 401);
  assert.equal((await as('other', 'GET', `/investments/opportunities/${slug}/documents/${doc}/file`)).status, 403);
});

test('an unpublished or held listing shows nothing, microsite included', async () => {
  await Inv.InvestmentOpportunity.updateOne({ _id: opp }, { $set: { adminHold: true } });
  assert.equal((await publicPage()).status, 404);
  await Inv.InvestmentOpportunity.updateOne({ _id: opp }, { $set: { adminHold: false } });
  assert.equal((await publicPage()).status, 200);
});

test('the public calculator uses the listing\'s own terms and accepts only amounts', async () => {
  const url = `/investments/opportunities/${slug}/calculate`;
  const r = await h.api('POST', url, { body: { revenuePaise: 100000000, costsPaise: 40000000 } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.data.returnPaise, '6000000'); // 10% of (10,00,000 − 4,00,000) rupees
  assert.equal(r.json.data.illustrative, true);
  // the caller cannot choose a rate, a share or a model
  assert.equal((await h.api('POST', url, { body: { revenuePaise: 1, sharePercent: '99' } })).status, 400);
  assert.equal((await h.api('POST', url, { body: { revenuePaise: 1, model: 'fixed_return' } })).status, 400);
  assert.equal((await h.api('POST', url, { body: {} })).status, 400);
  assert.equal((await h.api('POST', url, { body: { revenuePaise: -5 } })).status, 400);
  assert.equal((await h.api('POST', `/investments/opportunities/nope-slug/calculate`, { body: { revenuePaise: 1 } })).status, 404);
});

test('the draft preview is for the owner only and carries the same listing data', async () => {
  // restore a draft first (publishing removed it)
  const rest = await as('kumar', 'POST', `${MS}/${msId}/versions/${version.id}/restore`, {});
  assert.equal(rest.status, 201, rest.text);
  const r = await as('kumar', 'GET', `${MS}/${msId}/preview`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.data.preview, true);
  assert.equal(r.json.data.totalInvestmentPaise, DRAFT.totalInvestmentPaise);
  assert.ok(r.json.data.microsite.sections.length >= 5);
  assert.equal((await as('other', 'GET', `${MS}/${msId}/preview`)).status, 404);
  assert.equal((await as('asha', 'GET', `${MS}/${msId}/preview`)).status, 403);
  assert.equal((await h.api('GET', `${MS}/${msId}/preview`)).status, 401);
});
