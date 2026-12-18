// RNI_Bulk_Property_Import_Template.xlsx, and the error report, as workbooks.
const { writeWorkbook } = require('../../utils/xlsx');
const { SHEETS } = require('./columns');

const TEMPLATE_NAME = 'RNI_Bulk_Property_Import_Template.xlsx';

const INSTRUCTIONS = [
  ['RNI Real Estate Portal: bulk property import'],
  ['Fill the Properties sheet with one row per property or building. Do not repeat a building for each flat.'],
  ['Put each flat on the Units sheet with the building\'s Import Property Key as its Parent Property Key. Flats are only accepted for apartments.'],
  ['You upload two files: this workbook and one ZIP holding the pictures in a media/ folder and the documents in a documents/ folder.'],
  ['Media sheet: name each picture in the ZIP, with its Display Order and whether it is the cover. Videos and 360 views are given as https links.'],
  ['Documents sheet: name each legal document in the ZIP. They are stored privately. Never paste document links or identity numbers (Aadhaar, PAN) into this file.'],
  ['A file name can be plain (front.jpg) or a path inside its folder (SKY-01/front.jpg). Files in the ZIP that no row names are not attached.'],
  ['ZIP limits: 100 MB, 2000 files. Pictures (JPG, PNG, WEBP) up to 5 MB each; documents (PDF) up to 8 MB each.'],
  ['Columns marked * are required. Do not rename or add columns. Rows left completely empty are ignored.'],
  ['If a building or any of its rows has an error, that whole building is held back; correct the file and upload it again. Other buildings can still be imported.'],
  ['Nothing is created until you confirm. Every imported property starts under verification and stays private until our team approves it and you publish it.'],
  ['Limits: .xlsx only, 5 MB, 200 properties, 1000 units, 1000 media rows, 500 document rows.'],
  ['Example: Properties row with key SKY-01, "Sky Residency", Apartment, Sale; Units rows with Parent Property Key SKY-01: A-301 (3 BHK, 1450), A-302 (3 BHK, 1420), A-401 (4 BHK, 1850), A-402 (4 BHK, 1900).'],
];

const heading = (col) => (col.required ? `${col.header} *` : col.header);

function buildTemplate(data = {}) {
  const guide = [['Sheet', 'Column', 'Required', 'Accepted values / notes']];
  for (const sheet of SHEETS) {
    for (const col of sheet.columns) {
      guide.push([sheet.name, col.header, col.required ? 'Yes' : '', [col.choices && Object.keys(col.choices).join(', '), col.help].filter(Boolean).join('. ')]);
    }
  }
  return writeWorkbook([
    { name: 'Instructions', header: false, widths: [22, 32, 12, 100], rows: [...INSTRUCTIONS.map((r) => ['', '', '', r[0]]), [], ...guide] },
    ...SHEETS.map((sheet) => ({
      name: sheet.name,
      widths: sheet.columns.map((col) => col.width || Math.max(14, col.header.length + 4)),
      lists: sheet.columns.map((col, column) => col.choices && { column, values: Object.keys(col.choices) }).filter(Boolean),
      rows: [sheet.columns.map(heading), ...(data[sheet.name] || [])],
    })),
  ]);
}

/** issues → a workbook the lister can work through. */
const buildErrorReport = (issues) => writeWorkbook([{
  name: 'Errors and warnings',
  widths: [14, 8, 30, 10, 90],
  rows: [['Sheet', 'Row', 'Field', 'Level', 'Message'], ...issues.map((i) => [i.sheet, i.row || '', i.field || '', i.level, i.message])],
}]);

module.exports = { TEMPLATE_NAME, buildTemplate, buildErrorReport };
