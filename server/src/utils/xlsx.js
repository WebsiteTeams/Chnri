// A deliberately small .xlsx reader and writer for the bulk property import.
// An upload is untrusted: every size is capped before and while unpacking,
// XML with a DTD is refused, formulas are never evaluated, and parsing is a
// single linear pass over each part.
const zlib = require('zlib');
const { HttpError } = require('./helpers');

const LIMITS = {
  fileBytes: 5 * 1024 * 1024,
  entries: 200,
  partBytes: 20 * 1024 * 1024,
  totalBytes: 40 * 1024 * 1024,
  sheets: 12,
  rows: 5000,
  columns: 100,
  cellChars: 6000,
  sharedStrings: 100000,
};

const bad = (message) => new HttpError(400, message);
const NOT_XLSX = 'This is not a readable .xlsx workbook. Save it as "Excel Workbook (.xlsx)" and upload it again.';

/* -------------------------------------------------------------------- zip */

function readDirectory(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw bad(NOT_XLSX);
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw bad(NOT_XLSX);
  const count = buf.readUInt16LE(end + 10);
  if (count > LIMITS.entries) throw bad('This workbook has too many internal parts to be processed.');
  let at = buf.readUInt32LE(end + 16);
  const entries = new Map();
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) throw bad(NOT_XLSX);
    const flags = buf.readUInt16LE(at + 8);
    const method = buf.readUInt16LE(at + 10);
    const packed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLength = buf.readUInt16LE(at + 28);
    const skip = buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const offset = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLength);
    if (flags & 1) throw bad('Password protected workbooks cannot be imported.');
    entries.set(name, { method, packed, size, offset });
    at += 46 + nameLength + skip;
  }
  return entries;
}

function opener(buf, entries) {
  let total = 0;
  return (name) => {
    const e = entries.get(name);
    if (!e) return null;
    if (e.size > LIMITS.partBytes) throw bad('A sheet in this workbook is too large to be processed.');
    if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) throw bad(NOT_XLSX);
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const raw = buf.subarray(start, start + e.packed);
    let data;
    try {
      if (e.method === 0) data = raw;
      // the cap holds whatever size the archive claims
      else if (e.method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: LIMITS.partBytes });
      else throw bad(NOT_XLSX);
    } catch (err) {
      if (err.code === 'ERR_BUFFER_TOO_LARGE') throw bad('A sheet in this workbook is too large to be processed.');
      throw err.status ? err : bad(NOT_XLSX);
    }
    total += data.length;
    if (total > LIMITS.totalBytes) throw bad('This workbook is too large once unpacked.');
    const text = data.toString('utf8');
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw bad(NOT_XLSX);
    return text;
  };
}

/* -------------------------------------------------------------------- xml */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) => (s.includes('&')
  ? s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] !== '#') return NAMED[e];
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  })
  : s);

const attr = (tag, name) => {
  const key = ` ${name}="`;
  const i = tag.indexOf(key);
  if (i < 0) return null;
  const from = i + key.length;
  return decode(tag.slice(from, tag.indexOf('"', from)));
};

/** Calls `visit({ name, tag, closing, selfClosing, text })` for every tag;
 *  `text` is what follows it up to the next tag. */
function walk(xml, visit) {
  let at = xml.indexOf('<');
  while (at >= 0) {
    const end = xml.indexOf('>', at + 1);
    if (end < 0) break;
    const next = xml.indexOf('<', end + 1);
    let tag = xml.slice(at + 1, end);
    const closing = tag[0] === '/';
    const selfClosing = tag.endsWith('/');
    if (closing) tag = tag.slice(1);
    if (selfClosing) tag = tag.slice(0, -1);
    const space = tag.search(/\s/);
    const full = space < 0 ? tag : tag.slice(0, space);
    const name = full.slice(full.indexOf(':') + 1);
    visit({ name, tag: space < 0 ? '' : tag.slice(space).replace(/\s+/g, ' '), closing, selfClosing, text: xml.slice(end + 1, next < 0 ? xml.length : next) });
    at = next;
  }
}

function sharedStrings(xml) {
  const out = [];
  if (!xml) return out;
  let current = null;
  let phonetic = false;
  walk(xml, ({ name, closing, selfClosing, text }) => {
    if (name === 'si') {
      if (closing || selfClosing) {
        out.push(current || '');
        current = null;
        if (out.length > LIMITS.sharedStrings) throw bad('This workbook holds too much text to be processed.');
      } else current = '';
    } else if (name === 'rPh') phonetic = !closing && !selfClosing;
    else if (name === 't' && !closing && !selfClosing && current !== null && !phonetic) current += decode(text);
  });
  return out;
}

/** Which cell styles show a number as a date. */
function dateStyles(xml) {
  const custom = new Set();
  const styles = [];
  if (!xml) return styles;
  let inXfs = false;
  walk(xml, ({ name, tag, closing }) => {
    if (name === 'numFmt' && !closing) {
      const code = (attr(tag, 'formatCode') || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
      if (/[dy]/i.test(code)) custom.add(Number(attr(tag, 'numFmtId')));
    } else if (name === 'cellXfs') inXfs = !closing;
    else if (name === 'xf' && !closing && inXfs) {
      const id = Number(attr(tag, 'numFmtId') || 0);
      styles.push((id >= 14 && id <= 17) || id === 22 || custom.has(id));
    }
  });
  return styles;
}

const columnIndex = (ref) => {
  let n = 0;
  for (let i = 0; i < ref.length; i += 1) {
    const c = ref.charCodeAt(i);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
};

const serialDate = (n) => new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);

/** [{ number, cells: [string] }] — only rows that hold something. */
function readSheet(xml, strings, dates) {
  const rows = [];
  let row = null;
  let cell = null;
  let rowNumber = 0;
  let inValue = false;
  const finishCell = () => {
    if (!cell) return;
    let value = cell.value;
    if (cell.type === 's') value = strings[Number(value)] ?? '';
    else if (cell.type === 'b') value = value === '1' ? 'TRUE' : value === '0' ? 'FALSE' : value;
    else if (cell.type === 'e') value = '#ERROR';
    else if (!cell.type || cell.type === 'n') {
      const n = Number(value);
      if (value !== '' && Number.isFinite(n)) value = dates[cell.style] && n > 0 && n < 100000 ? serialDate(n) : String(n);
    }
    value = String(value).trim();
    if (value.length > LIMITS.cellChars) throw bad(`A cell in row ${rowNumber} holds more than ${LIMITS.cellChars} characters.`);
    if (value !== '') row.cells[cell.column] = value;
    cell = null;
  };
  walk(xml, ({ name, tag, closing, selfClosing, text }) => {
    if (name === 'row') {
      if (!closing) {
        rowNumber = Number(attr(tag, 'r')) || rowNumber + 1;
        row = { number: rowNumber, cells: [], next: 0 };
      }
      if ((closing || selfClosing) && row) {
        if (row.cells.length) {
          rows.push({ number: row.number, cells: row.cells });
          if (rows.length > LIMITS.rows) throw bad(`A sheet has more than ${LIMITS.rows} rows. Split the file and import it in parts.`);
        }
        row = null;
      }
    } else if (name === 'c' && row) {
      if (closing) return finishCell();
      const ref = attr(tag, 'r');
      const column = ref ? columnIndex(ref) : row.next;
      row.next = column + 1;
      if (selfClosing) return undefined;
      if (column < 0 || column >= LIMITS.columns) { cell = null; return undefined; }
      cell = { column, type: attr(tag, 't'), style: Number(attr(tag, 's') || 0), value: '' };
    } else if (name === 'v' && cell) {
      inValue = !closing && !selfClosing;
      if (inValue) cell.value += decode(text);
    } else if (name === 't' && cell && !closing && !selfClosing && !inValue) {
      cell.value += decode(text); // inline strings
    }
    return undefined;
  });
  return rows;
}

/** buffer → Map(sheet name → rows). Throws a 400 for anything unreadable. */
function readWorkbook(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw bad(NOT_XLSX);
  if (buf.length > LIMITS.fileBytes) throw new HttpError(413, 'The file is larger than 5 MB.');
  let entries;
  try { entries = readDirectory(buf); } catch (e) { throw e.status ? e : bad(NOT_XLSX); }
  if ([...entries.keys()].some((n) => /vbaProject/i.test(n))) throw bad('Workbooks containing macros are not accepted.');
  const open = opener(buf, entries);
  const workbook = open('xl/workbook.xml');
  const rels = open('xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw bad(NOT_XLSX);

  const targets = new Map();
  walk(rels, ({ name, tag, closing }) => {
    if (name !== 'Relationship' || closing) return;
    const target = attr(tag, 'Target') || '';
    targets.set(attr(tag, 'Id'), target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  });
  const listed = [];
  walk(workbook, ({ name, tag, closing }) => {
    if (name === 'sheet' && !closing) listed.push({ name: attr(tag, 'name') || '', rel: attr(tag, 'r:id') });
  });
  if (listed.length > LIMITS.sheets) throw bad(`A workbook may have at most ${LIMITS.sheets} sheets.`);

  const strings = sharedStrings(open('xl/sharedStrings.xml'));
  const dates = dateStyles(open('xl/styles.xml'));
  const sheets = new Map();
  for (const sheet of listed) {
    const xml = open(targets.get(sheet.rel));
    if (xml === null) throw bad(NOT_XLSX);
    sheets.set(sheet.name.trim(), readSheet(xml, strings, dates));
  }
  return sheets;
}

/* ----------------------------------------------------------------- writer */

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of files) {
    const data = Buffer.from(content, 'utf8');
    const packed = zlib.deflateRawSync(data);
    const nameBytes = Buffer.from(name, 'utf8');
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x21, 12);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4, 30);
    entry.writeUInt32LE(offset, 42);
    locals.push(head, nameBytes, packed);
    central.push(entry, nameBytes);
    offset += head.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const escape = (v) => String(v)
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const letters = (i) => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function sheetXml({ rows, widths, header = true, lists = [] }) {
  const body = rows.map((cells, r) => `<row r="${r + 1}">${cells.map((v, c) => {
    if (v === undefined || v === null || v === '') return '';
    const style = header && r === 0 ? 1 : 2;
    const ref = `${letters(c)}${r + 1}`;
    return typeof v === 'number' && Number.isFinite(v)
      ? `<c r="${ref}" s="${style}"><v>${v}</v></c>`
      // text is always an inline string, so nothing is ever read as a formula
      : `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  const views = header ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : '';
  const cols = widths?.length ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
  const checks = lists.length ? `<dataValidations count="${lists.length}">${lists.map(({ column, values }) => (
    `<dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="${letters(column)}2:${letters(column)}1000"><formula1>"${escape(values.join(','))}"</formula1></dataValidation>`
  )).join('')}</dataValidations>` : '';
  return `${XML}<worksheet xmlns="${MAIN}">${views}${cols}<sheetData>${body}</sheetData>${checks}</worksheet>`;
}

const STYLES = `${XML}<styleSheet xmlns="${MAIN}">`
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>'
  + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
  + '<fill><patternFill patternType="solid"><fgColor rgb="FF0E2A4E"/><bgColor indexed="64"/></patternFill></fill></fills>'
  + '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>'
  + '<cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>'
  + '<xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>';

/** [{ name, rows, widths, header, lists }] → .xlsx buffer. */
function writeWorkbook(sheets) {
  const parts = sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]);
  return zip([
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + '</Types>'],
    ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...parts,
  ]);
}

module.exports = { readWorkbook, writeWorkbook, zip, crc32, LIMITS };
