// Enquiries and stays: the client-side rules the screens share.
import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaDays, fromLocalInput, localInput, manualStages, todayText, whatsappLink } from '../src/utils/rentalCrm.js';

test('booked cannot be chosen by hand', () => {
  assert.ok(!manualStages.some(([k]) => k === 'booked'));
  assert.ok(manualStages.some(([k]) => k === 'lost'));
});

test('WhatsApp links assume India only for ten digit numbers', () => {
  assert.equal(whatsappLink('098400 12345'), 'https://wa.me/919840012345');
  assert.equal(whatsappLink('+971 50 123 4567'), 'https://wa.me/971501234567');
  assert.equal(whatsappLink('12'), null);
});

test('today follows India, and date inputs round-trip', () => {
  assert.equal(todayText(Date.parse('2026-12-05T20:00:00Z')), '2026-12-06');
  const iso = '2026-12-07T04:30:00.000Z';
  assert.equal(fromLocalInput(localInput(iso)), iso);
});

test('the agenda puts earlier days under Overdue and sorts by time', () => {
  const now = new Date('2026-12-10T06:00:00Z');
  const days = agendaDays(
    [{ id: '1', name: 'Old', follow_up_at: '2026-12-07T06:00:00Z' }, { id: '2', name: 'Later', follow_up_at: '2026-12-12T06:00:00Z' }],
    [{ id: '3', lead_name: 'Now', lead_id: '9', scheduled_at: '2026-12-10T07:00:00Z' }], now,
  );
  assert.deepEqual(days.map((d) => [d.title, d.items[0].name]).slice(0, 2), [['Overdue', 'Old'], ['Today', 'Now']]);
  assert.equal(days.length, 3);
});
