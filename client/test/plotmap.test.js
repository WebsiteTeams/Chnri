// The mapping screens' own rules: shape warnings, the publish review, progress,
// the unit list and recovery of unsaved shapes.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  polygonArea, selfIntersects, shapesOverlap, shapeProblems, missingDetails, publishChecks, mappingStatus,
  progressSteps, filterUnits, packRecovery, readRecovery,
} from '../src/plotmap/utils/mapChecks.js';

const box = (x, y, w = 0.2, h = 0.2) => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const unit = (id, extra = {}) => ({ _id: id, propertyNumber: id, status: 'AVAILABLE', polygon: box(0.1, 0.1), area: 100, price: 5, facing: 'East', ...extra });
const land = { type: 'LAND', layoutImage: { url: 'x' }, publishStatus: 'DRAFT', publishBlocked: null };

describe('shape warnings', () => {
  test('neighbours that share a boundary or a corner do not overlap', () => {
    assert.equal(shapesOverlap(box(0.1, 0.1), box(0.3, 0.1)), false);
    assert.equal(shapesOverlap(box(0.1, 0.1), box(0.3, 0.3)), false);
    assert.equal(shapesOverlap(box(0.1, 0.1), box(0.3, 0.15, 0.2, 0.1)), false);
  });
  test('crossing, contained and duplicated shapes do', () => {
    assert.equal(shapesOverlap(box(0.1, 0.1), box(0.2, 0.2)), true);
    assert.equal(shapesOverlap(box(0.1, 0.1, 0.5, 0.5), box(0.2, 0.2, 0.1, 0.1)), true);
    assert.equal(shapesOverlap(box(0.1, 0.1), box(0.1, 0.1)), true);
    assert.equal(shapesOverlap(box(0.1, 0.1), box(0.2, 0.1)), true, 'half over its neighbour');
  });
  test('a bow-tie crosses itself; area is a share of the image', () => {
    assert.equal(selfIntersects(box(0.1, 0.1)), false);
    assert.equal(selfIntersects([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 }]), true);
    assert.ok(Math.abs(polygonArea(box(0, 0, 0.5, 0.5)) - 0.25) < 1e-9);
  });
  test('shapes on different floors may sit on the same spot', () => {
    assert.equal(shapeProblems([unit('a', { floorId: 'f1' }), unit('b', { floorId: 'f2' })]).overlaps.length, 0);
    assert.equal(shapeProblems([unit('a', { floorId: 'f1' }), unit('b', { floorId: 'f1' })]).overlaps.length, 1);
    assert.deepEqual(shapeProblems([unit('s', { polygon: box(0, 0, 0.001, 0.001) })]).tiny, ['s']);
  });
});

describe('publish review', () => {
  test('approval, image and floors block; thin details only warn', () => {
    const blocked = publishChecks({ project: { ...land, publishBlocked: 'wait' }, units: [unit('1')] });
    assert.equal(blocked.eligible, false);
    assert.equal(publishChecks({ project: { ...land, layoutImage: null } }).eligible, false);
    assert.equal(publishChecks({ project: { ...land, type: 'APARTMENT' }, floors: [] }).eligible, false);
    const thin = publishChecks({ project: land, units: [unit('1', { price: null })], unsavedShapes: 2 });
    assert.equal(thin.eligible, true);
    assert.deepEqual(thin.warnings.map((w) => w.key), ['details', 'unsaved-shapes']);
  });
  test('price on request is not a missing price; flats also want a BHK', () => {
    assert.deepEqual(missingDetails(unit('1', { price: null, priceType: 'ON_REQUEST' }), false), []);
    assert.deepEqual(missingDetails(unit('1', { price: 0 }), false), []);
    assert.deepEqual(missingDetails(unit('1'), true), ['BHK']);
  });
  test('status and progress follow the map', () => {
    assert.equal(mappingStatus({ ...land, layoutImage: null }, 0), 'Not started');
    assert.equal(mappingStatus(land, 0), 'Ready to draw');
    assert.equal(mappingStatus({ ...land, publishStatus: 'PUBLISHED', hasUnpublishedChanges: true }, 3), 'Published, changes pending');
    const p = progressSteps({ project: land, units: [unit('1')] });
    assert.equal(p.next.key, 'publish');
    assert.equal(p.percent, 75);
    assert.equal(progressSteps({ project: { ...land, type: 'APARTMENT' } }).next.key, 'floors');
  });
});

describe('unit list', () => {
  const units = [unit('10', { status: 'SOLD', floorId: 'a' }), unit('2', { floorId: 'a', name: 'Corner' }), unit('1', { floorId: 'b' })];
  test('numbers sort as numbers; filters combine', () => {
    assert.deepEqual(filterUnits(units).map((u) => u._id), ['1', '2', '10']);
    assert.deepEqual(filterUnits(units, { sort: 'number-desc' }).map((u) => u._id), ['10', '2', '1']);
    assert.deepEqual(filterUnits(units, { floorId: 'a', status: 'AVAILABLE' }).map((u) => u._id), ['2']);
    assert.deepEqual(filterUnits(units, { search: 'corner' }).map((u) => u._id), ['2']);
  });
});

describe('recovery of unsaved shapes', () => {
  const server = [unit('a'), unit('b', { polygon: box(0.5, 0.5) })];
  const editing = {
    items: [{ ...server[0], polygon: box(0.15, 0.1) }, server[1], { _id: 'new-1', isNew: true, polygon: box(0.7, 0.7) }],
    saved: { a: server[0].polygon, b: server[1].polygon },
    dirtyIds: ['a'],
    newItemIds: ['new-1'],
  };
  test('moved and new shapes come back after a reload', () => {
    const stored = JSON.parse(JSON.stringify(packRecovery(editing, 5)));
    const back = readRecovery(stored, server);
    assert.deepEqual(back.moved.map((m) => m.id), ['a']);
    assert.deepEqual(back.added.map((i) => i._id), ['new-1']);
  });
  test('a shape changed or deleted on the server since is left alone', () => {
    const stored = packRecovery({ ...editing, newItemIds: [] });
    assert.equal(readRecovery(stored, [unit('a', { polygon: box(0.3, 0.3) })]), null);
    assert.equal(readRecovery(stored, []), null);
  });
  test('nothing is kept when nothing is unsaved, and junk is ignored', () => {
    assert.equal(packRecovery({ ...editing, dirtyIds: [], newItemIds: [] }), null);
    assert.equal(readRecovery(null, server), null);
    assert.equal(readRecovery({ moved: 'x', added: [{ isNew: true, _id: 'new-2', polygon: [1] }] }, server), null);
  });
});
