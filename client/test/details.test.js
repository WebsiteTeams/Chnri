// The property details of a microsite's About section.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { listingDetails, shownDetails, pickedDetails, DETAIL_LENGTH } from '../src/microsite/builder/details.js';

// the same wording rule as utils/format.js
const title = (v) => String(v).split(/[-_ ]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
const fmt = { titleCase: title, area: (v, u) => `${v} ${u}`, rupees: (v) => `Rs ${v}`, shortDate: String };

const flat = {
  entity_type: 'property', property_type: 'apartment', bhk: 3, bathrooms: 2, built_up_area: 1500, carpet_area: 1200,
  area_unit: 'sqft', furnishing: 'semi-furnished', facing: 'East', floor_no: 0, total_floors: 5,
  possession: 'under-construction', age_years: 0,
};
const keys = (list) => list.map((d) => d.key);

describe('About section details', () => {
  test('all the stated details show by default, including ground floor and a new building', () => {
    const shown = shownDetails(flat, undefined, undefined, fmt);
    assert.deepEqual(keys(shown), ['bedrooms', 'bathrooms', 'built_up_area', 'furnishing', 'facing', 'floor', 'possession', 'property_type', 'carpet_area', 'age']);
    const value = Object.fromEntries(shown.map((d) => [d.key, d.value]));
    assert.equal(value.bedrooms, '3 BHK');
    assert.equal(value.floor, '0 of 5');
    assert.equal(value.possession, 'Under Construction');
    assert.equal(value.age, '0 years');
  });

  test('a chosen list sets what shows and in which order', () => {
    assert.deepEqual(keys(shownDetails(flat, ['age', 'bedrooms', 'age', 'nonsense'], undefined, fmt)), ['age', 'bedrooms']);
    assert.deepEqual(shownDetails(flat, [], undefined, fmt), []);
  });

  test('a detail the listing does not state is never shown', () => {
    const plot = { entity_type: 'property', property_type: 'plot' };
    assert.deepEqual(keys(shownDetails(plot, ['bedrooms', 'property_type'], undefined, fmt)), ['property_type']);
    assert.equal(listingDetails(plot, fmt).find((d) => d.key === 'bedrooms').value, null);
  });

  test('typed values replace the listing ones; blank falls back; the listing is untouched', () => {
    const before = JSON.stringify(flat);
    const own = { bedrooms: ' 3 BHK + study ', facing: '   ', age: 'x'.repeat(200) };
    const shown = Object.fromEntries(shownDetails(flat, undefined, own, fmt).map((d) => [d.key, d]));
    assert.equal(shown.bedrooms.value, '3 BHK + study');
    assert.equal(shown.bedrooms.listing, '3 BHK');
    assert.ok(shown.bedrooms.edited);
    assert.equal(shown.facing.value, 'East');
    assert.ok(!shown.facing.edited);
    assert.equal(shown.age.value.length, DETAIL_LENGTH);
    assert.equal(JSON.stringify(flat), before);
  });

  test('a detail the listing lacks shows once a value is typed', () => {
    const plot = { entity_type: 'property', property_type: 'plot' };
    assert.deepEqual(keys(pickedDetails(plot, ['facing'], {}, fmt)), ['facing']);
    assert.deepEqual(shownDetails(plot, ['facing'], {}, fmt), []);
    assert.equal(shownDetails(plot, ['facing'], { facing: 'North' }, fmt)[0].value, 'North');
  });
});
