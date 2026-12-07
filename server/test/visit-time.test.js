// Site visits are bookable from 9 AM to 6 PM India time, and not in the past.
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { timesFor, timeProblem, slotOf } = require('../src/services/visitTime');

// 10:07 India time on 7 Dec 2026 is 04:37 UTC
const at = (hhmmIst) => new Date(`2026-12-07T${hhmmIst}:00+05:30`);

describe('visit times', () => {
  test('a later day offers 9:00 to 18:00 every half hour', () => {
    const t = timesFor('2026-12-08', at('10:07'));
    assert.equal(t[0], '09:00');
    assert.equal(t.at(-1), '18:00');
    assert.equal(t.length, 19);
  });

  test('today starts at the current time, rounded up to the quarter hour', () => {
    const t = timesFor('2026-12-07', at('10:07'));
    assert.equal(t[0], '10:15');
    assert.equal(t[1], '10:45');
    assert.equal(timesFor('2026-12-07', at('07:00'))[0], '09:00', 'before opening, it opens at 9');
  });

  test('nothing is left once the day is over, or for a past day', () => {
    assert.deepEqual(timesFor('2026-12-07', at('18:10')), []);
    assert.deepEqual(timesFor('2026-12-06', at('10:00')), []);
  });

  test('refuses times outside 9 AM to 6 PM and times that have passed', () => {
    assert.match(timeProblem('2026-12-08', '08:30', at('10:00')), /9 AM and 6 PM/);
    assert.match(timeProblem('2026-12-08', '18:30', at('10:00')), /9 AM and 6 PM/);
    assert.match(timeProblem('2026-12-07', '09:30', at('10:00')), /passed/);
    assert.equal(timeProblem('2026-12-07', '10:30', at('10:00')), null);
    assert.equal(timeProblem('2026-12-08', '18:00', at('10:00')), null);
    assert.ok(timeProblem('2026-12-08', 'soon', at('10:00')));
  });

  test('the old morning / afternoon / evening slot follows the time', () => {
    assert.deepEqual(['09:00', '11:30', '12:00', '15:30', '16:00', '18:00'].map(slotOf),
      ['morning', 'morning', 'afternoon', 'afternoon', 'evening', 'evening']);
  });
});
