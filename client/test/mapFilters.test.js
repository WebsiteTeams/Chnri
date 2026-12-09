import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { matchesFilters, totalPrice, areaSqft, matchingIds, filterOptions, activeFilterCount, rectPolygon, circlePolygon, EMPTY_FILTERS } from '../src/plotmap/utils/mapFilters.js';
import { shapeProblems, polygonArea } from '../src/plotmap/utils/mapChecks.js';

const plot = (id, o = {}) => ({ _id: id, propertyNumber: id, type: 'PLOT', area: 1200, areaUnit: 'sq.ft', price: 3000, priceType: 'PER_SQFT', facing: 'East', status: 'AVAILABLE', ...o });

describe('price and area', () => {
  test('rate times area gives a total; TOTAL is kept; missing data gives null', () => {
    assert.equal(totalPrice(plot('a')), 3_600_000);
    assert.equal(totalPrice(plot('a', { priceType: 'TOTAL', price: 5_000_000 })), 5_000_000);
    assert.equal(totalPrice(plot('a', { priceType: 'ON_REQUEST' })), null);
    assert.equal(totalPrice(plot('a', { price: null })), null);
    assert.equal(totalPrice(plot('a', { area: null })), null);
  });
  test('areas in other units are compared in sq.ft', () => {
    assert.equal(Math.round(areaSqft(plot('a', { area: 2, areaUnit: 'cent' }))), 871);
  });
});

describe('matchesFilters', () => {
  test('no filter matches everything', () => assert.ok(matchesFilters(plot('a'), EMPTY_FILTERS)));
  test('price range, area range, facing, number, type', () => {
    const u = plot('P-12', { bhk: null });
    assert.ok(matchesFilters(u, { priceMin: '3000000', priceMax: '4000000' }));
    assert.ok(!matchesFilters(u, { priceMax: '3000000' }));
    assert.ok(!matchesFilters(u, { areaMin: '1500' }));
    assert.ok(matchesFilters(u, { areaMin: '1000', areaMax: '1200' }));
    assert.ok(matchesFilters(u, { facing: 'east' }));
    assert.ok(!matchesFilters(u, { facing: 'West' }));
    assert.ok(matchesFilters(u, { number: 'p-1' }));
    assert.ok(!matchesFilters(u, { number: '99' }));
    assert.ok(matchesFilters(u, { type: 'Plot' }));
    assert.ok(!matchesFilters(u, { type: '2 BHK' }));
  });
  test('a unit without a price never matches a price filter', () => {
    assert.ok(!matchesFilters(plot('a', { price: null }), { priceMin: '1' }));
    assert.ok(matchesFilters(plot('a', { price: null }), { facing: 'East' }));
  });
  test('matchingIds, options and the active count', () => {
    const units = [plot('a'), plot('b', { facing: 'West' }), plot('c', { bhk: '3 BHK', type: 'FLAT' })];
    assert.deepEqual([...matchingIds(units, { facing: 'West' })], ['b']);
    assert.deepEqual(filterOptions(units).facings, ['East', 'West']);
    assert.deepEqual(filterOptions(units).kinds, ['3 BHK', 'Plot']);
    assert.equal(activeFilterCount({ facing: 'East', priceMin: '5' }), 2);
    assert.equal(activeFilterCount(), 0);
  });
});

describe('rectangle and circle shapes', () => {
  test('rectangle is ordered, clamped and needs a real size', () => {
    const r = rectPolygon({ x: 0.5, y: 0.6 }, { x: 0.2, y: 0.3 });
    assert.deepEqual(r[0], { x: 0.2, y: 0.3 });
    assert.deepEqual(r[2], { x: 0.5, y: 0.6 });
    assert.equal(rectPolygon({ x: 0.5, y: 0.5 }, { x: 0.5001, y: 0.9 }), null);
    assert.ok(rectPolygon({ x: -1, y: -1 }, { x: 2, y: 2 }).every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));
  });
  test('circle is a valid, simple polygon of about pi r squared', () => {
    const c = circlePolygon({ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, 1);
    assert.equal(c.length, 32);
    assert.ok(Math.abs(polygonArea(c) - Math.PI * 0.01) < 0.001);
    assert.deepEqual(shapeProblems([{ _id: 'c', polygon: c }]).crossed, []);
    assert.equal(circlePolygon({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }), null);
  });
  test('a wide image keeps the circle round', () => {
    const c = circlePolygon({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.6 }, 2);
    const xs = c.map((p) => p.x);
    assert.ok(Math.abs((Math.max(...xs) - Math.min(...xs)) * 2 - (Math.max(...c.map((p) => p.y)) - Math.min(...c.map((p) => p.y)))) < 0.01);
  });
});

import { brochureFiles } from '../src/microsite/property/media.js';

describe('brochure downloads', () => {
  const plan = 'https://x.test/plan.png';
  test('own files come first, then the floor plan unless switched off or already listed', () => {
    const data = { files: [{ label: 'Brochure', url: 'https://x.test/b.pdf', kind: 'brochure' }] };
    assert.deepEqual(brochureFiles({ floor_plan_url: plan }, data).map((f) => f.label), ['Brochure', 'Floor plan']);
    assert.equal(brochureFiles({ floor_plan_url: plan }, { ...data, includeFloorPlan: false }).length, 1);
    assert.equal(brochureFiles({ floor_plan_url: plan }, { files: [{ label: 'Plan', url: plan }] }).length, 1);
  });
  test('only web addresses are offered; blank names and odd kinds are cleaned; nothing means nothing', () => {
    const out = brochureFiles({}, { files: [{ label: '', url: ' https://x.test/a.pdf ', kind: 'zzz' }, { label: 'Bad', url: 'javascript:alert(1)' }, { label: 'Rel', url: '/a.pdf' }, null] });
    assert.deepEqual(out, [{ label: 'Download', url: 'https://x.test/a.pdf', kind: 'other' }]);
    assert.deepEqual(brochureFiles({}, {}), []);
    assert.deepEqual(brochureFiles(undefined, undefined), []);
  });
  test('at most eight files', () => {
    const files = Array.from({ length: 12 }, (_, i) => ({ label: `F${i}`, url: `https://x.test/${i}.pdf` }));
    assert.equal(brochureFiles({}, { files }).length, 8);
  });
});
