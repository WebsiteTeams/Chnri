// Money for the Investment module. Every amount is an integer number of paise
// (₹1 = 100 paise) and every rate an integer number of basis points
// (1% = 100 bps), so no figure is ever a floating-point number. The engine
// does its arithmetic in BigInt and rounds once, half-up, at the end.
const MAX_PAISE = BigInt(Number.MAX_SAFE_INTEGER); // ≈ ₹9,007 lakh crore: far above any project

class MoneyError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

/** Paise from an integer Number or an integer string. Rejects decimals, NaN, negatives (unless allowed) and absurd sizes. */
function paise(value, label = 'Amount', { allowNegative = false } = {}) {
  let big;
  if (typeof value === 'bigint') big = value;
  else if (typeof value === 'number' && Number.isSafeInteger(value)) big = BigInt(value);
  else if (typeof value === 'string' && /^-?\d{1,18}$/.test(value.trim())) big = BigInt(value.trim());
  else throw new MoneyError(`${label} must be a whole number of paise`);
  if (big < 0n && !allowNegative) throw new MoneyError(`${label} cannot be negative`);
  if (big > MAX_PAISE || big < -MAX_PAISE) throw new MoneyError(`${label} is too large`);
  return big;
}

/** Basis points from a percentage written as text or a number, such as "12.5". At most two decimals; exact, no float maths. */
function percentToBps(value, label = 'Percentage') {
  const text = String(value ?? '').trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) throw new MoneyError(`${label} must be a number with at most two decimals`);
  const [whole, frac = ''] = text.split('.');
  const bps = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  if (bps > 10000n) throw new MoneyError(`${label} cannot be more than 100%`);
  return bps;
}

/** ⌊(amount × numerator) ÷ denominator + ½⌋ for non-negative amounts: round half up. */
const mulDivRound = (amount, numerator, denominator) => (amount * numerator * 2n + denominator) / (denominator * 2n);

const str = (b) => b.toString();
/** "₹1,23,456.78" for display in logs and tests; the UI formats from the strings itself. */
function rupees(p) {
  const neg = p < 0n;
  const abs = neg ? -p : p;
  const r = (abs / 100n).toString();
  const lastThree = r.slice(-3);
  const rest = r.slice(0, -3);
  const grouped = rest ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${lastThree}` : lastThree;
  return `${neg ? '-' : ''}₹${grouped}.${(abs % 100n).toString().padStart(2, '0')}`;
}

module.exports = { MoneyError, paise, percentToBps, mulDivRound, str, rupees, MAX_PAISE };
