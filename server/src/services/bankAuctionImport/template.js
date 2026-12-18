// The downloadable templates, and the reports a person can take away.
const { writeWorkbook } = require('../../utils/xlsx');
const { toCsv, safeCell } = require('../../utils/csv');
const { FIELDS, EXAMPLE_ROW, EXAMPLE_MARK } = require('./fields');
const { SHEETS } = require('./references');

const NAMES = { xlsx: 'RNI_Bank_Auction_Import_Template.xlsx', csv: 'RNI_Bank_Auction_Import_Template.csv' };
const heading = (d) => (d.required ? `${d.header} *` : d.header);
const exampleRow = () => FIELDS.map((d) => (d.key === 'notice_number' ? EXAMPLE_MARK : d.key === 'notes' ? 'Example row: delete it before uploading' : EXAMPLE_ROW[d.key]));

const INSTRUCTIONS = [
  'RNI Real Estate: bank auction bulk import',
  'Fill the "Auctions" sheet with one row per auction property. Row 1 holds the column headings: do not rename them (the upload step can also map differently named columns).',
  'Columns marked * are required. The "Field guide" below lists every column, what it accepts and an example. The "Example" sheet shows one complete row.',
  'Delete the example row (if you copy it) before uploading: it is refused on purpose so it can never be imported by mistake.',
  'Dates: 2027-02-10 or 10/02/2027. Times: 11:00 or 2:30 PM (format the time column as Text). Amounts: rupees, digits only.',
  'You upload two files: this sheet and one ZIP holding pictures in a media/ folder and documents in a documents/ folder. ZIP limits: 100 MB, 2000 files.',
  'Pictures: web links go in Image URLs. Files in the ZIP are named on the Media sheet (Auction Key, File Name, Display Order, Is Cover Image) or in the Image Files column (e.g. front.jpg; hall.jpg).',
  'Documents: name them on the Documents sheet or in the Document Files column. They are stored privately. A CSV has no sheets, so use the two columns.',
  'The Auction Key on the Media and Documents sheets is the Auction Key column of the Auctions sheet, or the Auction Notice Number when that is empty.',
  'Never start a cell with = + - or @. Such cells are refused because a spreadsheet could run them as a formula.',
  'The same bank and auction notice number is the same auction: a row that repeats one already on RNI, or one earlier in the same file, is held back as a duplicate and never overwrites anything.',
  'Each imported row uses one Bank Auction listing from your plan. Imported listings are never published automatically: they wait for RNI verification, and a reviewer may ask you to add the notice documents and photos.',
  'Limits: .xlsx or .csv, 5 MB, 500 rows per file.',
];

function buildTemplate(format = 'xlsx') {
  if (format === 'csv') return Buffer.from(toCsv([FIELDS.map(heading), exampleRow()]), 'utf8');
  const guide = [['Column', 'Required', 'Accepted values', 'Example']];
  for (const d of FIELDS) {
    guide.push([d.header, d.required ? 'Yes' : '', [d.choices && `One of: ${d.choices.join(', ')}`, d.help].filter(Boolean).join('. '), d.example || '']);
  }
  return writeWorkbook([
    { name: 'Instructions', header: false, widths: [110], rows: [...INSTRUCTIONS.map((t) => [t]), [], ...guide.map((r) => [r.join('  |  ')])] },
    { name: 'Field guide', widths: [26, 10, 90, 36], rows: guide },
    {
      name: 'Auctions', widths: FIELDS.map((d) => Math.max(16, d.header.length + 6)),
      lists: FIELDS.map((d, column) => d.choices && d.choices.join(',').length < 250 && { column, values: d.choices }).filter(Boolean),
      rows: [FIELDS.map(heading)],
    },
    ...Object.entries(SHEETS).map(([name, columns]) => ({ name, widths: columns.map((c) => Math.max(18, c.length + 6)), rows: [columns] })),
    { name: 'Example', widths: FIELDS.map((d) => Math.max(16, d.header.length + 6)), rows: [FIELDS.map(heading), exampleRow()] },
  ]);
}

const REPORT_HEAD = ['Row', 'Result', 'Details'];
const label = { invalid: 'Invalid', duplicate: 'Duplicate', failed: 'Failed', imported: 'Imported', valid: 'Ready', importing: 'Processing' };

function detailsOf(r) {
  const problems = [...(r.problems || []), ...(r.fileProblems || [])];
  if (problems.length) return problems.map((e) => e.message).join('; ');
  if (r.duplicate?.kind === 'existing') return `Already listed on RNI${r.duplicate.title ? `: ${r.duplicate.title}` : ''}`;
  if (r.duplicate?.kind === 'file') return `Same bank and notice number as row ${r.duplicate.row} of this file`;
  return r.message || '';
}

/** Rows → a table a person can fix and upload again: result and details first, then every template column. */
function reportTable(rows) {
  return [
    [...REPORT_HEAD, ...FIELDS.map((d) => d.header)],
    ...rows.map((r) => [r.row, label[r.status] || r.status, detailsOf(r), ...FIELDS.map((d) => r.values?.[d.key] ?? '')]),
  ];
}

function buildReport(rows, format = 'xlsx') {
  const table = reportTable(rows);
  if (format === 'csv') return Buffer.from(toCsv(table), 'utf8');
  // every cell is written as text (never a formula); a leading ' also guards a sheet that is pasted elsewhere
  return writeWorkbook([{ name: 'Report', widths: [8, 12, 70, ...FIELDS.map((d) => Math.max(16, d.header.length + 6))], rows: table.map((r, i) => (i === 0 ? r : r.map((c) => (typeof c === 'number' ? c : safeCell(c))))) }]);
}

module.exports = { NAMES, buildTemplate, buildReport, detailsOf };
