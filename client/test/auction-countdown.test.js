// The "Auction starts in" clock on a bank auction property's website.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { partsOf, wordsOf, stateOf } from '../src/auction-site/countdown.js';

const DAY = 86400000; const HOUR = 3600000; const MIN = 60000;
const now = Date.parse('2026-12-07T10:00:00Z');
const at = (ms) => new Date(now + ms).toISOString();

describe('countdown parts', () => {
  test('splits a time into days, hours, minutes and seconds', () => {
    assert.deepEqual(partsOf(3 * DAY + 4 * HOUR + 12 * MIN + 5000), { days: 3, hours: 4, minutes: 12, seconds: 5, total: 3 * DAY + 4 * HOUR + 12 * MIN + 5000 });
  });
  test('never goes below zero', () => {
    assert.deepEqual(partsOf(-5000), { days: 0, hours: 0, minutes: 0, seconds: 0, total: 0 });
  });
  test('drops the odd milliseconds', () => {
    assert.equal(partsOf(61999).seconds, 1);
  });
});

describe('countdown in words', () => {
  test('says it in words without seconds', () => {
    assert.equal(wordsOf(3 * DAY + 4 * HOUR + 12 * MIN), '3 days and 4 hours');
    assert.equal(wordsOf(95 * MIN), '1 hour and 35 minutes');
    assert.equal(wordsOf(DAY), '1 day');
    assert.equal(wordsOf(30000), 'less than a minute');
  });
});

describe('what the clock shows', () => {
  test('an upcoming auction counts down to its start', () => {
    const s = stateOf({ auctionStatus: 'UPCOMING', startAt: at(2 * HOUR) }, now);
    assert.equal(s.kind, 'starts'); assert.equal(s.label, 'Auction starts in'); assert.equal(s.ms, 2 * HOUR);
  });
  test('an upcoming auction with no start says the date is to be announced', () => {
    assert.equal(stateOf({ auctionStatus: 'UPCOMING' }, now).kind, 'tba');
  });
  test('the start has passed but the server has not caught up yet', () => {
    assert.equal(stateOf({ auctionStatus: 'UPCOMING', startAt: at(-5000) }, now).kind, 'starting');
  });
  test('a live auction counts down to its end, or is simply live when no end is stated', () => {
    const live = stateOf({ auctionStatus: 'LIVE', startAt: at(-DAY), endAt: at(3 * HOUR) }, now);
    assert.equal(live.kind, 'ends'); assert.equal(live.ms, 3 * HOUR);
    assert.equal(stateOf({ auctionStatus: 'LIVE', startAt: at(-HOUR) }, now).kind, 'live');
  });
  test('finished, expired and cancelled auctions show no count', () => {
    for (const [status, kind] of [['COMPLETED', 'over'], ['EXPIRED', 'over'], ['CANCELLED', 'cancelled']]) {
      const s = stateOf({ auctionStatus: status, startAt: at(HOUR) }, now);
      assert.equal(s.kind, kind); assert.equal(s.ms, undefined);
    }
  });
  test('an administrator\'s cancellation wins over the dates', () => {
    assert.equal(stateOf({ auctionStatus: 'CANCELLED', startAt: at(5 * DAY) }, now).kind, 'cancelled');
  });
});
