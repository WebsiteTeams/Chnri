// The one place investment returns are calculated. Pure functions: the same
// inputs always give the same figures, nothing is read from or written to the
// database, and the front end only ever displays what these return.
//
// Three models, never mixed:
//   revenue_sharing    eligible revenue × investor share
//   net_profit_sharing distributable net profit × investor share (never negative)
//   fixed_return       principal × agreed rate for the agreed period (simple interest)
//
// Every result carries `steps`, the calculation shown line by line, and every
// amount is returned as a string of paise (see money.js).
const { MoneyError, paise, percentToBps, mulDivRound, str } = require('./money');

const MODELS = ['revenue_sharing', 'net_profit_sharing', 'fixed_return'];
const RETURN_PERIODS = ['one_time', 'monthly', 'quarterly', 'annual'];
const MONTHS_PER_PERIOD = { monthly: 1n, quarterly: 3n, annual: 12n };

const step = (label, formula, amount) => ({ label, formula, amountPaise: str(amount) });

/** Items such as deductions: [{ label, amountPaise }] → total plus a step per item. */
function sumItems(items, name, steps, { signed = false } = {}) {
  if (items === undefined || items === null) return 0n;
  if (!Array.isArray(items) || items.length > 200) throw new MoneyError(`${name} must be a list of at most 200 items`);
  let total = 0n;
  items.forEach((item, i) => {
    const label = String(item?.label || `${name} ${i + 1}`).slice(0, 120);
    const amount = paise(item?.amountPaise, `${label}`, { allowNegative: signed });
    total += amount;
    steps.push(step(`${name}: ${label}`, 'as agreed', amount));
  });
  return total;
}

function revenueSharing(input) {
  const steps = [];
  const revenue = paise(input.eligibleRevenuePaise, 'Eligible revenue');
  const shareBps = percentToBps(input.sharePercent, 'Investor share');
  steps.push(step('Revenue the agreement counts', 'as defined in the agreement', revenue));
  // Costs are NOT deducted unless the agreement lists a deduction.
  const deductions = sumItems(input.deductions, 'Deduction', steps);
  let eligible = revenue - deductions;
  if (eligible < 0n) eligible = 0n;
  steps.push(step('Eligible revenue', 'revenue − deductions (not below zero)', eligible));
  const share = mulDivRound(eligible, shareBps, 10000n);
  steps.push(step(`Investor share at ${input.sharePercent}%`, 'eligible revenue × share ÷ 100', share));
  return { model: 'revenue_sharing', currency: 'INR', returnPaise: str(share), principalReturnedPaise: '0', totalPayablePaise: str(share), steps };
}

function netProfitSharing(input) {
  const steps = [];
  const revenue = paise(input.eligibleRevenuePaise, 'Eligible revenue');
  const shareBps = percentToBps(input.sharePercent, 'Investor share');
  steps.push(step('Eligible revenue', 'as defined in the agreement', revenue));
  const costs = sumItems(input.eligibleCosts, 'Eligible cost', steps);
  steps.push(step('Total eligible costs', 'sum of eligible costs', costs));
  const adjustments = sumItems(input.adjustments, 'Adjustment', steps, { signed: true });
  const net = revenue - costs + adjustments;
  steps.push(step('Net profit', 'revenue − costs + adjustments (may be negative)', net));
  const distributable = net > 0n ? net : 0n;
  steps.push(step('Distributable net profit', 'net profit, or 0 when there is no profit', distributable));
  const share = mulDivRound(distributable, shareBps, 10000n);
  steps.push(step(`Investor share at ${input.sharePercent}%`, 'distributable profit × share ÷ 100', share));
  return {
    model: 'net_profit_sharing', currency: 'INR', returnPaise: str(share), principalReturnedPaise: '0', totalPayablePaise: str(share),
    netProfitPaise: str(net), noDistributableProfit: distributable === 0n, steps,
  };
}

function fixedReturn(input) {
  const steps = [];
  const principal = paise(input.principalPaise, 'Investment amount');
  const rateBps = percentToBps(input.ratePercent, 'Return rate');
  const period = input.period;
  if (!RETURN_PERIODS.includes(period)) throw new MoneyError('Say whether the return rate is one-time, monthly, quarterly or annual');
  if ((input.method || 'simple') !== 'simple') throw new MoneyError('Only simple interest is supported; another method must be set out in the agreement');
  steps.push(step('Investment amount', 'as agreed', principal));
  let ret;
  if (period === 'one_time') {
    ret = mulDivRound(principal, rateBps, 10000n);
    steps.push(step(`Return at ${input.ratePercent}% (one time)`, 'amount × rate ÷ 100', ret));
  } else {
    if (typeof input.durationMonths !== 'number' || !Number.isInteger(input.durationMonths) || input.durationMonths < 1 || input.durationMonths > 600) {
      throw new MoneyError('Duration must be a whole number of months, from 1 to 600');
    }
    const months = BigInt(input.durationMonths);
    // one rounding, at the end: amount × rate × months ÷ (100 × months per period)
    ret = mulDivRound(principal, rateBps * months, 10000n * MONTHS_PER_PERIOD[period]);
    steps.push(step(`Return at ${input.ratePercent}% per ${period === 'annual' ? 'year' : period === 'quarterly' ? 'quarter' : 'month'} for ${months} months`,
      `amount × rate × ${months} months ÷ (100 × ${MONTHS_PER_PERIOD[period]} month${MONTHS_PER_PERIOD[period] > 1n ? 's' : ''})`, ret));
  }
  const total = principal + ret;
  steps.push(step('Total contractually payable', 'amount + return, if and as the agreement provides', total));
  return { model: 'fixed_return', currency: 'INR', returnPaise: str(ret), principalReturnedPaise: str(principal), totalPayablePaise: str(total), steps };
}

const CALCULATORS = { revenue_sharing: revenueSharing, net_profit_sharing: netProfitSharing, fixed_return: fixedReturn };

/** Entry point: `calculate('net_profit_sharing', { ... })`. Throws MoneyError (status 400) on bad input. */
function calculate(model, input) {
  if (!MODELS.includes(model)) throw new MoneyError('Unknown investment model');
  if (!input || typeof input !== 'object') throw new MoneyError('Calculation inputs are required');
  return CALCULATORS[model](input);
}

/**
 * What is still owed once verified payments are counted. Only payments the
 * caller has already verified should be passed in — a submitted screenshot is
 * not a payment.
 */
function settle(duePaise, verifiedPayments) {
  const due = paise(duePaise, 'Amount due');
  const received = (verifiedPayments || []).reduce((sum, p) => sum + paise(p, 'Payment'), 0n);
  const outstanding = due > received ? due - received : 0n;
  return { duePaise: str(due), receivedPaise: str(received), outstandingPaise: str(outstanding), overpaidPaise: str(received > due ? received - due : 0n), settled: outstanding === 0n && due > 0n };
}

module.exports = { MODELS, RETURN_PERIODS, calculate, settle };
