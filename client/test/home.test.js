import test from 'node:test';
import assert from 'node:assert/strict';
import { heroCounters, withoutShown } from '../src/utils/homeData.js';

const ids = (list) => list.map((x) => x.id);
const items = (...n) => n.map((id) => ({ id }));

test('counters come from real numbers only', () => {
  const all = heroCounters({ properties: 20, projects: 6, agents: 3, builders: 2, cities: 3 });
  assert.deepEqual(all.map((c) => c.value), [20, 6, 5, 3]);
  assert.equal(heroCounters({}), null);
  assert.equal(heroCounters(null), null);
  assert.deepEqual(heroCounters({ properties: 4, agents: 1 }).map((c) => c.label), ['Live listings']);
});

test('items shown higher up are left out', () => {
  assert.deepEqual(ids(withoutShown(items(1, 2, 3, 4, 5), items(1, 2))), [3, 4, 5]);
});

test('a shelf is not emptied by de-duplication', () => {
  assert.deepEqual(ids(withoutShown(items(1, 2, 3), items(1, 2))), [1, 2, 3]);
  assert.deepEqual(ids(withoutShown(items(1), [])), [1]);
  assert.deepEqual(withoutShown(null, items(1)), []);
});
