// Investment microsite builder, Phase 6: the hostile cases, in one place.
// Who may call what, injected input, size limits, what visitors can learn,
// money being untouchable, and readable colours.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Mic = require('../src/models/InvestmentMicrosite');
const cat = require('../src/services/investment/microsite/catalog');

const who = {}; const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const MINE = '/investments/opportunities/mine';
const MS = '/investments/microsites';
const ADM = '/admin/investments/microsites';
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

let opp; let slug; let msId; let draft; let imageName; let docId;

const edit = async (fn, who_ = 'kumar') => {
  const cur = (await as(who_, 'POST', `${MS}/opportunity/${opp}`)).json.data.draft;
  return as(who_, 'PUT', `${MS}/${msId}/draft`, { revision: cur.revision, sections: fn(JSON.parse(JSON.stringify(cur.sections))) });
};
const snapshot = async () => JSON.stringify(await Inv.InvestmentOpportunity.findById(opp).lean());

before(async () => {
  await h.start();
  await Promise.all([...Object.values(Inv), ...Object.values(Mic)].filter((m) => m && m.init).map((m) => m.init()));
  for (const [name, role] of Object.entries({ admin: 'admin', kumar: 'builder', other: 'builder', asha: 'buyer', staff: 'employee' })) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  for (const name of ['kumar', 'other']) { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); p.roles.provider = { status: 'approved', appliedAt: new Date() }; await p.save(); }
  const c = await as('kumar', 'POST', MINE, DRAFT); opp = c.json.data.id;
  assert.equal((await as('kumar', 'POST', `${MINE}/${opp}/images`, file('image', h.PNG, 'a.png', 'image/png'))).status, 201);
  const d = await as('kumar', 'POST', `${MINE}/${opp}/documents`, file('file', pdf, 'deed.pdf', 'application/pdf', { kind: 'ownership', visibility: 'investors', label: 'Sale deed' }));
  docId = d.json.data.id;
  assert.equal((await as('kumar', 'POST', `${MINE}/${opp}/action`, { action: 'submit' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${docId}/review`, { status: 'verified' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/opportunities/${opp}/decision`, { decision: 'approve' })).status, 200);
  assert.equal((await as('kumar', 'POST', `${MINE}/${opp}/action`, { action: 'publish' })).status, 200);
  const o = await Inv.InvestmentOpportunity.findById(opp).lean(); slug = o.slug; imageName = o.images[0];
  const ms = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data; msId = ms.id; draft = ms.draft;
});
after(() => h.stop());

test('every route says no to the wrong person, in the right way', async () => {
  const v = draft.id;
  const provider = [
    ['GET', `${MS}/catalog`], ['POST', `${MS}/opportunity/${opp}`], ['PUT', `${MS}/${msId}/draft`, { revision: 0 }], ['GET', `${MS}/${msId}/preview`],
    ['GET', `${MS}/${msId}/versions`], ['GET', `${MS}/${msId}/versions/${v}`], ['POST', `${MS}/${msId}/versions/${v}/restore`, {}],
    ['POST', `${MS}/${msId}/submit`, {}], ['POST', `${MS}/${msId}/withdraw`], ['POST', `${MS}/${msId}/versions/${v}/publish`], ['POST', `${MS}/${msId}/unpublish`], ['GET', `${MS}/${msId}/history`],
  ];
  for (const [m, u, b] of provider) {
    assert.equal((await h.api(m, u, { body: b })).status, 401, `anon ${m} ${u}`);
    assert.equal((await as('asha', m, u, b)).status, 403, `buyer ${m} ${u}`);
    assert.equal((await as('staff', m, u, b)).status, 403, `employee ${m} ${u}`);
    if (u !== `${MS}/catalog`) assert.equal((await as('other', m, u, b)).status, 404, `other provider ${m} ${u}`); // not theirs: "not found", never "forbidden"
  }
  const admin = [
    ['GET', ADM], ['GET', `${ADM}/${msId}/versions/${v}`], ['POST', `${ADM}/${msId}/versions/${v}/decision`, { decision: 'approve' }],
    ['POST', `${ADM}/${msId}/suspend`, { reason: 'because' }], ['POST', `${ADM}/${msId}/unsuspend`],
  ];
  for (const [m, u, b] of admin) {
    assert.equal((await h.api(m, u, { body: b })).status, 401, `anon ${m} ${u}`);
    for (const who_ of ['kumar', 'asha', 'staff']) assert.equal((await as(who_, m, u, b)).status, 403, `${who_} ${m} ${u}`);
  }
  // an admin asking about something that does not exist
  assert.equal((await as('admin', 'GET', `${ADM}/507f1f77bcf86cd799439011/versions/${v}`)).status, 404);
  assert.equal((await as('admin', 'GET', `${ADM}/not-an-id/versions/${v}`)).status, 422);
});

test('a provider whose role is withdrawn loses the builder at once, and their page leaves the public listing', async () => {
  await Inv.InvestmentProfile.updateOne({ user: who.kumar._id }, { $set: { 'roles.provider.status': 'suspended' } });
  assert.equal((await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).status, 403);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 403);
  assert.equal((await h.api('GET', `/investments/opportunities/${slug}`)).status, 404);
  await Inv.InvestmentProfile.updateOne({ user: who.kumar._id }, { $set: { 'roles.provider.status': 'approved' } });
  assert.equal((await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).status, 200);
});

test('injected operators, prototype keys and malformed ids change nothing', async () => {
  const url = `${MS}/${msId}/draft`;
  const rev = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft.revision;
  for (const body of [
    { revision: { $ne: null } }, { revision: rev, sections: { $gt: '' } }, { revision: rev, design: { accent: { $ne: 'x' } } },
    { revision: rev, template: { $ne: '' } }, { revision: String(rev) }, { revision: -1 },
  ]) {
    const r = await as('kumar', 'PUT', url, body);
    assert.ok([400, 422].includes(r.status), `${JSON.stringify(body)} → ${r.status}`);
  }
  // a `__proto__` key is dropped on the way in: the request is harmless, and nothing is polluted or stored
  const protoDesign = await as('kumar', 'PUT', url, { revision: rev, design: JSON.parse('{"__proto__": {"polluted": true}}') });
  assert.ok([200, 400, 422].includes(protoDesign.status));
  assert.equal({}.polluted, undefined);
  if (protoDesign.status === 200) assert.ok(!Object.prototype.hasOwnProperty.call(protoDesign.json.data.design, '__proto__') && protoDesign.json.data.design.polluted === undefined);
  const proto = await edit((s) => { s.find((x) => x.type === 'hero').content = JSON.parse('{"__proto__": {"polluted": true}, "headline": "x"}'); return s; });
  assert.ok([400, 422].includes(proto.status), String(proto.status));
  assert.equal({}.polluted, undefined);
  // operators in query strings and ids
  for (const u of [`${ADM}?state[$ne]=x`, `${ADM}?state=live&page[$gt]=1`]) assert.ok([200, 400, 422].includes((await as('admin', 'GET', u)).status));
  assert.equal((await as('kumar', 'GET', `${MS}/%7B%22$ne%22:1%7D/versions`)).status, 422);
  assert.equal((await as('kumar', 'POST', `${MS}/opportunity/${encodeURIComponent('{"$ne":1}')}`)).status, 422);
  assert.equal((await as('admin', 'POST', `${ADM}/${msId}/versions/${draft.id}/decision`, { decision: { $ne: 'x' } })).status, 400);
  assert.equal((await as('admin', 'POST', `${ADM}/${msId}/versions/${draft.id}/decision`, { decision: 'approve', extra: 1 })).status, 400);
});

test('markup, script and addresses are refused wherever text can go; ordinary words are not', async () => {
  const where = [
    (s, v) => { s.find((x) => x.type === 'hero').content.headline = v; },
    (s, v) => { s.find((x) => x.type === 'overview').content.highlights = [{ label: 'a', text: v }]; },
    (s, v) => { s.find((x) => x.type === 'projectOverview').content.blocks = [{ kind: 'list', text: '', items: [v] }]; },
    (s, v) => { s.find((x) => x.type === 'faq').content.groups = [{ title: v, items: [] }]; },
    (s, v) => { s.find((x) => x.type === 'timeline').content.items = [{ label: v, date: '', description: '', state: 'done' }]; },
    (s, v) => { s.find((x) => x.type === 'location').content.nearby = [{ name: v, distance: '1 km', kind: 'other' }]; },
    (s, v) => { s.find((x) => x.type === 'documents').content.groups = [{ title: v, docs: [] }]; },
    (s, v) => { s.find((x) => x.type === 'provider').content.highlights = [v]; },
  ];
  const bad = ['<img src=x onerror=alert(1)>', '<svg/onload=alert(1)>', '< script>alert(1)</script>', 'JaVaScRiPt:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'see https://pay.example/now', 'www.example.com/win', 'Guaranteed profit every month', 'a risk-free investment'];
  for (const put of where) for (const v of bad) {
    const r = await edit((s) => { put(s, v); return s; });
    assert.ok([400, 422].includes(r.status), `${v} → ${r.status}`);
  }
  // none of that changed the saved page
  assert.ok(!JSON.stringify((await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft).includes('onerror'));
  // plain words that merely look technical are fine
  const ok = await edit((s) => { s.find((x) => x.type === 'hero').content.headline = 'Payment condition = 60 days; one = good <5% risk'.replace('<5%', 'under 5%'); return s; });
  assert.equal(ok.status, 200, ok.text);
});

test('size limits hold: sections, content, depth and body', async () => {
  const many = await edit((s) => { for (let i = 0; i < 31; i += 1) s.push({ id: `faq-${String(i).padStart(4, '0')}`, type: 'faq', enabled: false, content: {}, settings: {} }); return s; });
  assert.equal(many.status, 422);
  const big = await edit((s) => { s.find((x) => x.type === 'projectOverview').content.blocks = Array.from({ length: 20 }, () => ({ kind: 'paragraph', text: 'x'.repeat(1500), items: [] })); return s; });
  assert.equal(big.status, 422); // 30,000 characters in one section
  const deep = await edit((s) => { let o = {}; const root = o; for (let i = 0; i < 50; i += 1) { o.a = {}; o = o.a; } s.find((x) => x.type === 'hero').content = root; return s; });
  assert.ok([400, 422].includes(deep.status));
  const huge = await as('kumar', 'PUT', `${MS}/${msId}/draft`, { revision: 0, sections: [{ junk: 'x'.repeat(3 * 1024 * 1024) }] });
  assert.ok([400, 413, 422].includes(huge.status), String(huge.status));
});

test('visitors learn nothing beyond the published page', async () => {
  // a draft with a secret, a submitted version with a review note, nothing live
  const secret = 'SECRET-DRAFT-WORDING';
  assert.equal((await edit((s) => { s.find((x) => x.type === 'hero').content.headline = secret; return s; })).status, 200);
  const sub = await as('kumar', 'POST', `${MS}/${msId}/submit`, { note: 'private note to RNI' });
  assert.equal(sub.status, 201, sub.text);
  assert.equal((await as('admin', 'POST', `${ADM}/${msId}/versions/${sub.json.data.id}/decision`, { decision: 'reject', note: 'Internal reviewer remark' })).status, 200);
  for (const viewer of [null, 'asha', 'other', 'staff']) {
    const r = viewer ? await as(viewer, 'GET', `/investments/opportunities/${slug}`) : await h.api('GET', `/investments/opportunities/${slug}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.microsite, null);
    for (const leak of [secret, 'private note to RNI', 'Internal reviewer remark']) assert.ok(!r.text.includes(leak), `${viewer} sees "${leak}"`);
  }
  // once something is live, the response holds only what is needed to draw it
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: sub.json.data.id }, { $set: { status: 'published', approvedAt: new Date() } });
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $set: { live: sub.json.data.id } });
  const pub = (await h.api('GET', `/investments/opportunities/${slug}`)).json.data.microsite;
  assert.deepEqual(Object.keys(pub).sort(), ['design', 'sections', 'version']);
  assert.ok(!JSON.stringify(pub).match(/reviewNote|createdBy|basedOn|submittedAt|"note"|revision/));
  assert.ok(!JSON.stringify(pub).includes('private note'));
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { live: 1 } });
});

test('no path through the builder changes a financial term', async () => {
  const before = await snapshot();
  const cur = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data;
  // every write the builder has: design, sections, template, submit, withdraw, restore
  await as('kumar', 'PUT', `${MS}/${msId}/draft`, { revision: cur.draft.revision, design: { accent: 'teal' } });
  await edit((s) => s);
  const rev = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft.revision;
  await as('kumar', 'PUT', `${MS}/${msId}/draft`, { revision: rev, template: 'data-first' });
  await as('kumar', 'POST', `${MS}/${msId}/submit`, {});
  await as('kumar', 'POST', `${MS}/${msId}/withdraw`);
  await as('kumar', 'POST', `${MS}/${msId}/versions/${draft.id}/restore`, { replaceDraft: true });
  // and attempts to smuggle terms in through any key, at any depth
  for (const key of ['totalInvestmentPaise', 'minInvestmentPaise', 'sharePercent', 'ratePercent', 'riskDisclosure', 'terms', 'amountPaise', 'verified', 'isVerified']) {
    assert.equal((await edit((s) => { s.find((x) => x.type === 'overview').content[key] = 1; return s; })).status, 422, key);
    assert.equal((await edit((s) => { s.find((x) => x.type === 'overview').content.highlights = [{ label: 'a', text: 'b', [key]: 1 }]; return s; })).status, 422, `${key} nested`);
    assert.equal((await edit((s) => { s.find((x) => x.type === 'structure').settings[key] = 1; return s; })).status, 422, `${key} in settings`);
  }
  assert.equal(await snapshot(), before);
  // the figures a visitor sees are the listing's, whatever the page says
  const page = (await h.api('GET', `/investments/opportunities/${slug}`)).json.data;
  assert.equal(page.terms.sharePercent, '10');
  assert.equal(page.minInvestmentPaise, DRAFT.minInvestmentPaise);
  assert.equal(page.riskDisclosure, DRAFT.riskDisclosure);
});

test('mandatory sections survive every path', async () => {
  const must = ['overview', 'structure', 'risk', 'disclaimers', 'cta'];
  const on = (secs) => must.every((t) => secs.some((s) => s.type === t && s.enabled));
  // wiped by a save
  let r = await edit((s) => s.filter((x) => !must.includes(x.type)));
  assert.equal(r.status, 200, r.text); assert.ok(on(r.json.data.sections));
  // switched off by a save
  r = await edit((s) => s.map((x) => ({ ...x, enabled: false })));
  assert.equal(r.status, 200); assert.ok(on(r.json.data.sections));
  // every template
  for (const t of Object.keys(cat.TEMPLATES)) {
    const rev = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft.revision;
    r = await as('kumar', 'PUT', `${MS}/${msId}/draft`, { revision: rev, template: t });
    assert.equal(r.status, 200, r.text); assert.ok(on(r.json.data.sections), t);
  }
  // a damaged stored page still shows them
  const v = await Mic.InvestmentMicrositeVersion.create({ microsite: msId, opportunity: opp, number: 900, status: 'published', approvedAt: new Date(), sections: [], design: { accent: 'javascript:alert(1)' } });
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $set: { live: v._id } });
  const m = (await h.api('GET', `/investments/opportunities/${slug}`)).json.data.microsite;
  assert.ok(on(m.sections));
  assert.equal(m.design.accent, 'navy'); // an unknown value falls back to the default
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { live: 1 } });
});

test('removing a picture or file from the listing never traps the builder', async () => {
  // a fresh listing in draft so its pictures can still be changed
  const o2 = (await as('kumar', 'POST', MINE, DRAFT)).json.data.id;
  const up = await as('kumar', 'POST', `${MINE}/${o2}/images`, file('image', h.PNG, 'b.png', 'image/png'));
  assert.equal(up.status, 201, up.text);
  const name = (await Inv.InvestmentOpportunity.findById(o2).lean()).images[0];
  const ctx = (await as('kumar', 'POST', `${MS}/opportunity/${o2}`)).json.data;
  const set = await as('kumar', 'PUT', `${MS}/${ctx.id}/draft`, { revision: 0, sections: ctx.draft.sections.map((s) => (s.type === 'gallery' ? { ...s, content: { ...s.content, images: [name] } } : s)) });
  assert.equal(set.status, 200, set.text);
  assert.equal((await as('kumar', 'DELETE', `${MINE}/${o2}/images/${name}`)).status, 200);
  const again = (await as('kumar', 'POST', `${MS}/opportunity/${o2}`)).json.data;
  assert.deepEqual(again.draft.sections.find((s) => s.type === 'gallery').content.images, []);
  assert.equal((await as('kumar', 'PUT', `${MS}/${ctx.id}/draft`, { revision: again.draft.revision, design: { accent: 'teal' } })).status, 200);
  // deleting the draft listing takes its page and all versions with it
  assert.equal((await as('kumar', 'DELETE', `${MINE}/${o2}`)).status, 200);
  assert.equal(await Mic.InvestmentMicrosite.countDocuments({ opportunity: o2 }), 0);
  assert.equal(await Mic.InvestmentMicrositeVersion.countDocuments({ microsite: ctx.id }), 0);
});

test('a closed listing cannot send a page for review', async () => {
  await Inv.InvestmentOpportunity.updateOne({ _id: opp }, { $set: { status: 'closed' } });
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { pending: 1 } });
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 409);
  await Inv.InvestmentOpportunity.updateOne({ _id: opp }, { $set: { status: 'published' } });
});

test('provider and admin responses are never cached', async () => {
  for (const [name, url] of [['kumar', `${MS}/${msId}/versions`], ['kumar', `${MS}/catalog`], ['admin', ADM]]) {
    const r = await as(name, 'GET', url);
    assert.match(r.headers.get('cache-control') || '', /no-store/, url);
  }
});

test('the accent colours stay readable: white text on each, and each on light and dark pages', () => {
  const rgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const lum = (x) => { const [r, g, b] = rgb(x).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((p, q) => q - p); return (hi + 0.05) / (lo + 0.05); };
  const lighten = (x) => `#${rgb(x).map((v) => Math.round(v * 0.45 + 255 * 0.55).toString(16).padStart(2, '0')).join('')}`; // the 45% mix the page uses on dark backgrounds
  for (const [name, hex] of Object.entries(cat.ACCENTS)) {
    assert.ok(ratio('#ffffff', hex) >= 4.5, `${name}: white text on the button is ${ratio('#ffffff', hex).toFixed(2)}`);
    for (const bg of ['#ffffff', '#fbf8f3']) assert.ok(ratio(hex, bg) >= 4.5, `${name} text on ${bg}`);
    for (const bg of ['#10151f', '#0a0f1c', '#111a2b']) assert.ok(ratio(lighten(hex), bg) >= 4.5, `${name} lightened text on ${bg}`);
  }
});

test('a page left without a draft gets one back when the builder opens', async () => {
  const live = await Mic.InvestmentMicrositeVersion.create({ microsite: msId, opportunity: opp, number: 901, status: 'published', approvedAt: new Date(), design: { accent: 'copper' },
    sections: (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft.sections });
  await Mic.InvestmentMicrositeVersion.updateOne({ microsite: msId, status: 'draft' }, { $set: { status: 'previous' } });
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { draft: 1 }, $set: { live: live._id } });
  const r = await as('kumar', 'POST', `${MS}/opportunity/${opp}`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.data.draft.status, 'draft');
  assert.equal(r.json.data.draft.design.accent, 'copper'); // started from the live page
  assert.equal(r.json.data.live.id, String(live._id));
  assert.equal(await Mic.InvestmentMicrositeVersion.countDocuments({ microsite: msId, status: 'draft' }), 1);
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { live: 1 } });
});
