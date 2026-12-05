// The microsite's Amenities section.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shownAmenities } from '../src/microsite/builder/features.js';

describe('Amenities section', () => {
  test('the listing amenities show until the lister chooses, and an empty choice stays empty', () => {
    assert.deepEqual(shownAmenities(['Lift', 'Gym'], undefined), ['Lift', 'Gym']);
    assert.deepEqual(shownAmenities(['Lift', 'Gym'], null), ['Lift', 'Gym']);
    assert.deepEqual(shownAmenities(['Lift', 'Gym'], ['Gym', 'Borewell']), ['Gym', 'Borewell']);
    assert.deepEqual(shownAmenities(['Lift'], []), []);
    assert.deepEqual(shownAmenities(undefined, undefined), []);
  });
});
