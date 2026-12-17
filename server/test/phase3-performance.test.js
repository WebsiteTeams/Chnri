// Phase 3 – listing performance (docs/PHASE_3_IMPLEMENTATION_REPORT.md). The answers must not change; only how they are found.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Property = require('../src/models/Property');

let owner;
before(async () => {
  await h.start();
  await Property.syncIndexes();
  owner = await h.makeUser('owner');
  for (let i = 0; i < 5; i += 1) await h.makeProperty(owner, { title: `Perf listing ${i}`, city: 'Chennai', isFeatured: i === 3 });
});
after(() => h.stop());

test('the default public listing is served from an index, with no in-memory sort', async () => {
  const plan = await Property.find({ status: 'active' }).sort({ isFeatured: -1, createdAt: -1, _id: 1 }).limit(12).explain('queryPlanner');
  const stages = JSON.stringify(plan.queryPlanner.winningPlan);
  assert.match(stages, /"indexName":"status_1_isFeatured_-1_createdAt_-1__id_1"/);
  assert.doesNotMatch(stages, /"stage":"SORT"/);
});

test('the listing endpoint answers as before: featured first, with page and total', async () => {
  const r = await h.api('GET', '/properties?limit=3&page=1');
  assert.equal(r.status, 200);
  assert.equal(r.json.limit, 3);
  assert.ok(r.json.total >= 5);
  assert.equal(r.json.pages, Math.ceil(r.json.total / 3));
  assert.equal(r.json.data.length, 3);
  assert.equal(r.json.data[0].title, 'Perf listing 3', 'the featured one comes first');
  const second = await h.api('GET', '/properties?limit=3&page=2');
  const ids = new Set([...r.json.data, ...second.json.data].map((p) => p.id || p._id));
  assert.equal(ids.size, r.json.data.length + second.json.data.length, 'pages do not repeat a listing');
});

test('sorting by relevance and by area still work (they use the computed path)', async () => {
  for (const sort of ['relevance', 'area-high', 'price-low', 'popular']) {
    const r = await h.api('GET', `/properties?sort=${sort}&q=Perf&limit=4`);
    assert.equal(r.status, 200, sort);
    assert.ok(r.json.data.length > 0 && r.json.total >= r.json.data.length, sort);
  }
});
