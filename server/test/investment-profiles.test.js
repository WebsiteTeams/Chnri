// Investment module, Phase 1: profiles, eligibility, admin decisions, settings, audit.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Inv = require('../src/models/Investment');
const Notification = require('../src/models/Notification');

const who = {};
const tokens = {};
const as = (name, method, url, body) => h.api(method, url, { token: tokens[name], body });
const apply = (name, role, details, extra = {}) => as(name, 'POST', `/investments/me/${role}/apply`, { details, acceptDisclaimer: true, ...extra });
const INVESTOR = { investorType: 'individual', city: 'Chennai' };
const PROVIDER = { organisation: 'Kumar Builders' };

before(async () => {
  await h.start();
  await Promise.all([Inv.InvestmentProfile.init(), Inv.InvestmentSettings.init()]);
  const people = {
    admin: ['admin'], asha: ['buyer'], ravi: ['owner'], kumar: ['builder'], meena: ['agent'],
    waiting: ['builder', { approvalStatus: 'pending' }], caller: ['telecaller'],
  };
  for (const [name, [role, extra]] of Object.entries(people)) {
    who[name] = await h.makeUser(role, extra);
    tokens[name] = await h.login(who[name]).catch(() => null);
  }
});
after(() => h.stop());

test('the disclaimer is public; everything personal needs a sign-in', async () => {
  const s = await h.api('GET', '/investments/settings');
  assert.equal(s.status, 200);
  assert.match(s.json.data.disclaimer, /not a fund manager/);
  assert.equal(s.json.data.flags.fixedReturnListings, false);
  assert.equal((await h.api('GET', '/investments/me')).status, 401);
  assert.equal((await h.api('POST', '/investments/calculate', { body: {} })).status, 401);
  assert.equal((await as('caller', 'GET', '/investments/me')).status, 403);
});

test('an existing account applies for roles it is eligible for, with no second account', async () => {
  const before = await require('../src/models/User').countDocuments();
  assert.equal((await apply('asha', 'investor', INVESTOR)).status, 201);
  assert.equal((await apply('kumar', 'provider', PROVIDER)).status, 201);
  assert.equal((await apply('ravi', 'provider', PROVIDER)).status, 201);
  assert.equal((await apply('meena', 'consultant', { firmName: 'Meena Realty', experienceYears: 6 })).status, 201);
  assert.equal(await require('../src/models/User').countDocuments(), before);
  const me = (await as('kumar', 'GET', '/investments/me')).json.data;
  assert.equal(me.roles.provider.status, 'pending');
  assert.equal(me.provider.providerType, 'builder'); // from the account
  assert.equal(me.roles.investor.status, 'none');
});

test('eligibility is enforced from the account, not the request', async () => {
  assert.equal((await apply('asha', 'provider', PROVIDER)).status, 403); // buyers cannot offer investments
  assert.equal((await apply('asha', 'consultant', {})).status, 403);
  assert.equal((await apply('kumar', 'consultant', {})).status, 403); // consultants are agents
  assert.equal((await apply('meena', 'provider', PROVIDER)).status, 403);
  assert.equal((await apply('waiting', 'provider', PROVIDER)).status, 403); // not yet approved
  assert.equal((await apply('admin', 'investor', INVESTOR)).status, 403);
  assert.equal((await apply('asha', 'banker', {})).status, 404);
});

test('the application cannot smuggle in a status, a user id, or skip the disclaimer', async () => {
  assert.equal((await apply('ravi', 'investor', { ...INVESTOR, status: 'approved' })).status, 400);
  assert.equal((await as('ravi', 'POST', '/investments/me/investor/apply', { details: INVESTOR })).status, 400);
  assert.equal((await as('ravi', 'POST', '/investments/me/investor/apply', { details: INVESTOR, acceptDisclaimer: false })).status, 400);
  assert.equal((await as('ravi', 'POST', '/investments/me/investor/apply', { details: INVESTOR, acceptDisclaimer: true, user: who.asha._id })).status, 400);
  assert.equal((await apply('asha', 'investor', INVESTOR)).status, 409); // already pending
  const me = (await as('ravi', 'GET', '/investments/me')).json.data;
  assert.equal(me.roles.investor.status, 'none');
});

test('a pending role grants nothing; only an admin decision does', async () => {
  const guard = require('../src/services/investment/core').requireInvestmentRole('investor');
  const r = { status: (c) => ({ json: (b) => { r.out = { c, b }; } }) };
  await guard({ user: who.asha }, r, () => { r.out = 'next'; });
  assert.equal(r.out.c, 403);
  assert.equal(r.out.b.code, 'INVESTMENT_ROLE_REQUIRED');

  const profile = await Inv.InvestmentProfile.findOne({ user: who.asha._id });
  assert.equal((await as('asha', 'POST', `/admin/investments/profiles/${profile._id}/investor/decision`, { decision: 'approve' })).status, 403);
  assert.equal((await as('asha', 'GET', '/admin/investments/overview')).status, 403);
  assert.equal((await as('asha', 'PUT', '/investments/me/investor/preferences', { models: [], categories: [], cities: [] })).status, 403);
});

test('admin queue, decisions with reasons, notifications and audit', async () => {
  const q = (await as('admin', 'GET', '/admin/investments/profiles?role=provider&status=pending')).json;
  assert.equal(q.total, 2);
  assert.equal((await as('admin', 'GET', '/admin/investments/profiles')).status, 400);
  const kumar = q.data.find((p) => String(p.user._id) === String(who.kumar._id));
  const ravi = q.data.find((p) => String(p.user._id) === String(who.ravi._id));
  const decide = (p, role, body) => as('admin', 'POST', `/admin/investments/profiles/${p.id}/${role}/decision`, body);

  assert.equal((await decide(kumar, 'provider', { decision: 'reject' })).status, 400); // needs a reason
  assert.equal((await decide(kumar, 'provider', { decision: 'suspend', reason: 'x' })).status, 409); // not approved yet
  assert.equal((await decide(kumar, 'provider', { decision: 'approve' })).json.data.roles.provider.status, 'approved');
  assert.equal((await decide(kumar, 'provider', { decision: 'approve' })).status, 409); // cannot approve twice
  assert.equal((await decide(ravi, 'provider', { decision: 'request_changes', reason: 'Add your RERA id' })).json.data.roles.provider.status, 'changes_requested');

  // the approved provider now passes the guard; the one sent back does not
  const guard = require('../src/services/investment/core').requireInvestmentRole('provider');
  for (const [name, expect] of [['kumar', 'next'], ['ravi', 403]]) {
    const r = { status: (c) => ({ json: () => { r.out = c; } }) };
    await guard({ user: who[name] }, r, () => { r.out = 'next'; });
    assert.equal(r.out, expect, name);
  }
  // ravi fixes and re-applies
  assert.equal((await apply('ravi', 'provider', { ...PROVIDER, reraId: 'TN/01/RERA' })).status, 201);
  assert.equal((await decide(ravi, 'provider', { decision: 'reject', reason: 'Documents unclear' })).json.data.roles.provider.status, 'rejected');
  assert.equal((await decide(kumar, 'provider', { decision: 'suspend', reason: 'Complaint under review' })).json.data.roles.provider.status, 'suspended');
  assert.equal((await decide(kumar, 'provider', { decision: 'reinstate' })).json.data.roles.provider.status, 'approved');

  const titles = (await Notification.find({ user: who.ravi._id, kind: 'investment' })).map((n) => n.title);
  assert.ok(titles.some((t) => /sent back/.test(t)) && titles.some((t) => /not approved/.test(t)));
  assert.ok((await Notification.countDocuments({ user: who.admin._id, kind: 'investment' })) >= 4); // admins were told of the applications

  const log = (await as('admin', 'GET', `/admin/investments/audit?subject=${who.kumar._id}`)).json;
  assert.deepEqual(log.data.map((e) => e.action).reverse(), ['provider_applied', 'provider_approve', 'provider_suspend', 'provider_reinstate']);
  assert.equal(log.data[0].actor.name, who.admin.name);
  assert.equal(log.data[0].from, 'suspended');
});

test('an approved investor sets preferences; bad ranges are refused', async () => {
  const p = await Inv.InvestmentProfile.findOne({ user: who.asha._id });
  await as('admin', 'POST', `/admin/investments/profiles/${p._id}/investor/decision`, { decision: 'approve' });
  const ok = await as('asha', 'PUT', '/investments/me/investor/preferences', { models: ['revenue_sharing'], categories: ['plots'], cities: ['Chennai'], minAmountPaise: 100000000, maxAmountPaise: 500000000 });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.data.investor.preferences.models, ['revenue_sharing']);
  assert.equal((await as('asha', 'PUT', '/investments/me/investor/preferences', { models: [], categories: [], cities: [], minAmountPaise: 9, maxAmountPaise: 1 })).status, 400);
  assert.equal((await as('asha', 'PUT', '/investments/me/investor/preferences', { models: ['guaranteed'], categories: [], cities: [] })).status, 400);
  assert.equal((await as('asha', 'PUT', '/investments/me/investor/preferences', { models: [], categories: [], cities: [], minAmountPaise: 1.5 })).status, 400);
});

test('the calculator uses the backend engine and keeps fixed returns off until enabled', async () => {
  const body = { model: 'net_profit_sharing', inputs: { eligibleRevenuePaise: 70000000000, eligibleCosts: [{ label: 'Project cost', amountPaise: 50000000000 }], sharePercent: '10' } };
  const r = await as('asha', 'POST', '/investments/calculate', body);
  assert.equal(r.status, 200);
  assert.equal(r.json.data.returnPaise, '2000000000');
  assert.equal(r.json.data.illustrative, true);
  assert.match(r.json.data.notice, /not a guaranteed/);
  assert.equal((await as('asha', 'POST', '/investments/calculate', { model: 'revenue_sharing', inputs: { eligibleRevenuePaise: -5, sharePercent: '10' } })).status, 400);

  const fixed = { model: 'fixed_return', inputs: { principalPaise: 2500000000, ratePercent: '10', period: 'one_time' } };
  assert.equal((await as('asha', 'POST', '/investments/calculate', fixed)).status, 403);
  const flip = await as('admin', 'PUT', '/admin/investments/settings', { flags: { fixedReturnListings: true } });
  assert.equal(flip.json.data.flags.fixedReturnListings, true);
  assert.equal((await as('asha', 'POST', '/investments/calculate', fixed)).json.data.totalPayablePaise, '2750000000');
  await as('admin', 'PUT', '/admin/investments/settings', { flags: { fixedReturnListings: false } });
});

test('changing the disclaimer raises the consent version and is audited; non-admins cannot', async () => {
  const before = (await h.api('GET', '/investments/settings')).json.data.consentVersion;
  assert.equal((await as('asha', 'PUT', '/admin/investments/settings', { disclaimer: 'x'.repeat(200) })).status, 403);
  assert.equal((await as('admin', 'PUT', '/admin/investments/settings', { disclaimer: 'too short' })).status, 400);
  assert.equal((await as('admin', 'PUT', '/admin/investments/settings', { flags: { handlesInvestorMoney: true } })).status, 400); // not switchable
  const text = `${'Investments carry risk and returns are never guaranteed. '.repeat(4)}`;
  assert.equal((await as('admin', 'PUT', '/admin/investments/settings', { disclaimer: text })).status, 200);
  assert.equal((await h.api('GET', '/investments/settings')).json.data.consentVersion, before + 1);
  const log = (await as('admin', 'GET', '/admin/investments/audit?entityType=InvestmentSettings')).json;
  assert.ok(log.data.some((e) => e.action === 'settings_updated' && e.changes.some((c) => c.field === 'disclaimer')));
  const ov = (await as('admin', 'GET', '/admin/investments/overview')).json.data;
  assert.equal(ov.provider.approved, 1);
  assert.equal(ov.investor.approved, 1);
});
