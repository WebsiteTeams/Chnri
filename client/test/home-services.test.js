import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  statusLabel, paymentLabel, nextActions, needsReason, priceLabel, qtyRange, clampQty, lineTotal, fromLabel, upcomingDates, clock, slotLabel,
  dayLabel, hoursSummary, addressErrors, coversAddress, cartCount, hoursForEditor, hoursToApi,
} from '../src/utils/homeServices.js';

describe('statuses and actions', () => {
  test('every status has a readable label; unknown ones do not crash', () => {
    assert.equal(statusLabel('pending')[0], 'Awaiting provider');
    assert.equal(statusLabel('in_progress')[0], 'In progress');
    assert.equal(statusLabel('weird')[0], 'weird');
    assert.equal(statusLabel(undefined)[0], 'Unknown');
    assert.equal(paymentLabel('partially_refunded'), 'Partly refunded');
    assert.equal(paymentLabel(undefined), 'Unpaid');
  });

  test('the buttons offered follow the status machine', () => {
    assert.deepEqual(nextActions('pending', 'provider'), ['accept', 'reject']);
    assert.deepEqual(nextActions('accepted', 'provider'), ['assign', 'cancel']);
    assert.deepEqual(nextActions('assigned', 'provider'), ['start', 'cancel']);
    assert.deepEqual(nextActions('in_progress', 'provider'), ['complete']);
    assert.deepEqual(nextActions('completed', 'provider'), []);
    assert.deepEqual(nextActions('pending', 'customer'), ['cancel']);
    assert.deepEqual(nextActions('in_progress', 'customer'), [], 'a customer cannot stop a started job');
    assert.deepEqual(nextActions('rejected', 'customer'), []);
    assert.ok(needsReason('reject') && needsReason('cancel') && !needsReason('accept'));
  });
});

describe('prices and quantities', () => {
  const hourly = { model: 'hourly', amount: 300, min_qty: 1, max_qty: 8 };
  const unit = { model: 'per_unit', amount: 80, unit_label: 'sq ft', min_qty: 100, max_qty: 2000 };
  const fixed = { model: 'fixed', amount: 499 };

  test('price labels', () => {
    assert.equal(priceLabel(fixed), '₹499');
    assert.equal(priceLabel(hourly), '₹300 per hour');
    assert.equal(priceLabel(unit), '₹80 per sq ft');
    assert.equal(priceLabel({ model: 'per_unit', amount: 5 }), '₹5 per unit');
    assert.equal(priceLabel(null), '');
    assert.equal(priceLabel({ model: 'fixed', amount: 12500 }), '₹12,500');
    assert.equal(fromLabel(299), 'From ₹299');
    assert.equal(fromLabel(null), 'Price on request');
  });

  test('a quantity is kept inside what the service allows', () => {
    assert.deepEqual(qtyRange(fixed), { min: 1, max: 1, fixed: true });
    assert.deepEqual(qtyRange(unit), { min: 100, max: 2000, fixed: false });
    assert.equal(clampQty(hourly, 0), 1);
    assert.equal(clampQty(hourly, 50), 8);
    assert.equal(clampQty(hourly, '3'), 3);
    assert.equal(clampQty(hourly, 'abc'), 1);
    assert.equal(clampQty(fixed, 9), 1);
    assert.equal(clampQty(unit, 99), 100);
  });

  test('a line total is price times a valid quantity, to the paisa', () => {
    assert.equal(lineTotal(hourly, 3), 900);
    assert.equal(lineTotal(fixed, 5), 499);
    assert.equal(lineTotal({ model: 'per_unit', amount: 0.1, min_qty: 1, max_qty: 100 }, 3), 0.3);
    assert.equal(lineTotal(null, 2), 0);
  });
});

describe('dates and times', () => {
  test('the next days, starting today, in order', () => {
    const d = upcomingDates(3, new Date(2026, 11, 30));
    assert.deepEqual(d.map((x) => x.value), ['2026-12-30', '2026-12-31', '2027-01-01']);
    assert.equal(d[2].date, 1);
    assert.equal(d[2].month, 'Jan');
    assert.equal(upcomingDates(14).length, 14);
  });

  test('clock times read in 12 hour form', () => {
    assert.equal(clock('00:00'), '12:00 AM');
    assert.equal(clock('09:30'), '9:30 AM');
    assert.equal(clock('12:00'), '12:00 PM');
    assert.equal(clock('14:30'), '2:30 PM');
    assert.equal(clock('bad'), '');
    assert.equal(slotLabel({ start: '10:00', end: '12:00' }), '10:00 AM – 12:00 PM');
    assert.equal(slotLabel({ slot_start: '14:00', slot_end: '16:00' }), '2:00 PM – 4:00 PM');
    assert.equal(slotLabel(null), '');
  });

  test('a plain date is shown without timezone drift', () => {
    assert.match(dayLabel('2026-12-25'), /25 Dec,? 2026/);
    assert.equal(dayLabel('nope'), '');
  });

  test('working hours collapse into ranges', () => {
    const wk = [0, 1, 2, 3, 4, 5, 6].map((day) => (day === 0 ? { day, closed: true } : day === 6 ? { day, open: '10:00', close: '14:00' } : { day, open: '09:00', close: '18:00' }));
    assert.equal(hoursSummary(wk), 'Mon–Fri 9:00 AM – 6:00 PM, Sat 10:00 AM – 2:00 PM');
    assert.equal(hoursSummary([]), 'Not set');
    assert.equal(hoursSummary([{ day: 1, open: '09:00', close: '17:00' }]), 'Mon 9:00 AM – 5:00 PM');
  });

  test('the working hours editor always has seven rows, Monday first, and round-trips', () => {
    const rows = hoursForEditor([{ day: 1, closed: false, open: '08:00', close: '20:00' }]);
    assert.equal(rows.length, 7);
    assert.deepEqual(rows.map((r) => r.day), [1, 2, 3, 4, 5, 6, 0]);
    assert.equal(rows[0].open, '08:00');
    assert.equal(rows[6].closed, true, 'Sunday defaults to closed');
    const api = hoursToApi(rows);
    assert.deepEqual(api[6], { day: 0, closed: true });
    assert.deepEqual(api[0], { day: 1, closed: false, open: '08:00', close: '20:00' });
  });
});

describe('address and coverage', () => {
  const good = { name: 'Asha', phone: '9876501234', line1: '12 Lake View Road', city: 'Chennai', pincode: '600020' };
  test('a good address has no errors, a bad one names each field', () => {
    assert.deepEqual(addressErrors(good), {});
    const e = addressErrors({ name: 'A', phone: '123', line1: 'x', city: '', pincode: '60' });
    assert.deepEqual(Object.keys(e).sort(), ['city', 'line1', 'name', 'phone', 'pincode']);
    assert.deepEqual(Object.keys(addressErrors({})).length, 5);
  });

  test('coverage: the city must match, pincodes narrow it only when listed', () => {
    const areas = [{ city: 'Chennai', pincodes: ['600020'] }, { city: 'Madurai', pincodes: [] }];
    assert.equal(coversAddress(areas, { city: 'chennai ', pincode: '600020' }), true);
    assert.equal(coversAddress(areas, { city: 'Chennai', pincode: '600001' }), false);
    assert.equal(coversAddress(areas, { city: 'Madurai', pincode: '625001' }), true);
    assert.equal(coversAddress(areas, { city: 'Salem', pincode: '636001' }), false);
    assert.equal(coversAddress([], { city: 'Chennai', pincode: '600020' }), false);
  });

  test('the cart badge counts only bookable lines', () => {
    assert.equal(cartCount(null), 0);
    assert.equal(cartCount({ items: [{ qty: 2 }, { qty: 1 }, { unavailable: true }] }), 3);
  });
});
