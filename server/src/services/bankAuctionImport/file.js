// An uploaded .xlsx or .csv → its headings and data rows. Nothing is stored or
// evaluated here. The type is judged by the file's bytes as well as its name.
const { readWorkbook, LIMITS: XLSX } = require('../../utils/xlsx');
const { parseCsv } = require('../../utils/csv');
const { HttpError } = require('../../utils/helpers');
const { readSheets } = require('./references');

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = Number(process.env.BANK_AUCTION_IMPORT_MAX_ROWS) || 500;
const SKIP_SHEETS = ['instructions', 'field guide', 'guide', 'example', 'examples', 'readme', 'media', 'documents'];

const bad = (message, status = 400) => new HttpError(status, message);

/** 'xlsx', 'csv' or a refusal. */
function kindOf(fileName, buffer) {
  const name = String(fileName || '');
  const isZip = buffer.length > 4 && buffer.readUInt32LE(0) === 0x04034b50;
  if (/\.xlsx$/i.test(name)) {
    if (!isZip) throw bad('This is not a real .xlsx workbook. Save it as "Excel Workbook (.xlsx)" and upload it again.');
    return 'xlsx';
  }
  if (/\.csv$/i.test(name)) {
    const head = buffer.subarray(0, 8);
    if (isZip || head.subarray(0, 4).toString('latin1') === '%PDF' || head.subarray(0, 2).toString('latin1') === 'MZ' || buffer.subarray(0, 4000).includes(0)) {
      throw bad('This file is not a CSV text file, even though its name ends in .csv.');
    }
    return 'csv';
  }
  throw bad('Only .xlsx (Excel) and .csv files can be imported.');
}

function csvText(buffer) {
  const text = buffer.toString('utf8');
  return text.includes('\ufffd') ? buffer.toString('latin1') : text; // a CSV saved by Excel in the older Windows encoding
}

/** → { type, headers: [string], rows: [{ number, cells: [string] }] } */
function readFile(buffer, fileName) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw bad('The file is empty.');
  if (buffer.length > MAX_FILE_BYTES) throw bad('The file is larger than 5 MB.', 413);
  const type = kindOf(fileName, buffer);

  let table; // [{ number, cells }]
  let refs = []; // the Media and Documents sheets
  if (type === 'xlsx') {
    const book = readWorkbook(buffer);
    refs = readSheets(book);
    const sheets = [...book].filter(([name, rows]) => rows.length && !SKIP_SHEETS.includes(name.trim().toLowerCase()));
    const chosen = sheets.find(([name]) => name.trim().toLowerCase() === 'auctions') || sheets[0];
    if (!chosen) throw bad('The workbook has no sheet with data. Use the template\'s "Auctions" sheet.');
    table = chosen[1].map((r) => ({ number: r.number, cells: r.cells.map((c) => String(c ?? '')) }));
  } else {
    table = parseCsv(csvText(buffer)).map((cells, i) => ({ number: i + 1, cells }));
  }

  const [head, ...data] = table;
  if (!head || !head.cells.some((c) => String(c).trim())) throw bad('The first row must hold the column headings.', 422);
  const headers = head.cells.map((c) => String(c).trim().slice(0, 120));
  while (headers.length && !headers[headers.length - 1]) headers.pop();
  const rows = data
    .map((r) => ({ number: r.number, cells: headers.map((_, i) => String(r.cells[i] ?? '').trim()) }))
    .filter((r) => r.cells.some(Boolean));
  if (!rows.length) throw bad('The file has headings but no rows to import.', 422);
  if (rows.length > MAX_ROWS) throw bad(`The file has ${rows.length} rows; at most ${MAX_ROWS} can be imported at once. Split it and import it in parts.`, 422);
  return { type, headers, rows, refs };
}

module.exports = { readFile, kindOf, MAX_ROWS, MAX_FILE_BYTES, XLSX };
