// Investment microsite builder, Phase 5: submit, review, publish, unpublish,
// roll back, suspend — and who may do each.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Mic = require('../src/models/InvestmentMicrosite');
const Notification = require('../src/models/Notification');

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

let opp; let slug; let msId; let draftId; let second;

async function liveListing(owner) {
  const c = await as(owner, 'POST', MINE, DRAFT); assert.equal(c.status, 201, c.text);
  const id = c.json.data.id;
  assert.equal((await as(owner, 'POST', `${MINE}/${id}/images`, file('image', h.PNG, 'a.png', 'image/png'))).status, 201);
  const d = await as(owner, 'POST', `${MINE}/${id}/documents`, file('file', pdf, 'deed.pdf', 'application/pdf', { kind: 'ownership', visibility: 'investors', label: 'Sale deed' }));
  assert.equal(d.status, 201, d.text);
  assert.equal((await as(owner, 'POST', `${MINE}/${id}/action`, { action: 'submit' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/documents/${d.json.data.id}/review`, { status: 'verified' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/opportunities/${id}/decision`, { decision: 'approve' })).status, 200);
  assert.equal((await as(owner, 'POST', `${MINE}/${id}/action`, { action: 'publish' })).status, 200);
  return id;
}
const headline = (text) => async () => {
  const cur = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft;
  const sections = cur.sections.map((s) => (s.type === 'hero' ? { ...s, content: { ...s.content, headline: text } } : s));
  const r = await as('kumar', 'PUT', `${MS}/${msId}/draft`, { revision: cur.revision, sections });
  assert.equal(r.status, 200, r.text);
};
const publicMs = async () => (await h.api('GET', `/investments/opportunities/${slug}`)).json.data.microsite;
const heroOf = (m) => m?.sections.find((s) => s.type === 'hero')?.content.headline;
const state = async () => (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data;
const decide = (vid, decision, note) => as('admin', 'POST', `${ADM}/${msId}/versions/${vid}/decision`, { decision, note });

before(async () => {
  await h.start();
  await Promise.all([...Object.values(Inv), ...Object.values(Mic)].filter((m) => m && m.init).map((m) => m.init()));
  for (const [name, role] of Object.entries({ admin: 'admin', kumar: 'builder', other: 'builder', asha: 'buyer' })) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  for (const name of ['kumar', 'other']) { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); p.roles.provider = { status: 'approved', appliedAt: new Date() }; await p.save(); }
  opp = await liveListing('kumar');
  slug = (await Inv.InvestmentOpportunity.findById(opp).lean()).slug;
  const ctx = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data;
  msId = ctx.id; draftId = ctx.draft.id;
});
after(() => h.stop());

test('submitting sends a copy for review and the draft stays editable', async () => {
  await headline('Fund Phase 1')();
  const r = await as('kumar', 'POST', `${MS}/${msId}/submit`, { note: 'First version' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.data.status, 'submitted');
  const s = await state();
  assert.equal(s.pending.status, 'submitted');
  assert.equal(s.draft.status, 'draft');
  assert.notEqual(s.pending.id, s.draft.id);
  // still editing while RNI reviews: the copy under review does not change
  await headline('Fund Phase 1 – edited later')();
  const copy = await as('kumar', 'GET', `${MS}/${msId}/versions/${s.pending.id}`);
  assert.equal(heroOf({ sections: copy.json.data.sections }), 'Fund Phase 1');
  // only one thing in review at a time
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 409);
  // nothing is public yet
  assert.equal(await publicMs(), null);
  const admins = await Notification.countDocuments({ user: who.admin._id, kind: 'investment', title: /for review/ });
  assert.equal(admins, 1);
});

test('only the owner can act on a page, and only approved versions publish', async () => {
  const pending = (await state()).pending.id;
  for (const [m, u, b] of [['POST', `${MS}/${msId}/submit`, {}], ['POST', `${MS}/${msId}/withdraw`], ['POST', `${MS}/${msId}/versions/${pending}/publish`], ['POST', `${MS}/${msId}/unpublish`], ['GET', `${MS}/${msId}/history`]]) {
    assert.equal((await as('other', m, u, b)).status, 404, `${m} ${u}`);
  }
  assert.equal((await as('asha', 'POST', `${MS}/${msId}/submit`, {})).status, 403);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${pending}/publish`)).status, 409); // not approved
  // review is for admins only
  assert.equal((await as('kumar', 'GET', ADM)).status, 403);
  assert.equal((await as('kumar', 'POST', `${ADM}/${msId}/versions/${pending}/decision`, { decision: 'approve' })).status, 403);
});

test('an admin sees the queue and a plain-language list of changes', async () => {
  const q = await as('admin', 'GET', ADM);
  assert.equal(q.status, 200, q.text);
  assert.equal(q.json.total, 1);
  assert.equal(q.json.data[0].micrositeId, msId);
  const detail = await as('admin', 'GET', `${ADM}/${msId}/versions/${q.json.data[0].versionId}`);
  assert.equal(detail.status, 200, detail.text);
  assert.ok(detail.json.data.changes.length >= 1);
  assert.equal(heroOf(detail.json.data.preview.microsite), 'Fund Phase 1');
  assert.equal(detail.json.data.preview.totalInvestmentPaise, DRAFT.totalInvestmentPaise);
});

test('rejecting needs a reason, tells the provider, and the provider can send again', async () => {
  const v = (await state()).pending.id;
  assert.equal((await decide(v, 'reject')).status, 400);
  assert.equal((await decide(v, 'reject', 'no')).status, 400);
  const r = await decide(v, 'reject', 'Please add a few pictures and describe the project.');
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.data.status, 'rejected');
  assert.equal((await decide(v, 'approve')).status, 409); // already decided
  const s = await state();
  assert.equal(s.pending.status, 'rejected');
  assert.equal(s.pending.reviewNote, 'Please add a few pictures and describe the project.');
  assert.equal(await Notification.countDocuments({ user: who.kumar._id, title: /needs changes/ }), 1);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${v}/publish`)).status, 409); // rejected is never publishable
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 201); // fixed and sent again
});

test('withdrawing takes it out of the queue; a withdrawn version cannot be approved', async () => {
  const v = (await state()).pending.id;
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/withdraw`)).json.data.status, 'withdrawn');
  assert.equal((await decide(v, 'approve')).status, 409);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/withdraw`)).status, 409);
  assert.equal((await as('admin', 'GET', ADM)).json.total, 0);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 201);
});

test('approve then publish: visitors see the page, and the listing figures are untouched', async () => {
  const v = (await state()).pending.id;
  const ok = await decide(v, 'approve', 'Looks good');
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.data.status, 'approved');
  assert.equal(await Notification.countDocuments({ user: who.kumar._id, title: /was approved/ }), 1);
  // while approved and unpublished, a new submission is blocked
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 409);
  const p = await as('kumar', 'POST', `${MS}/${msId}/versions/${v}/publish`);
  assert.equal(p.status, 200, p.text);
  assert.equal(p.json.data.status, 'published');
  assert.equal(heroOf(await publicMs()), 'Fund Phase 1 – edited later');
  const page = (await h.api('GET', `/investments/opportunities/${slug}`)).json.data;
  assert.equal(page.totalInvestmentPaise, DRAFT.totalInvestmentPaise);
  assert.equal((await state()).pending, null);
});

test('a newer version replaces the live one; the old one can be rolled back to', async () => {
  const v1 = (await state()).live.id;
  await headline('Fund Phase 1 – second look')();
  const sub = await as('kumar', 'POST', `${MS}/${msId}/submit`, {});
  assert.equal(sub.status, 201, sub.text);
  assert.equal((await decide(sub.json.data.id, 'approve')).status, 200);
  // the live page is the old one until the new one is published
  assert.equal(heroOf(await publicMs()), 'Fund Phase 1 – edited later');
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${sub.json.data.id}/publish`)).status, 200);
  assert.equal(heroOf(await publicMs()), 'Fund Phase 1 – second look');
  const list = (await as('kumar', 'GET', `${MS}/${msId}/versions`)).json.data;
  assert.equal(list.find((v) => v.id === v1).status, 'previous');
  assert.equal(list.find((v) => v.id === v1).approved, true);
  second = sub.json.data.id;
  // roll back
  const rb = await as('kumar', 'POST', `${MS}/${msId}/versions/${v1}/publish`);
  assert.equal(rb.status, 200, rb.text);
  assert.equal(heroOf(await publicMs()), 'Fund Phase 1 – edited later');
  assert.equal((await as('kumar', 'GET', `${MS}/${msId}/versions`)).json.data.find((v) => v.id === second).status, 'previous');
  // a version that was never approved cannot be published, even if it is old
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${draftId}/publish`)).status, 409);
  const rest = await as('kumar', 'POST', `${MS}/${msId}/versions/${second}/restore`, { replaceDraft: true });
  assert.equal(rest.status, 201, rest.text);
  const replaced = (await as('kumar', 'GET', `${MS}/${msId}/versions`)).json.data.find((v) => v.status === 'previous' && !v.approved);
  assert.ok(replaced);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${replaced.id}/publish`)).status, 409);
});

test('unpublishing returns the listing to the standard page, and an approved version can go back up', async () => {
  const live = (await state()).live.id;
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/unpublish`)).status, 200);
  assert.equal(await publicMs(), null);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/unpublish`)).status, 409);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${live}/publish`)).status, 200);
  assert.equal(heroOf(await publicMs()), 'Fund Phase 1 – edited later');
});

test('an admin can take a page down; the provider cannot put it back', async () => {
  assert.equal((await as('admin', 'POST', `${ADM}/${msId}/suspend`, { reason: '' })).status, 400);
  assert.equal((await as('admin', 'POST', `${ADM}/${msId}/suspend`, { reason: 'Wording makes a promise about profit' })).status, 200);
  assert.equal(await publicMs(), null);
  const s = await state();
  assert.match(s.suspended.reason, /promise/);
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${s.live.id}/publish`)).status, 403);
  assert.equal((await as('kumar', 'POST', `${ADM}/${msId}/unsuspend`)).status, 403);
  assert.equal((await as('admin', 'GET', `${ADM}?state=suspended`)).json.total, 1);
  assert.equal((await as('admin', 'POST', `${ADM}/${msId}/unsuspend`)).status, 200);
  assert.equal(heroOf(await publicMs()), 'Fund Phase 1 – edited later');
  assert.equal((await as('admin', 'GET', `${ADM}?state=live`)).json.total, 1);
});

test('publishing needs an approved, un-held opportunity', async () => {
  await Inv.InvestmentOpportunity.updateOne({ _id: opp }, { $set: { adminHold: true } });
  const live = (await state()).live.id;
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/versions/${live}/publish`)).status, 409);
  await Inv.InvestmentOpportunity.updateOne({ _id: opp }, { $set: { adminHold: false } });
  // a listing still in draft can prepare a page and submit it, but not publish it
  const o2 = (await as('kumar', 'POST', MINE, DRAFT)).json.data.id;
  const ms2 = (await as('kumar', 'POST', `${MS}/opportunity/${o2}`)).json.data;
  const sub = await as('kumar', 'POST', `${MS}/${ms2.id}/submit`, {});
  assert.equal(sub.status, 201, sub.text);
  assert.equal((await as('admin', 'POST', `${ADM}/${ms2.id}/versions/${sub.json.data.id}/decision`, { decision: 'approve' })).status, 200);
  const pub = await as('kumar', 'POST', `${MS}/${ms2.id}/versions/${sub.json.data.id}/publish`);
  assert.equal(pub.status, 409);
  assert.match(pub.json.message, /approved by RNI/);
});

test('submitting re-checks the whole draft, so a damaged one is refused', async () => {
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { pending: 1 } });
  const cur = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft;
  const bad = JSON.parse(JSON.stringify(cur.sections));
  bad.find((s) => s.type === 'overview').content.totalInvestmentPaise = 1;
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: cur.id }, { $set: { sections: bad } });
  assert.equal((await as('kumar', 'POST', `${MS}/${msId}/submit`, {})).status, 422);
  assert.equal(await Mic.InvestmentMicrositeVersion.countDocuments({ microsite: msId, status: 'submitted' }), 0);
});

test('every step is in the history, and only the owner can read it', async () => {
  const hist = await as('kumar', 'GET', `${MS}/${msId}/history`);
  assert.equal(hist.status, 200);
  const actions = hist.json.data.map((x) => x.action);
  for (const a of ['microsite_submitted', 'microsite_rejected', 'microsite_withdrawn', 'microsite_approved', 'microsite_published', 'microsite_unpublished', 'microsite_suspended', 'microsite_unsuspended']) {
    assert.ok(actions.includes(a), a);
  }
  const rej = hist.json.data.find((x) => x.action === 'microsite_rejected');
  assert.match(rej.reason, /pictures/);
  assert.equal(rej.by, 'admin');
  assert.equal((await as('other', 'GET', `${MS}/${msId}/history`)).status, 404);
});

test('two decisions at once: exactly one wins', async () => {
  await Mic.InvestmentMicrosite.updateOne({ _id: msId }, { $unset: { pending: 1 } });
  const cur = (await as('kumar', 'POST', `${MS}/opportunity/${opp}`)).json.data.draft;
  const clean = JSON.parse(JSON.stringify(cur.sections));
  delete clean.find((s) => s.type === 'overview').content.totalInvestmentPaise;
  await Mic.InvestmentMicrositeVersion.updateOne({ _id: cur.id }, { $set: { sections: clean } });
  const sub = await as('kumar', 'POST', `${MS}/${msId}/submit`, {});
  assert.equal(sub.status, 201, sub.text);
  const v = sub.json.data.id;
  const [a, b] = await Promise.all([decide(v, 'approve'), decide(v, 'reject', 'Needs a different headline please')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const final = (await as('kumar', 'GET', `${MS}/${msId}/versions/${v}`)).json.data.status;
  assert.equal(final, a.status === 200 ? 'approved' : 'rejected');
});
