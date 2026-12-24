const { HttpError } = require('./helpers');

// AAAAA9999A: 3 letters, a holder-type letter (P person, C company, H HUF, F firm, A AOP, T trust,
// B body of individuals, L local authority, J juridical person, G government), 1 letter, 4 digits, 1 letter
const PAN_RE = /^[A-Z]{3}[ABCFGHLJPT][A-Z][0-9]{4}[A-Z]$/;

/** For a PAN card upload: uppercase the typed number, allow empty, refuse anything that is not a real PAN. */
function normalisePanNumber(raw) {
  const v = String(raw || '').trim().toUpperCase();
  if (v && !PAN_RE.test(v)) throw new HttpError(422, 'Enter a valid 10-character PAN, for example ABCPE1234F');
  return v;
}

module.exports = { PAN_RE, normalisePanNumber };
