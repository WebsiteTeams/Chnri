// Rental management: the client-side rules the screens share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_FILTER, bedChoices, filterBoard, occupancy, toNumber } from '../src/utils/rental.js';

const floors = [
  { id: 'f0', rooms: [] },
  { id: 'f1', rooms: [
    { number: '101', sharing: 'double', ac: true, beds: [{ status: 'available' }, { status: 'blocked' }] },
    { number: '102', sharing: 'single', ac: false, beds: [{ status: 'occupied' }] },
  ] },
];

test('an empty floor stays visible until a filter is used', () => {
  assert.equal(filterBoard(floors, NO_FILTER).length, 2);
  assert.deepEqual(filterBoard(floors, { ...NO_FILTER, status: 'occupied' }).map((f) => f.rooms.map((r) => r.number)), [['102']]);
  assert.deepEqual(filterBoard(floors, { ...NO_FILTER, ac: 'true', sharing: 'double', q: '10' })[0].rooms.map((r) => r.number), ['101']);
  assert.deepEqual(filterBoard(floors, { ...NO_FILTER, q: '999' }), []);
});

test('only the allowed manual bed statuses are offered', () => {
  assert.deepEqual(bedChoices({ status: 'available' }, ['bed.status']), ['available', 'blocked', 'maintenance']);
  assert.deepEqual(bedChoices({ status: 'available' }, ['bed.maintenance']), ['available', 'maintenance']);
  assert.deepEqual(bedChoices({ status: 'blocked' }, ['bed.maintenance']), []);
  assert.deepEqual(bedChoices({ status: 'occupied' }, ['bed.status']), []);
  assert.deepEqual(bedChoices({ status: 'available' }, []), []);
});

test('occupancy is unknown without beds, and an empty field clears a number', () => {
  assert.equal(occupancy({ beds: 0, occupied: 0 }), null);
  assert.equal(occupancy({ beds: 8, occupied: 2 }), 25);
  assert.equal(toNumber(''), null);
  assert.equal(toNumber('0'), 0);
});
