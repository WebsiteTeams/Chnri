// The feature list behind a microsite's dropdown.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { cleanFeatures, addFeatures, removeFeature, moveFeature, featureOptions, FEATURE_LIMIT, FEATURE_LENGTH } from '../src/microsite/builder/features.js';

describe('feature list', () => {
  test('only trimmed, distinct text is kept, within the limits', () => {
    assert.deepEqual(cleanFeatures([' Lift ', 'lift', '', 7, null, 'Gym']), ['Lift', 'Gym']);
    assert.deepEqual(cleanFeatures(undefined), []);
    assert.equal(cleanFeatures(['x'.repeat(200)])[0].length, FEATURE_LENGTH);
    assert.equal(cleanFeatures(Array.from({ length: 50 }, (_, i) => `f${i}`)).length, FEATURE_LIMIT);
  });

  test('add, remove and reorder', () => {
    const list = addFeatures([], 'Lift', 'Gym', 'Park');
    assert.deepEqual(list, ['Lift', 'Gym', 'Park']);
    assert.deepEqual(addFeatures(list, 'GYM'), list);
    assert.deepEqual(removeFeature(list, 1), ['Lift', 'Park']);
    assert.deepEqual(moveFeature(list, 2, -1), ['Lift', 'Park', 'Gym']);
    assert.deepEqual(moveFeature(list, 0, -1), list);
  });

  test('the dropdown offers the listing first and nothing already chosen', () => {
    const o = featureOptions(['Lift', 'Gym'], ['gym', 'Borewell'], ['Lift', 'Gym', 'CCTV']);
    assert.deepEqual(o.listing, ['Lift']);
    assert.ok(o.other.includes('CCTV'));
    assert.ok(!o.other.includes('Lift') && !o.other.includes('Borewell'));
  });
});
