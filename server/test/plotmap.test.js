// The plot map's own rules: who may publish it and when, what happens to the
// last published version, and the image the shapes are drawn on.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const Property = require('../src/models/Property');
const PublishedMap = require('../src/models/PublishedMap');
const PlotMap = require('../src/models/PlotMap');

const { api } = h;
const IMAGE = 'https://example.com/layout.jpg';
const OTHER_IMAGE = 'https://example.com/layout-2.jpg';
const SQUARE = [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.4 }];

let owner;
let stranger;
let admin;
const t = {};

before(async () => {
  await h.start();
  await PlotMap.init();
  owner = await h.makeUser('owner', { name: 'Map Owner' });
  stranger = await h.makeUser('owner', { name: 'Map Stranger' });
  admin = await h.makeUser('admin', { name: 'Map Admin' });
  t.owner = await h.login(owner);
  t.stranger = await h.login(stranger);
  t.admin = await h.login(admin);
});
after(() => h.stop());

async function mapped({ status = 'active', unit = true } = {}) {
  const p = await h.makeProperty(owner, { propertyType: 'plot', status });
  const saved = await api('PUT', `/plot-maps/property/${p._id}`, { token: t.owner, body: { layoutImage: IMAGE } });
  const mapId = saved.json.data.project._id;
  if (unit) assert.equal((await api('POST', `/plot-maps/${mapId}/units`, { token: t.owner, body: { propertyNumber: '1', polygon: SQUARE } })).status, 201);
  return { p, mapId };
}
// a token of null means signed out (undefined would fall back to the owner)
const read = (p, token = t.owner) => api('GET', `/plot-maps/property/${p._id}`, { token });
const publish = (mapId, token = t.owner) => api('POST', `/plot-maps/${mapId}/publish`, { token });
const open = (p) => api('GET', `/plot-maps/public/property/${p._id}`);

describe('publishing a plot map', () => {
  test('a listing awaiting verification can be mapped but not published, even by an admin', async () => {
    for (const status of ['pending', 'rejected']) {
      const { p, mapId } = await mapped({ status });
      const project = (await read(p)).json.data.project;
      assert.ok(project.publishBlocked);
      assert.equal((await publish(mapId)).status, 409);
      assert.equal((await publish(mapId, t.admin)).status, 409);
      assert.equal(await PublishedMap.findOne({ property: p._id }), null);
      assert.equal((await read(p)).json.data.project.publishStatus, 'DRAFT');
      assert.equal((await open(p)).status, 404);
    }
  });

  test('versions are reported, and a refused republish leaves the live version alone', async () => {
    const { p, mapId } = await mapped();
    assert.equal((await read(p)).json.data.project.publishBlocked, null);
    assert.equal((await publish(mapId)).json.data.project.publishedVersion, 1);
    assert.equal((await publish(mapId)).json.data.version, 2);
    const project = (await read(p)).json.data.project;
    assert.equal(project.publishedVersion, 2);
    assert.ok(project.lastSavedAt);

    await Property.findByIdAndUpdate(p._id, { status: 'pending' }); // sent back for verification
    assert.equal((await publish(mapId)).status, 409);
    assert.equal((await PublishedMap.findOne({ property: p._id }).lean()).version, 2);
    assert.equal((await open(p)).status, 404, 'hidden while unverified');
    await Property.findByIdAndUpdate(p._id, { status: 'active' });
    assert.equal((await open(p)).json.data.version, 2);
  });

  test('only the lister or staff can read the draft or publish it', async () => {
    const { p, mapId } = await mapped();
    for (const token of [null, t.stranger]) {
      assert.ok([401, 403].includes((await read(p, token)).status));
      assert.ok([401, 403].includes((await publish(mapId, token)).status));
      assert.ok([401, 403].includes((await api('GET', `/plot-maps/${mapId}/units`, { token })).status));
    }
    assert.equal((await open(p)).status, 404, 'a draft is never public');
  });

  test('staff reach a map only for the portals they manage, and are bound by the same approval rule', async () => {
    const mine = await h.login(await h.makeUser('employee', { managedPortals: ['owner'] }));
    const other = await h.login(await h.makeUser('employee', { managedPortals: ['builder'] }));
    const { p, mapId } = await mapped({ status: 'pending' });
    assert.equal((await read(p, mine)).status, 200);
    assert.equal((await publish(mapId, mine)).status, 409);
    assert.equal((await read(p, other)).status, 403);
    assert.equal((await publish(mapId, other)).status, 403);
  });

  test('public data carries nothing of the dashboard', async () => {
    const { p, mapId } = await mapped();
    await publish(mapId);
    const view = (await open(p)).json.data;
    for (const key of ['publishBlocked', 'lastSavedAt', 'publishedVersion', 'hasUnpublishedChanges', 'createdBy']) {
      assert.ok(!(key in view.project), key);
    }
  });
});

describe('the image under the shapes', () => {
  const put = (p, body, token = t.owner) => api('PUT', `/plot-maps/property/${p._id}`, { token, body });

  test('is not swapped or removed under existing shapes without saying so', async () => {
    const { p } = await mapped();
    assert.equal((await put(p, { layoutImage: OTHER_IMAGE })).status, 409);
    assert.equal((await put(p, { layoutImage: null })).status, 409);
    assert.equal((await put(p, { layoutImage: null, keepShapes: true })).status, 409, 'removal is never forced');
    assert.equal((await put(p, { layoutImage: OTHER_IMAGE, keepShapes: 'yes' })).status, 409);
    assert.equal((await read(p)).json.data.project.layoutImage.url, IMAGE);
    assert.equal((await put(p, { layoutImage: IMAGE })).status, 200, 'the same image is no change');
    assert.equal((await put(p, { mapStyle: 'HOVER' })).status, 200);
    assert.equal((await put(p, { layoutImage: OTHER_IMAGE, keepShapes: true })).json.data.project.layoutImage.url, OTHER_IMAGE);
  });

  test('can be changed or removed freely while nothing is drawn', async () => {
    const { p } = await mapped({ unit: false });
    assert.equal((await put(p, { layoutImage: OTHER_IMAGE })).status, 200);
    assert.equal((await put(p, { layoutImage: null })).json.data.project.layoutImage, null);
  });

  test('a stranger cannot change it', async () => {
    const { p } = await mapped({ unit: false });
    assert.equal((await put(p, { layoutImage: OTHER_IMAGE }, t.stranger)).status, 403);
  });
});
