// Investment module, Phase 7: access control across every area (no login, wrong role,
// someone else's record), mass-assignment, injection-shaped input, and complaints.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const anon = (method, url, body) => h.api(method, url, { body });
let seq = 0;
const OID = '64b64b64b64b64b64b64b64b';
let ids;

async function world() {
  seq += 1;
  const o = await Inv.InvestmentOpportunity.create({
    provider: who.kumar._id, status: 'published', publishedAt: new Date(), projectName: `Sec ${seq}`, title: `Sec ${seq}`, category: 'plots', city: 'Chennai',
    totalProjectValuePaise: 70000000000, totalInvestmentPaise: 20000000000, minInvestmentPaise: 500000000, maxInvestmentPaise: 5000000000, durationMonths: 24, startDate: new Date('2027-01-15'),
    terms: { model: 'net_profit_sharing', sharePercent: '10', revenueDefinition: 'x', costDefinition: 'y', returnFrequency: 'quarterly', repaymentConditions: 'z', exitConditions: 'w' },
  });
  const e = await Inv.InvestmentEnquiry.create({ enquiryId: `ENQ-SEC${String(seq).padStart(7, '0')}`, opportunity: o._id, investor: who.asha._id, provider: who.kumar._id, amountPaise: 1000000000, status: 'agreement_signed', active: true, message: 'private message' });
  const a = await Inv.InvestmentAgreement.create({ agreementNo: `AGR-SEC${String(seq).padStart(7, '0')}`, opportunity: o._id, enquiry: e._id, investor: who.asha._id, provider: who.kumar._id, status: 'active', signedAt: new Date(), version: 1,
    current: { amountPaise: 1000000000, startDate: new Date('2027-01-15'), maturityDate: new Date('2029-01-15'), durationMonths: 24, terms: o.terms, schedule: [] } });
  const t = await Inv.InvestmentTransaction.create({ txnId: `TXN-SEC${seq}`, agreement: a._id, opportunity: o._id, investor: who.asha._id, provider: who.kumar._id, kind: 'investment', amountPaise: 1000, paidOn: new Date('2026-12-01'), mode: 'upi', recordedBy: who.asha._id, recordedByRole: 'investor' });
  return { o: String(o._id), e: String(e._id), a: String(a._id), t: String(t._id) };
}

before(async () => {
  await h.start();
  await Promise.all(Object.values(Inv).filter((m) => m.init).map((m) => m.init()));
  const people = { admin: ['admin'], kumar: ['builder'], asha: ['buyer'], vikram: ['buyer'], nobody: ['buyer'], mallory: ['builder'] };
  for (const [name, [role]] of Object.entries(people)) { who[name] = await h.makeUser(role); tokens[name] = await h.login(who[name]); }
  const approve = async (name, roles) => { const p = await Inv.InvestmentProfile.create({ user: who[name]._id }); for (const r of roles) p.roles[r] = { status: 'approved', appliedAt: new Date() }; await p.save(); };
  await approve('kumar', ['provider']); await approve('asha', ['investor']); await approve('vikram', ['investor']); await approve('mallory', ['provider']);
  ids = await world();
});
after(() => h.stop());

const protectedRoutes = () => [
  ['GET', '/investments/me'], ['GET', '/investments/me/kyc'], ['POST', '/investments/calculate', {}],
  ['GET', '/investments/opportunities/mine'], ['GET', '/investments/enquiries/mine'], ['GET', '/investments/enquiries/received'],
  ['GET', '/investments/agreements/investor'], ['GET', '/investments/agreements/provider'], ['GET', `/investments/agreements/investor/${ids.a}`],
  ['GET', `/investments/agreements/investor/${ids.a}/ledger`], ['POST', `/investments/agreements/provider/${ids.a}/complete`],
  ['POST', `/investments/agreements/investor/${ids.a}/transactions/${ids.t}/decision`, { decision: 'verify' }],
  ['GET', '/investments/dashboard/investor'], ['GET', '/investments/dashboard/provider'], ['GET', '/investments/dashboard/consultant'],
  ['GET', '/investments/referrals/mine'], ['GET', '/investments/referrals/incoming'], ['GET', `/investments/updates/opportunity/${ids.o}`], ['GET', '/investments/updates/feed'],
  ['POST', '/investments/complaints', {}], ['GET', '/investments/complaints/mine'],
  ['GET', '/admin/investments/overview'], ['GET', '/admin/investments/complaints'], ['GET', '/admin/investments/report'], ['GET', '/admin/investments/transactions'],
  ['GET', '/admin/investments/audit'], ['GET', '/admin/investments/profiles'], ['PUT', '/admin/investments/settings', {}], ['GET', `/admin/investments/agreements/${ids.a}/ledger`],
];

test('every protected investment route refuses a visitor who is not logged in', async () => {
  for (const [m, u, b] of protectedRoutes()) assert.equal((await anon(m, u, b)).status, 401, `${m} ${u}`);
});

test('admin routes refuse every non-admin, including approved providers and investors', async () => {
  for (const name of ['asha', 'kumar', 'nobody']) {
    for (const [m, u, b] of protectedRoutes().filter((r) => r[1].startsWith('/admin/'))) assert.equal((await as(name, m, u, b)).status, 403, `${name} ${m} ${u}`);
  }
});

test('a member with no investment approval cannot use the investor, provider or consultant areas', async () => {
  for (const [m, u, b] of [
    ['GET', '/investments/enquiries/mine'], ['GET', '/investments/agreements/investor'], ['GET', '/investments/dashboard/investor'], ['GET', '/investments/dashboard/provider'], ['GET', '/investments/dashboard/consultant'],
    ['GET', '/investments/opportunities/mine'], ['GET', '/investments/referrals/incoming'],
  ]) assert.equal((await as('nobody', m, u, b)).status, 403, `${m} ${u}`);
  assert.equal((await as('nobody', 'POST', '/investments/complaints', { category: 'other', details: 'x'.repeat(30), opportunityId: ids.o })).status, 403);
});

test('another member cannot read or act on someone else\'s enquiry, agreement, payment or updates (404, not 403)', async () => {
  for (const name of ['vikram', 'mallory']) {
    const side = name === 'vikram' ? 'investor' : 'provider';
    assert.equal((await as(name, 'GET', `/investments/agreements/${side}/${ids.a}`)).status, 404, `${name} agreement`);
    assert.equal((await as(name, 'GET', `/investments/agreements/${side}/${ids.a}/ledger`)).status, 404, `${name} ledger`);
    assert.equal((await as(name, 'POST', `/investments/agreements/${side}/${ids.a}/transactions/${ids.t}/decision`, { decision: 'verify' })).status, 404, `${name} verify`);
    assert.equal((await as(name, 'GET', `/investments/agreements/${side}/${ids.a}/transactions/${ids.t}/proof`)).status, 404, `${name} proof`);
  }
  assert.equal((await as('vikram', 'GET', `/investments/enquiries/mine/${ids.e}`)).status, 404);
  assert.equal((await as('mallory', 'GET', `/investments/enquiries/received/${ids.e}`)).status, 404);
  assert.equal((await as('mallory', 'GET', `/investments/updates/opportunity/${ids.o}`)).status, 404);
  assert.equal((await as('mallory', 'PUT', `/investments/opportunities/mine/${ids.o}`, { title: 'hijacked listing' })).status, 404);
  assert.equal((await as('mallory', 'POST', `/investments/opportunities/mine/${ids.o}/action`, { action: 'pause' })).status, 404);
  assert.equal((await Inv.InvestmentOpportunity.findById(ids.o)).title.startsWith('Sec'), true);
  assert.equal((await as('vikram', 'POST', '/investments/complaints', { category: 'other', details: 'x'.repeat(30), agreementId: ids.a })).status, 404);
});

test('the two parties see each other only what they should', async () => {
  const p = (await as('kumar', 'GET', `/investments/enquiries/received/${ids.e}`)).json.data;
  assert.equal('phone' in (p.investor || {}), false); assert.equal('email' in (p.investor || {}), false); // contact is shared only with consent
  const inv = JSON.stringify((await as('asha', 'GET', `/investments/enquiries/mine/${ids.e}`)).json);
  assert.equal(/"notes"/.test(inv), false); // the provider's private notes never reach the investor
  const kyc = await as('kumar', 'GET', `/investments/me/kyc`);
  assert.equal(JSON.stringify(kyc.json).includes(String(who.asha._id)), false);
});

test('requests cannot grant themselves approval, set another owner, or smuggle operators', async () => {
  // role status changes only through an admin decision
  await as('nobody', 'POST', '/investments/me/investor/apply', { status: 'approved', roles: { investor: { status: 'approved' } } });
  const p = await Inv.InvestmentProfile.findOne({ user: who.nobody._id });
  assert.notEqual(p?.roles?.investor?.status, 'approved');
  const before = await Inv.InvestmentOpportunity.findById(ids.o).lean();
  const r = await as('kumar', 'PUT', `/investments/opportunities/mine/${ids.o}`, { provider: String(who.mallory._id), status: 'published' });
  assert.ok(r.status >= 400); // unknown fields are refused, not ignored
  assert.equal(String((await Inv.InvestmentOpportunity.findById(ids.o).lean()).provider), String(before.provider));
  for (const q of ['?status[$ne]=x', '?city[$regex]=.*', '?sort=$where']) assert.ok([200, 400].includes((await anon('GET', `/investments/opportunities${q}`)).status), q);
  assert.equal((await as('admin', 'POST', `/admin/investments/transactions/${ids.t}/decision`, { decision: { $ne: 'x' }, note: 'abc' })).status >= 400 && true, true);
  assert.equal((await Inv.InvestmentTransaction.findById(ids.t)).status, 'recorded');
  assert.equal((await as('asha', 'GET', '/investments/enquiries/mine/not-an-id')).status, 422);
  assert.equal((await as('asha', 'GET', `/investments/enquiries/mine/${OID}`)).status, 404);
});

test('complaints: filed by approved members about something they can see, answered by RNI, private from the other party', async () => {
  const body = { category: 'payment_issue', details: 'The provider has not confirmed my payment for three weeks.', agreementId: ids.a };
  assert.equal((await as('asha', 'POST', '/investments/complaints', { ...body, details: 'short' })).status, 400);
  assert.equal((await as('asha', 'POST', '/investments/complaints', { ...body, agreementId: undefined })).status, 400); // must name a listing or agreement
  assert.equal((await as('asha', 'POST', '/investments/complaints', { ...body, against: String(who.vikram._id) })).status, 400); // the other party is worked out by the server
  const c = await as('asha', 'POST', '/investments/complaints', body);
  assert.equal(c.status, 201, c.text);
  const saved = await Inv.InvestmentComplaint.findById(c.json.data.id);
  assert.equal(String(saved.against), String(who.kumar._id)); assert.equal(saved.reporterRole, 'investor');
  assert.equal((await as('kumar', 'GET', '/investments/complaints/mine')).json.data.length, 0); // the provider is not told
  assert.equal((await as('vikram', 'GET', '/investments/complaints/mine')).json.data.length, 0);
  // a listing complaint needs a listing the reporter could see
  const draft = await Inv.InvestmentOpportunity.create({ provider: who.kumar._id, status: 'draft', projectName: 'Hidden', title: 'Hidden', category: 'plots', city: 'X', totalProjectValuePaise: 1, totalInvestmentPaise: 1, minInvestmentPaise: 1, maxInvestmentPaise: 1, durationMonths: 1 });
  assert.equal((await as('vikram', 'POST', '/investments/complaints', { category: 'other', details: 'x'.repeat(30), opportunityId: String(draft._id) })).status, 404);
  assert.equal((await as('vikram', 'POST', '/investments/complaints', { category: 'misleading_listing', details: 'The area stated does not match the papers.', opportunityId: ids.o })).status, 201);
  // admin sees both and answers
  const list = (await as('admin', 'GET', '/admin/investments/complaints?status=open')).json.data;
  assert.ok(list.length >= 2);
  assert.equal((await as('admin', 'POST', `/admin/investments/complaints/${c.json.data.id}/decision`, { status: 'resolved' })).status, 400); // needs a response
  assert.equal((await as('admin', 'POST', `/admin/investments/complaints/${c.json.data.id}/decision`, { status: 'resolved', note: 'We contacted the provider and the payment is now verified.' })).status, 200);
  assert.equal((await as('admin', 'POST', `/admin/investments/complaints/${c.json.data.id}/decision`, { status: 'dismissed', note: 'again' })).status, 409); // already closed
  const mine = (await as('asha', 'GET', '/investments/complaints/mine')).json.data[0];
  assert.equal(mine.status, 'resolved'); assert.match(mine.response, /payment is now verified/);
  assert.equal('against' in mine, false); // the reporter is never shown internal fields
  assert.ok(await Inv.InvestmentAuditLog.findOne({ action: 'complaint_resolved' }));
  assert.equal((await as('admin', 'GET', '/admin/investments/report')).status, 200);
});
