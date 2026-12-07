// The home page lists an administrator curates: who may change them and what
// visitors get to see.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const Project = require('../src/models/Project');
const Property = require('../src/models/Property');
const AuditLog = require('../src/models/AuditLog');

const t = {};
const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
let seq = 0;
const makeProject = (extra = {}) => {
  seq += 1;
  return Project.create({
    builder: u.builder._id, name: `Project ${seq}`, slug: `project-${seq}-${process.pid}`, locality: 'Guindy', city: 'Chennai',
    verificationStatus: 'verified', landownerName: 'Private Landowner', surveyNumbers: ['12/3'], reviewNote: 'internal note', ...extra,
  });
};
const put = (section, id, show, token = t.admin) => api('PUT', `/admin/home-page/${section}/${id}`, { token, body: { show } });
const showcase = async () => ok(await api('GET', '/home/showcase')).data;
const names = (rows) => rows.map((r) => r.name || r.title);

before(async () => {
  await h.start();
  u.admin = await h.makeUser('admin');
  u.staff = await h.makeUser('employee', { managedPortals: ['builder', 'owner'] });
  u.builder = await h.makeUser('builder');
  u.owner = await h.makeUser('owner');
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(h.stop);

describe('home page curation', () => {
  test('only an administrator may read or change the lists', async () => {
    const p = await makeProject();
    for (const token of [undefined, t.staff, t.builder, t.owner]) {
      const status = token ? 403 : 401;
      assert.equal((await api('GET', '/admin/home-page', { token })).status, status);
      assert.equal((await api('GET', '/admin/home-page/trending-projects/candidates', { token })).status, status);
      assert.equal((await api('PUT', `/admin/home-page/trending-projects/${p._id}`, { token, body: { show: true } })).status, status);
    }
    assert.equal((await put('no-such-section', p._id, true)).status, 404);
    assert.equal((await put('constructor', p._id, true)).status, 404);
    assert.equal((await put('trending-projects', '64b000000000000000000000', true)).status, 404);
  });

  test('projects: added, ordered, removed; unverified ones stay off', async () => {
    const [a, b] = [await makeProject({ name: 'Alpha Towers' }), await makeProject({ name: 'Beta Villas' })];
    const draft = await makeProject({ name: 'Draft Heights', verificationStatus: 'submitted' });
    assert.equal((await put('trending-projects', draft._id, true)).status, 409);

    ok(await put('trending-projects', a._id, true));
    ok(await put('trending-projects', b._id, true));
    ok(await put('featured-projects', a._id, true));
    let s = await showcase();
    assert.deepEqual(names(s.trending_projects), ['Beta Villas', 'Alpha Towers']);
    assert.deepEqual(names(s.featured_projects), ['Alpha Towers']);

    ok(await put('trending-projects', a._id, true)); // move to front
    assert.deepEqual(names((await showcase()).trending_projects), ['Alpha Towers', 'Beta Villas']);

    const raw = JSON.stringify(await showcase());
    for (const secret of ['Private Landowner', '12/3', 'internal note']) assert.ok(!raw.includes(secret), secret);

    // sent back for verification: gone from the page, still listed for the admin
    await Project.updateOne({ _id: a._id }, { verificationStatus: 'submitted' });
    assert.deepEqual(names((await showcase()).trending_projects), ['Beta Villas']);
    const mine = ok(await api('GET', '/admin/home-page', { token: t.admin })).data['trending-projects'].items;
    assert.equal(mine.find((i) => i.name === 'Alpha Towers').onHome, false);
    ok(await put('trending-projects', a._id, false)); // removing is always allowed
    ok(await put('trending-projects', b._id, false));
    assert.deepEqual((await showcase()).trending_projects, []);
    assert.ok(await AuditLog.exists({ action: 'home_trending_projects', admin: u.admin._id }));
  });

  test('the existing Feature button feeds the featured projects', async () => {
    const p = await makeProject({ name: 'Gamma Square' });
    ok(await api('PUT', `/admin/projects/${p._id}/feature`, { token: t.admin, body: { is_featured: true } }));
    assert.equal((await showcase()).featured_projects[0].name, 'Gamma Square');
  });

  test('elite properties: live listings only, and the lister cannot add their own', async () => {
    const live = await h.makeProperty(u.owner, { title: 'Sea view villa', ownerMinimumPrice: 4100000 });
    const pending = await h.makeProperty(u.owner, { title: 'Not yet approved', status: 'pending' });
    assert.equal((await put('elite-properties', pending._id, true)).status, 409);

    await api('PUT', `/properties/${live._id}`, { token: t.owner, body: { is_elite: true, isElite: true } });
    assert.equal((await Property.findById(live._id).lean()).isElite, false);

    await Property.updateOne({ _id: live._id }, { status: 'active' });
    const found = ok(await api('GET', '/admin/home-page/elite-properties/candidates?q=sea%20view', { token: t.admin })).data;
    assert.deepEqual(names(found), ['Sea view villa']);
    const before = (await Property.findById(live._id).lean()).updatedAt;
    ok(await put('elite-properties', live._id, true));
    assert.deepEqual((await Property.findById(live._id).lean()).updatedAt, before);

    const s = await showcase();
    assert.deepEqual(names(s.elite_properties), ['Sea view villa']);
    assert.equal(s.elite_properties[0].is_elite, true);
    assert.ok(!JSON.stringify(s).includes('4100000'));

    await Property.updateOne({ _id: live._id }, { status: 'sold' });
    assert.deepEqual((await showcase()).elite_properties, []);
  });

  test('each section shows no more than its limit', async () => {
    for (let i = 0; i < 8; i += 1) ok(await put('trending-projects', (await makeProject())._id, true));
    assert.equal((await showcase()).trending_projects.length, 6);
    const items = ok(await api('GET', '/admin/home-page', { token: t.admin })).data['trending-projects'].items;
    assert.equal(items.filter((i) => i.onHome).length, 6);
    assert.equal(items.filter((i) => i.hiddenReason).length, 2);
  });
});
