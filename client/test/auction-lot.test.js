// The timeline and the figures on a bank auction property's website.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { stepsOf, valuationInsight } from '../src/auction-site/lot.js';

const DAY = 86400000;
const now = Date.parse('2026-12-07T10:00:00Z');
const iso = (days) => new Date(now + days * DAY).toISOString();

describe('the timeline', () => {
  test('lists only the dates the listing gives, in the order they happen', () => {
    const steps = stepsOf({ startAt: iso(10), noticeDate: iso(-8), emdDeadline: iso(8) }, now);
    assert.deepEqual(steps.map((s) => s.key), ['notice', 'emd', 'start']);
    assert.deepEqual(stepsOf({}, now), []);
  });

  test('marks what has passed as done, the first thing ahead as next, and the rest as later', () => {
    const steps = stepsOf({ noticeDate: iso(-8), inspectionStart: iso(-3), inspectionEnd: iso(2), emdDeadline: iso(8), startAt: iso(10) }, now);
    assert.deepEqual(steps.map((s) => s.state), ['done', 'now', 'next', 'next']);
    assert.equal(steps[1].key, 'inspection');
  });

  test('a day is not over until it has ended', () => {
    const steps = stepsOf({ emdDeadline: '2026-12-07T00:00:00.000Z', startAt: iso(5) }, now);
    assert.equal(steps[0].state, 'now', 'the deadline day is still today');
  });

  test('once everything has passed, every step is done', () => {
    const steps = stepsOf({ noticeDate: iso(-20), startAt: iso(-5), endAt: iso(-1) }, now);
    assert.ok(steps.every((s) => s.state === 'done'));
  });
});

describe('the money figures', () => {
  test('takes the EMD share from the listing, or works it out', () => {
    assert.equal(valuationInsight({ reservePrice: 5000000, emdAmount: 500000, emdPercentage: 10 }).emdPercent, 10);
    assert.equal(valuationInsight({ reservePrice: 5000000, emdAmount: 500000 }).emdPercent, 10);
    assert.equal(valuationInsight({ reservePrice: 3000000, emdAmount: 100000 }).emdPercent, 3.3);
    assert.equal(valuationInsight({}).emdPercent, null);
  });

  test('says how far the reserve is below the valuation, only when it is', () => {
    assert.equal(valuationInsight({ reservePrice: 7500000, propertyValuation: 10000000 }).belowValuation, 25);
    assert.equal(valuationInsight({ reservePrice: 10000000, propertyValuation: 10000000 }).belowValuation, null);
    assert.equal(valuationInsight({ reservePrice: 12000000, propertyValuation: 10000000 }).belowValuation, null);
    assert.equal(valuationInsight({ reservePrice: 7500000 }).belowValuation, null, 'no valuation, no claim');
  });
});
