// Facts behind the browser tests that failed before Phase 1 (docs/PHASE_2_IMPLEMENTATION_REPORT.md, section 6).
// They pin what the API really does, so the classification is checked, not assumed.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Project = require('../src/models/Project');

let employeeToken; let builder; let project; let service;
before(async () => {
  await h.start();
  const owner = await h.makeUser('owner');
  const portalUser = await h.makeUser('owner');
  builder = await h.makeUser('builder');
  project = await Project.create({ builder: builder._id, name: 'Scoped Towers', slug: `scoped-${process.pid}`, verificationStatus: 'verified', locality: 'Adyar', city: 'Chennai' });
  const employee = await h.makeUser('employee', { managedPortals: ['owner'], assignedUsers: [portalUser._id] });
  employeeToken = await h.login(employee);
  service = await h.makeUser('service');
  assert.ok(owner);
});
after(() => h.stop());

test('RBAC-API-EMPLOYEE: an employee may open the admin project and service lists, but sees only the people assigned to them', async () => {
  for (const url of ['/admin/projects', '/admin/services']) {
    const r = await h.api('GET', url, { token: employeeToken });
    assert.equal(r.status, 200, url);
    assert.ok(!JSON.stringify(r.json).includes('Scoped Towers'), `${url} must not show a builder this employee does not manage`);
  }
});

test('an employee cannot decide a project they do not manage, and a customer cannot open the lists at all', async () => {
  const decide = await h.api('PUT', `/admin/projects/${project._id}/verification`, { token: employeeToken, body: { decision: 'verified' } });
  assert.ok([403, 404].includes(decide.status), String(decide.status));
  assert.equal((await h.api('GET', '/admin/projects', { token: await h.login(await h.makeUser('buyer')) })).status, 403);
  assert.equal((await h.api('GET', '/admin/projects')).status, 401);
});

test('RBAC-UI-SERVICE: a service account is refused by the API when it tries to post a property (the page itself still opens)', async () => {
  const token = await h.login(service);
  const r = await h.api('POST', '/properties', { token, body: { title: 'Service posting a flat', purpose: 'sale', property_type: 'apartment', price: 100, locality: 'Adyar', city: 'Chennai', built_up_area: 500 } });
  assert.equal(r.status, 403, r.text);
});

test('ADMIN-MOD-02: a paused listing is still a page (without contact details), not a 404', async () => {
  const owner = await h.makeUser('owner');
  const paused = await h.makeProperty(owner, { status: 'inactive' });
  const r = await h.api('GET', `/properties/${paused._id}`);
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.text, /owner_phone|owner_email/);
  assert.equal(r.json.data.status, 'inactive');
});
