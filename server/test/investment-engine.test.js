// The return calculation engine: all three models, edge cases and rounding.
const { test } = require('node:test');
const assert = require('node:assert');
const { calculate, settle } = require('../src/services/investment/engine');
const { percentToBps, paise, rupees } = require('../src/services/investment/money');

const CR = 10000000n * 100n; // ₹1 crore in paise
const LAKH = 100000n * 100n;
const n = (b) => Number(b); // test inputs stay below 2^53

test('revenue sharing: ₹7 crore × 10% = ₹70 lakh', () => {
  const r = calculate('revenue_sharing', { eligibleRevenuePaise: n(7n * CR), sharePercent: '10' });
  assert.equal(r.returnPaise, String(70n * LAKH));
  assert.equal(r.principalReturnedPaise, '0');
  assert.ok(r.steps.length >= 3);
});

test('revenue sharing: costs are not deducted unless the agreement lists a deduction', () => {
  const plain = calculate('revenue_sharing', { eligibleRevenuePaise: n(7n * CR), sharePercent: '10' });
  const ded = calculate('revenue_sharing', { eligibleRevenuePaise: n(7n * CR), sharePercent: '10', deductions: [{ label: 'Agreed brokerage', amountPaise: n(1n * CR) }] });
  assert.equal(plain.returnPaise, String(70n * LAKH));
  assert.equal(ded.returnPaise, String(60n * LAKH));
  assert.equal(calculate('revenue_sharing', { eligibleRevenuePaise: 0, sharePercent: '10' }).returnPaise, '0');
  assert.equal(calculate('revenue_sharing', { eligibleRevenuePaise: 100, sharePercent: '10', deductions: [{ amountPaise: 500 }] }).returnPaise, '0');
});

test('net profit sharing: (₹7 cr − ₹5 cr) × 10% = ₹20 lakh', () => {
  const r = calculate('net_profit_sharing', { eligibleRevenuePaise: n(7n * CR), eligibleCosts: [{ label: 'Total project cost', amountPaise: n(5n * CR) }], sharePercent: '10' });
  assert.equal(r.returnPaise, String(20n * LAKH));
  assert.equal(r.netProfitPaise, String(2n * CR));
  assert.equal(r.noDistributableProfit, false);
});

test('net profit sharing: zero and negative profit never pay a return, and principal is not assumed back', () => {
  const zero = calculate('net_profit_sharing', { eligibleRevenuePaise: 5000, eligibleCosts: [{ amountPaise: 5000 }], sharePercent: '25' });
  assert.equal(zero.returnPaise, '0');
  assert.equal(zero.noDistributableProfit, true);
  const loss = calculate('net_profit_sharing', { eligibleRevenuePaise: 1000, eligibleCosts: [{ amountPaise: 9000 }], sharePercent: '25' });
  assert.equal(loss.returnPaise, '0');
  assert.equal(loss.netProfitPaise, '-8000');
  assert.equal(loss.principalReturnedPaise, '0');
  assert.equal(calculate('net_profit_sharing', { eligibleRevenuePaise: 0, sharePercent: '25' }).returnPaise, '0');
  // an agreed adjustment can turn a loss into a profit, or a profit into a loss
  const adj = calculate('net_profit_sharing', { eligibleRevenuePaise: 10000, eligibleCosts: [{ amountPaise: 9000 }], adjustments: [{ amountPaise: -1500 }], sharePercent: '50' });
  assert.equal(adj.returnPaise, '0');
});

test('fixed return: ₹25 lakh at 10% one time = ₹2.5 lakh, ₹27.5 lakh payable', () => {
  const r = calculate('fixed_return', { principalPaise: n(25n * LAKH), ratePercent: '10', period: 'one_time' });
  assert.equal(r.returnPaise, String(250000n * 100n));
  assert.equal(r.totalPayablePaise, String(2750000n * 100n));
});

test('fixed return: the period and duration change the amount', () => {
  const p = n(10n * LAKH);
  assert.equal(calculate('fixed_return', { principalPaise: p, ratePercent: '12', period: 'annual', durationMonths: 24 }).returnPaise, String(240000n * 100n)); // 12% × 2 years
  assert.equal(calculate('fixed_return', { principalPaise: p, ratePercent: '12', period: 'annual', durationMonths: 6 }).returnPaise, String(60000n * 100n));
  assert.equal(calculate('fixed_return', { principalPaise: p, ratePercent: '1', period: 'monthly', durationMonths: 12 }).returnPaise, String(120000n * 100n));
  assert.equal(calculate('fixed_return', { principalPaise: p, ratePercent: '3', period: 'quarterly', durationMonths: 12 }).returnPaise, String(120000n * 100n));
  assert.throws(() => calculate('fixed_return', { principalPaise: p, ratePercent: '12', period: 'annual' }), /Duration/);
  assert.throws(() => calculate('fixed_return', { principalPaise: p, ratePercent: '12', period: 'annual', durationMonths: 1.5 }), /Duration/);
  assert.throws(() => calculate('fixed_return', { principalPaise: p, ratePercent: '12', period: 'fortnightly' }), /one-time/);
  assert.throws(() => calculate('fixed_return', { principalPaise: p, ratePercent: '12', period: 'one_time', method: 'compound' }), /simple/);
});

test('decimal amounts and rounding: one rounding at the end, half up', () => {
  // ₹1,234.56 × 12.5% = ₹154.32 exactly
  assert.equal(calculate('fixed_return', { principalPaise: 123456, ratePercent: '12.5', period: 'one_time' }).returnPaise, '15432');
  // 3 paise × 50% = 1.5 paise → 2 (half up)
  assert.equal(calculate('revenue_sharing', { eligibleRevenuePaise: 3, sharePercent: '50' }).returnPaise, '2');
  // 1 paise × 49.99% rounds down to 0, ×50% up to 1
  assert.equal(calculate('revenue_sharing', { eligibleRevenuePaise: 1, sharePercent: '49.99' }).returnPaise, '0');
  assert.equal(calculate('revenue_sharing', { eligibleRevenuePaise: 1, sharePercent: '50' }).returnPaise, '1');
  // 0.1 + 0.2 style traps: no float anywhere
  assert.equal(calculate('revenue_sharing', { eligibleRevenuePaise: 10, sharePercent: '30' }).returnPaise, '3');
  // 1% of 7 months of a 1-paise-per-... fixed return: single rounding, not per month
  assert.equal(calculate('fixed_return', { principalPaise: 1000, ratePercent: '1', period: 'monthly', durationMonths: 7 }).returnPaise, '70');
});

test('minimum and maximum amounts, and several investors adding up', () => {
  assert.equal(calculate('fixed_return', { principalPaise: 0, ratePercent: '10', period: 'one_time' }).returnPaise, '0');
  const big = calculate('revenue_sharing', { eligibleRevenuePaise: Number.MAX_SAFE_INTEGER, sharePercent: '100' });
  assert.equal(big.returnPaise, String(Number.MAX_SAFE_INTEGER));
  // three investors holding 10 / 20 / 30% are paid, together, no more than the revenue they share in
  const shares = ['10', '20', '30'].map((x) => BigInt(calculate('revenue_sharing', { eligibleRevenuePaise: 999999, sharePercent: x }).returnPaise));
  assert.deepEqual(shares.map(String), ['100000', '200000', '300000']);
  assert.ok(shares.reduce((x, y) => x + y, 0n) <= 999999n);
});

test('bad input is refused, never guessed', () => {
  assert.throws(() => calculate('guaranteed_profit', {}), /Unknown/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: -1, sharePercent: '10' }), /negative/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: 1.5, sharePercent: '10' }), /whole number/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: 'abc', sharePercent: '10' }), /whole number/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: 100, sharePercent: '100.01' }), /Investor share/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: 100, sharePercent: '10.123' }), /decimals/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: 100, sharePercent: '-5' }), /Investor share/);
  assert.throws(() => calculate('revenue_sharing', { eligibleRevenuePaise: 2 ** 60, sharePercent: '10' }), /whole number|large/);
  assert.throws(() => calculate('revenue_sharing', null), /required/);
  assert.equal(percentToBps('12.5'), 1250n);
  assert.equal(paise('123'), 123n);
});

test('settlement: only verified payments count; partial payments leave an outstanding balance', () => {
  assert.deepEqual(settle(1000, []), { duePaise: '1000', receivedPaise: '0', outstandingPaise: '1000', overpaidPaise: '0', settled: false });
  assert.equal(settle(1000, [300, 200]).outstandingPaise, '500');
  assert.equal(settle(1000, [1000]).settled, true);
  assert.equal(settle(1000, [1200]).overpaidPaise, '200');
  assert.equal(rupees(12345678n), '₹1,23,456.78');
});
