// Services platform, phase 3a: one provider account across divisions, the home
// division's verification, and admin-managed categories.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api, PNG } = h;
const User = require('../src/models/User');
const ServiceCategory = require('../src/models/ServiceCategory');
const ProfessionalProfile = require('../src/models/ProfessionalProfile');
const ServiceProviderProfile = require('../src/models/ServiceProviderProfile');
const Notification = require('../src/models/Notification');
const AuditLog = require('../src/models/AuditLog');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };

before(async () => {
  await h.start();
  await Promise.all([ServiceProviderProfile.init(), ServiceCategory.init(), ProfessionalProfile.init()]);
  u.admin = await h.makeUser('admin');
  u.staff = await h.makeUser('employee', { managedPortals: ['service'] });
  u.outsider = await h.makeUser('employee', { managedPortals: ['owner'] });
  u.buyer = await h.makeUser('buyer');
  for (const k of ['admin', 'staff', 'outsider', 'buyer']) t[k] = await h.login(u[k]);
});
after(h.stop);

const provider = async (key, extra = {}) => {
  u[key] = await h.makeUser('service', { approvalStatus: 'pending', ...extra });
  t[key] = await h.login(u[key]);
};
const me = async (key) => ok(await api('GET', '/service-providers/me', { token: t[key] })).data;
const addDivision = (key, division) => api('POST', '/service-providers/me/divisions', { token: t[key], body: { division } });
const dropDivision = (key, division) => api('DELETE', `/service-providers/me/divisions/${division}`, { token: t[key] });
const saveProfile = (key, body) => api('PUT', '/service-provider/profile', { token: t[key], body });
const upload = (key, type) => api('POST', '/service-provider/documents', { token: t[key], body: h.fileForm('file', PNG, 'image/png', `${type}.png`, { type, id_number: 'ABCPE1234F' }) });
const submitHome = (key) => api('POST', '/service-verification/divisions/home/submit', { token: t[key] });
const decide = (action, key, body, as = 'staff') => api('POST', `/service-verification/${u[key]._id}/divisions/home/${action}`, { token: t[as], body });

describe('divisions on one account', () => {
  test('an account from before divisions is professional, and only service providers get in', async () => {
    await provider('legacy');
    const s = await me('legacy');
    assert.deepEqual(s.divisions, ['professional']);
    assert.deepEqual(s.division_status, { professional: 'draft', home: 'none' });
    assert.ok(s.modules.professional.includes('portfolio'));
    assert.equal(s.modules.home, undefined);
    assert.equal(await ServiceProviderProfile.countDocuments({ user: u.legacy._id }), 1);

    assert.equal((await api('GET', '/service-providers/me')).status, 401);
    assert.equal((await api('GET', '/service-providers/me', { token: t.buyer })).status, 403);
  });

  test('a division is added once, dropped only when not live, and never the last one', async () => {
    await provider('dual');
    ok(await addDivision('dual', 'home'), 201);
    assert.equal((await addDivision('dual', 'home')).status, 409);
    const s = await me('dual');
    assert.deepEqual(s.divisions, ['professional', 'home']);
    assert.equal(s.division_status.home, 'draft');
    assert.ok(s.modules.home.includes('bookings') && s.modules.professional.includes('projects'));

    ok(await dropDivision('dual', 'home'));
    assert.deepEqual((await me('dual')).divisions, ['professional']);
    assert.equal((await dropDivision('dual', 'professional')).status, 409, 'the last division stays');
    assert.equal((await dropDivision('dual', 'home')).status, 404);
    assert.equal((await api('POST', '/service-providers/me/divisions', { token: t.dual, body: { division: 'stage' } })).status, 422);
  });

  test('the old professional application still works, and refuses a home-only account', async () => {
    await provider('homeonly');
    ok(await addDivision('homeonly', 'home'), 201);
    ok(await dropDivision('homeonly', 'professional'));
    assert.deepEqual((await me('homeonly')).divisions, ['home']);
    const r = await api('POST', '/service-provider/submit-for-review', { token: t.homeonly });
    assert.equal(r.status, 409);
    // the profile still says which divisions the account has
    const p = ok(await api('GET', '/service-provider/profile', { token: t.homeonly })).data;
    assert.deepEqual(p.divisions, ['home']);
  });
});

describe('home division verification', () => {
  test('submission needs a name and identity documents, and happens once', async () => {
    await provider('shop');
    ok(await addDivision('shop', 'home'), 201);
    ok(await dropDivision('shop', 'professional'));
    assert.equal((await submitHome('legacy')).status, 403, 'not registered for home');

    let status = ok(await api('GET', '/service-verification/status', { token: t.shop })).data;
    assert.equal(status.home.can_submit, false);
    assert.equal((await submitHome('shop')).status, 422);

    ok(await saveProfile('shop', { entity_type: 'proprietorship', legal_entity_name: 'Kumar Plumbing Works' }));
    assert.equal((await submitHome('shop')).status, 422, 'still no identity document');
    ok(await upload('shop', 'pan'), 201);
    status = ok(await api('GET', '/service-verification/status', { token: t.shop })).data;
    assert.equal(status.home.can_submit, true);
    assert.deepEqual(status.home.identity_documents_uploaded, ['pan']);

    ok(await submitHome('shop'));
    assert.equal((await submitHome('shop')).status, 409);
    const s = await me('shop');
    assert.equal(s.division_status.home, 'submitted');
    assert.equal(s.verification.identity, 'under_review');
    assert.equal((await dropDivision('shop', 'home')).status, 409, 'under review');
    assert.ok(await Notification.exists({ user: u.staff._id, title: /Home services application/ }), 'reviewers are told');
  });

  test('staff scope: nobody outside the service portal reaches the queue or a decision', async () => {
    assert.equal((await api('GET', '/service-verification/queue', { token: t.outsider })).status, 403);
    assert.equal((await api('GET', '/service-verification/queue', { token: t.buyer })).status, 403);
    assert.equal((await api('GET', '/service-verification/queue')).status, 401);
    assert.equal((await decide('approve', 'shop', {}, 'outsider')).status, 403);
    assert.equal((await decide('approve', 'shop', {}, 'buyer')).status, 403);

    const q = ok(await api('GET', '/service-verification/queue?division=home&status=submitted', { token: t.staff })).data;
    const row = q.find((r) => r.user_id === String(u.shop._id));
    assert.ok(row);
    assert.equal(row.division_status.home, 'submitted');
    const all = ok(await api('GET', '/service-verification/queue?division=home', { token: t.admin })).data;
    assert.ok(all.every((r) => r.divisions.includes('home')));
  });

  test('approval waits for verified identity, then the home-only account becomes approved', async () => {
    assert.equal((await decide('approve', 'shop', {})).status, 422, 'identity is not verified yet');
    // identity is reviewed through the existing review route, which now accepts a home application
    ok(await api('PUT', `/admin/service-applications/${u.shop._id}/identity`, { token: t.staff, body: { decision: 'verified' } }));
    assert.equal((await decide('approve', 'legacy', {})).status, 404, 'no home application');

    ok(await decide('approve', 'shop', {}));
    const s = await me('shop');
    assert.equal(s.division_status.home, 'active');
    assert.equal((await User.findById(u.shop._id)).approvalStatus, 'approved');
    assert.equal((await decide('approve', 'shop', {})).status, 409);
    assert.ok(await AuditLog.exists({ targetUser: u.shop._id, action: 'service_home_approve' }));
  });

  test('suspend and reactivate need the right state, and suspension asks for a reason', async () => {
    assert.equal((await decide('reactivate', 'shop', {})).status, 409);
    assert.equal((await decide('suspend', 'shop', {})).status, 422);
    ok(await decide('suspend', 'shop', { reason: 'Customer complaints' }));
    assert.equal((await me('shop')).division_status.home, 'suspended');
    assert.equal((await decide('suspend', 'shop', { reason: 'again' })).status, 409);
    ok(await decide('reactivate', 'shop', {}));
    assert.equal((await me('shop')).division_status.home, 'active');
  });

  test('a rejection needs a reason and can be resubmitted', async () => {
    await provider('rej');
    ok(await addDivision('rej', 'home'), 201);
    ok(await saveProfile('rej', { legal_entity_name: 'Rej Services' }));
    ok(await upload('rej', 'pan'), 201);
    assert.equal((await decide('reject', 'rej', { reason: 'Not ready' })).status, 409, 'not submitted yet');
    ok(await submitHome('rej'));
    assert.equal((await decide('reject', 'rej', {})).status, 422);
    ok(await decide('reject', 'rej', { reason: 'PAN image is unreadable' }));
    const s = await me('rej');
    assert.equal(s.division_status.home, 'rejected');
    assert.equal(s.verification.home_reason, 'PAN image is unreadable');
    ok(await submitHome('rej'));
    assert.equal((await me('rej')).division_status.home, 'submitted');
  });

  test('professional verification is independent of the home division', async () => {
    await provider('both');
    ok(await addDivision('both', 'home'), 201);
    const before = (await me('both')).division_status;
    assert.equal(before.professional, 'draft');
    await ServiceProviderProfile.updateOne({ user: u.both._id }, { lifecycleStatus: 'active' });
    const after = (await me('both')).division_status;
    assert.deepEqual(after, { professional: 'active', home: 'draft' });
  });
});

describe('categories', () => {
  test('defaults are public, split by division', async () => {
    const all = ok(await api('GET', '/service-categories')).data;
    assert.ok(all.some((c) => c.division === 'professional' && c.key === 'architect' && c.label === 'Architect'));
    assert.ok(all.some((c) => c.division === 'professional' && c.key === 'real_estate_consultant'));
    const home = ok(await api('GET', '/service-categories?division=home')).data;
    assert.ok(home.length >= 9 && home.every((c) => c.division === 'home'));
    assert.ok(home.some((c) => c.key === 'plumbing'));
    assert.ok(!all.some((c) => c.key === 'other'));
  });

  test('only staff in charge of services change them', async () => {
    const body = { division: 'home', key: 'gardening', label: 'Gardening' };
    assert.equal((await api('POST', '/service-categories', { body })).status, 401);
    assert.equal((await api('POST', '/service-categories', { token: t.buyer, body })).status, 403);
    assert.equal((await api('POST', '/service-categories', { token: t.outsider, body })).status, 403);
    const created = ok(await api('POST', '/service-categories', { token: t.staff, body }), 201).data;
    assert.equal(created.label, 'Gardening');
    assert.equal((await api('POST', '/service-categories', { token: t.staff, body })).status, 409);
    assert.equal((await api('POST', '/service-categories', { token: t.staff, body: { ...body, key: 'Bad Key!' } })).status, 422);

    const edited = ok(await api('PUT', `/service-categories/${created.id}`, { token: t.staff, body: { label: 'Garden care', key: 'changed', division: 'professional' } })).data;
    assert.equal(edited.label, 'Garden care');
    assert.equal(edited.key, 'gardening', 'the key is what portfolios refer to');
    assert.equal(edited.division, 'home');

    ok(await api('PUT', `/service-categories/${created.id}`, { token: t.staff, body: { active: false } }));
    assert.ok(!ok(await api('GET', '/service-categories?division=home')).data.some((c) => c.key === 'gardening'));
    assert.ok(!ok(await api('GET', '/service-categories?division=home&include_inactive=1', { token: t.buyer })).data.some((c) => c.key === 'gardening'), 'inactive ones are for staff');
    assert.ok(ok(await api('GET', '/service-categories?division=home&include_inactive=1', { token: t.staff })).data.some((c) => c.key === 'gardening'));

    ok(await api('DELETE', `/service-categories/${created.id}`, { token: t.staff }));
    assert.equal((await api('DELETE', `/service-categories/${created.id}`, { token: t.staff })).status, 404);
  });

  test('a category a portfolio uses cannot be deleted', async () => {
    const arch = await ServiceCategory.findOne({ division: 'professional', key: 'architect' });
    await ProfessionalProfile.create({ user: u.admin._id, slug: 'cat-check', displayName: 'X', categoryKeys: ['architect'] });
    assert.equal((await api('DELETE', `/service-categories/${arch._id}`, { token: t.admin })).status, 409);
  });
});
