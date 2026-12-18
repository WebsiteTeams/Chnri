// A small, strict CSV reader and writer for uploads. An upload is untrusted:
// sizes are capped while reading, nothing is evaluated, and anything written
// back out is guarded against spreadsheet formula injection.
const { HttpError } = require('./helpers');

const LIMITS = { rows: 5000, columns: 100, cellChars: 6000 };
const bad = (message) => new HttpError(400, message);

/** The separator the first line uses: comma, semicolon or tab. */
function delimiterOf(text) {
  const first = text.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => (first.match(new RegExp(`\\${ch}`, 'g')) || []).length;
  return [',', ';', '\t'].map((d) => [d, count(d)]).sort((a, b) => b[1] - a[1])[0][0];
}

/** CSV text → [[cell, ...], ...]. Fully blank lines are dropped. */
function parseCsv(input) {
  let text = Buffer.isBuffer(input) ? input.toString('utf8') : String(input);
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes('\u0000')) throw bad('This is not a readable CSV file.');
  const sep = delimiterOf(text);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const endCell = () => {
    if (cell.length > LIMITS.cellChars) throw bad(`A cell in row ${rows.length + 1} holds more than ${LIMITS.cellChars} characters.`);
    row.push(cell); cell = '';
    if (row.length > LIMITS.columns) throw bad(`The file has more than ${LIMITS.columns} columns.`);
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
    if (rows.length > LIMITS.rows) throw bad(`The file has more than ${LIMITS.rows} rows. Split it and import it in parts.`);
  };
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) endCell();
    else if (ch === '\n') endRow();
    else if (ch === '\r') { if (text[i + 1] === '\n') i += 1; endRow(); }
    else cell += ch;
    i += 1;
  }
  if (quoted) throw bad('This CSV has a quotation mark that is never closed. Check the file and upload it again.');
  if (cell !== '' || row.length) endRow();
  return rows;
}

/** A value that a spreadsheet program could run as a formula when the file is opened. */
const FORMULA = /^[=+\-@\t\r]/;
const isNumberLike = (v) => /^[-+]?\d+(\.\d+)?$/.test(String(v));

/** Makes one value safe to write into a CSV or sheet: a leading ' stops it being read as a formula. */
const safeCell = (v) => {
  if (v === undefined || v === null) return '';
  const s = String(v);
  return FORMULA.test(s) && !isNumberLike(s) ? `'${s}` : s;
};

const quote = (v) => {
  const s = safeCell(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** [[cell, ...], ...] → CSV text (with a BOM so Excel reads it as UTF-8). */
const toCsv = (rows) => `\ufeff${rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`;

module.exports = { parseCsv, toCsv, safeCell, FORMULA, isNumberLike, LIMITS };
