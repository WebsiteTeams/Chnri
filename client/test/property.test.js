// The property form, the listing search and the compare list.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { blankForm, fromProperty, toPayload, stepErrors, firstProblem, groupsFor, listingStrength } from '../src/utils/propertyForm.js';
import { withParams, toggleValue, clearFilters, activeChips, removeChip, apiParams } from '../src/utils/listingQuery.js';
import { toggleCompare, readCompare, clearCompare, COMPARE_LIMIT } from '../src/utils/compare.js';

const filled = () => {
  const f = blankForm();
  Object.assign(f, { title: 'A lovely flat in Adyar', locality: 'Adyar', price: '5000000', built_up_area: '1200' });
  f.owner_info.declared = true;
  return f;
};

describe('property form', () => {
  test('only the details that fit the kind of listing are sent', () => {
    assert.deepEqual(groupsFor('plot', 'sale'), ['location', 'specs', 'pricing', 'land']);
    assert.ok(groupsFor('apartment', 'pg').includes('pg'));
    const f = filled();
    f.property_type = 'plot';
    Object.assign(f, { bhk: '3' });
    f.residential.lift = true;
    f.land.corner_plot = true;
    const body = toPayload(f, { submissionKey: 'abc12345' });
    assert.equal(body.bhk, undefined);
    assert.equal(body.residential, undefined);
    assert.deepEqual(body.land, { corner_plot: true });
    assert.equal(body.submission_key, 'abc12345');
    assert.equal(body.description, undefined);
    assert.equal(body.pricing, undefined);
  });

  test('an edit sends emptied fields so they are cleared, but never blanks a required one', () => {
    const f = filled();
    f.title = '';
    const body = toPayload(f, { editing: true });
    assert.equal(body.description, '');
    assert.equal(body.location.door_number, '');
    assert.equal('title' in body, false);
    assert.equal('availability' in body, false);
    assert.equal('submission_key' in body, false);
  });

  test('a saved listing round-trips, keeping the chosen cover and photo details', () => {
    const form = fromProperty({
      title: 'Saved listing title', price: 100, locality: 'A', city: 'Chennai', property_type: 'apartment', purpose: 'sale',
      images: [{ url: 'a', caption: 'one' }, { url: 'b', category: 'interior' }], cover_image: 'b',
      location: { door_number: '7' }, owner_info: { address: 'Home' }, pricing: { owner_min_price: 90 }, availability_date: '2027-01-02T00:00:00Z',
    });
    const body = toPayload(form, { editing: true });
    assert.equal(body.cover_image, 'b');
    assert.deepEqual(body.images.map((i) => [i.url, i.category, i.caption]), [['a', 'gallery', 'one'], ['b', 'interior', '']]);
    assert.equal(body.location.door_number, '7');
    assert.equal(body.owner_info.address, 'Home');
    assert.equal(body.pricing.owner_min_price, 90);
    assert.equal(body.availability_date, '2027-01-02');
  });

  test('validation names the first step that needs attention', () => {
    assert.equal(firstProblem(filled()), null);
    const f = filled();
    f.built_up_area = '';
    assert.equal(firstProblem(f).step, 1);
    f.specs.plot_area = '900';
    f.latitude = '13';
    assert.ok(stepErrors(f, 2).latitude);
    f.latitude = '';
    f.owner_info.declared = false;
    assert.equal(firstProblem(f).step, 6);
    assert.equal(firstProblem(f, { needsDeclaration: false }), null);
  });
});

describe('listing search', () => {
  const p = new URLSearchParams('purpose=rent&type=villa,plot&bhk=2&page=3&sort=newest&view=list');

  test('changing a filter returns to page one; paging and view keep it', () => {
    assert.equal(withParams(p, { city: 'Chennai' }).get('page'), null);
    assert.equal(withParams(p, { page: 2 }).get('page'), '2');
    assert.equal(withParams(p, { view: 'grid' }).get('page'), '3');
    assert.equal(withParams(p, { bhk: '' }).has('bhk'), false);
    assert.equal(toggleValue(p, 'type', 'villa').get('type'), 'plot');
    assert.equal(toggleValue(p, 'type', 'shop').get('type'), 'villa,plot,shop');
  });

  test('each active value has its own chip, and clearing keeps purpose, sort and view', () => {
    const chips = activeChips(p, { types: { villa: 'Villa', plot: 'Plot' } });
    assert.deepEqual(chips.map((c) => c.label), ['Villa', 'Plot', '2 BHK']);
    assert.equal(removeChip(p, chips[0]).get('type'), 'plot');
    assert.equal(clearFilters(p).toString(), 'purpose=rent&sort=newest&view=list');
    assert.equal(apiParams(p).view, undefined);
    assert.equal(apiParams(p).limit, 12);
  });
});

describe('compare list', () => {
  beforeEach(() => {
    const data = new Map();
    globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
    clearCompare();
  });

  test('toggles, stops at the limit and survives bad stored data', () => {
    for (let i = 0; i < COMPARE_LIMIT; i += 1) assert.equal(toggleCompare({ id: `p${i}` }).full, false);
    assert.equal(toggleCompare({ id: 'extra' }).full, true);
    toggleCompare({ id: 'p0' });
    assert.equal(readCompare().length, COMPARE_LIMIT - 1);
    localStorage.setItem('rni_compare', '{not json');
    assert.deepEqual(readCompare(), []);
  });
});

describe('listing completeness', () => {
  test('starts low, rises as details are filled and points at the step to fix', () => {
    const form = blankForm();
    const start = listingStrength(form);
    assert.equal(start.percent, 0);
    assert.ok(start.todo.some((t) => t.step === 3 && t.label === 'Set the price'));
    const better = listingStrength({ ...form, title: 'A bright flat in Adyar', price: '5000000', locality: 'Adyar' });
    assert.ok(better.percent > start.percent && better.percent < 100);
    assert.ok(!better.todo.some((t) => t.label === 'Set the price'));
  });
  test('asks nothing that does not apply', () => {
    const labels = listingStrength(blankForm({ property_type: 'plot', purpose: 'rent' })).todo.map((t) => t.label);
    assert.ok(!labels.includes('Add bedrooms or furnishing'));
    assert.ok(!labels.includes('Attach the ownership documents'));
  });
});
