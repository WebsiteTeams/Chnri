// Feature walk-throughs (Microsite, Video Studio, 3D tour): remembered per account, per feature.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const User = require('../src/models/User');

const t = {};
const u = {};
const put = (who, feature, status) => api('PUT', `/onboarding/${feature}`, { token: t[who], body: { status } });
const me = async (who) => (await api('GET', '/auth/me', { token: t[who] })).json.user;

before(async () => {
  await h.start();
  for (const role of ['owner', 'agent', 'builder', 'service', 'buyer', 'admin', 'telecaller']) {
    u[role] = await h.makeUser(role);
    t[role] = await h.login(u[role]);
  }
  u.employee = await h.makeUser('employee', { managedPortals: ['owner'] });
  t.employee = await h.login(u.employee);
});
after(h.stop);

describe('onboarding status', () => {
  test('a new account has no walk-through status, so each one shows once', async () => {
    const user = await me('owner');
    assert.ok(!user.onboarding || !Object.keys(user.onboarding).length);
  });

  test('finishing one walk-through leaves the others untouched, and comes back with the session', async () => {
    const r = await put('owner', 'microsite', 'completed');
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.status, 'completed');
    const user = await me('owner');
    assert.equal(user.onboarding.microsite.status, 'completed');
    assert.ok(user.onboarding.microsite.at);
    assert.equal(user.onboarding.video, undefined);
    assert.equal(user.onboarding.tour, undefined);
    // a fresh sign-in (another device) sees the same
    const again = await h.login(u.owner);
    assert.equal((await api('GET', '/auth/me', { token: again })).json.user.onboarding.microsite.status, 'completed');
  });

  test('skipping is remembered separately for each feature', async () => {
    assert.equal((await put('owner', 'video', 'skipped')).json.status, 'skipped');
    assert.equal((await put('owner', 'tour', 'completed')).json.status, 'completed');
    const o = (await me('owner')).onboarding;
    assert.deepEqual([o.microsite.status, o.video.status, o.tour.status], ['completed', 'skipped', 'completed']);
  });

  test('the first answer stays: repeating or changing it writes nothing', async () => {
    const before = (await me('owner')).onboarding.video;
    const r = await put('owner', 'video', 'completed');
    assert.equal(r.status, 200);
    assert.equal(r.json.status, 'skipped');
    const after = (await me('owner')).onboarding.video;
    assert.deepEqual(after, before);
    // many at once still leave one record
    await Promise.all([1, 2, 3, 4].map(() => put('agent', 'microsite', 'skipped')));
    const doc = await User.findById(u.agent._id).select('onboarding').lean();
    assert.equal(doc.onboarding.microsite.status, 'skipped');
    assert.deepEqual(Object.keys(doc.onboarding), ['microsite']);
  });

  test('only people who can use a feature can record its walk-through', async () => {
    assert.equal((await put('buyer', 'microsite', 'completed')).status, 403);
    assert.equal((await put('buyer', 'video', 'completed')).status, 403);
    assert.equal((await put('service', 'microsite', 'completed')).status, 403, 'service providers have no property microsites');
    assert.equal((await put('service', 'tour', 'completed')).status, 403);
    assert.equal((await put('service', 'video', 'completed')).status, 200);
    assert.equal((await put('builder', 'microsite', 'completed')).status, 200);
    assert.equal((await put('employee', 'tour', 'completed')).status, 200);
    assert.equal((await put('employee', 'video', 'completed')).status, 403);
    assert.equal((await put('telecaller', 'video', 'completed')).status, 403, 'telecallers work in the telecalling module only');
    assert.ok(!(await User.findById(u.buyer._id).select('onboarding').lean()).onboarding?.microsite);
  });

  test('bad requests are refused', async () => {
    assert.equal((await api('PUT', '/onboarding/microsite', { body: { status: 'completed' } })).status, 401);
    assert.equal((await put('admin', 'plotmap', 'completed')).status, 404, 'Plotmap has its own guide and is not handled here');
    assert.equal((await put('admin', 'nope', 'completed')).status, 404);
    assert.equal((await put('admin', 'microsite', 'maybe')).status, 422);
    assert.equal((await api('PUT', '/onboarding/microsite', { token: t.admin, body: {} })).status, 422);
    assert.equal((await api('GET', '/onboarding/microsite', { token: t.admin })).status, 404, 'there is no read route: the status comes with the session');
  });

  test('a profile edit cannot set or clear a walk-through status', async () => {
    const r = await api('PUT', '/auth/profile', { token: t.admin, body: { name: 'Admin Renamed', onboarding: { video: { status: 'completed' } } } });
    assert.equal(r.status, 200, r.text);
    assert.ok(!(await me('admin')).onboarding?.video);
    assert.equal((await put('admin', 'video', 'completed')).status, 403, 'the Video Studio screens are for listers, not admins');
    await put('admin', 'microsite', 'completed');
    await api('PUT', '/auth/profile', { token: t.admin, body: { name: 'Admin Again' } });
    assert.equal((await me('admin')).onboarding.microsite.status, 'completed');
  });
});
