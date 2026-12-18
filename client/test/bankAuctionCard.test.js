import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeLeftLabel } from '../src/utils/bankAuction.js';

test('the card says how close the auction is', () => {
  const now = new Date(2026, 11, 18, 22, 0).getTime();
  const at = (day) => new Date(2026, 11, day, 11, 0).toISOString();
  assert.equal(timeLeftLabel(at(18), 'UPCOMING', now), 'Auction today');
  assert.equal(timeLeftLabel(at(19), 'UPCOMING', now), 'Auction tomorrow');
  assert.equal(timeLeftLabel(at(30), 'UPCOMING', now), 'In 12 days');
  assert.equal(timeLeftLabel(at(10), 'UPCOMING', now), '');
  assert.equal(timeLeftLabel(at(19), 'LIVE', now), 'Bidding open');
  assert.equal(timeLeftLabel(at(19), 'CANCELLED', now), '');
});
