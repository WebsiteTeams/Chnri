// The pictures and documents an auction import names, and whether its ZIP holds
// them. Names come from the "Media" and "Documents" sheets (by Auction Key) and
// from the "Image Files" and "Document Files" columns (the only way in a CSV).
const fields = require('./fields');
const { matcher, referenceProblem, IMAGE_TYPES, norm } = require('../importArchive/match');

const PICTURES = IMAGE_TYPES.filter((t) => ['image/jpeg', 'image/png', 'image/webp'].includes(t));
const DOCUMENTS = ['application/pdf', ...PICTURES];
const IMAGE_NAME = /\.(jpe?g|png|webp)$/i;
const DOCUMENT_NAME = /\.(pdf|jpe?g|png|webp)$/i;
const MAX_REFERENCES = 2000;

const SHEETS = {
  Media: ['Auction Key', 'File Name', 'Media Type', 'Display Order', 'Is Cover Image'],
  Documents: ['Auction Key', 'File Name', 'Document Type', 'Document Description'],
};

const heading = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const keyOf = (values) => String(values?.auction_key || values?.notice_number || '').trim();

/** Map(sheet name → rows) of a workbook → [{ sheet, row, key, name, type, order, cover, description }]. */
function readSheets(book) {
  const out = [];
  for (const [sheet, columns] of Object.entries(SHEETS)) {
    const found = [...book].find(([name]) => name.trim().toLowerCase() === sheet.toLowerCase());
    if (!found || !found[1].length) continue;
    const [head, ...data] = found[1];
    const at = new Map();
    head.cells.forEach((text, i) => at.set(heading(text), i));
    for (const r of data) {
      const cell = (column) => String(r.cells[at.get(heading(column))] ?? '').trim();
      if (!r.cells.some((c) => String(c ?? '').trim())) continue;
      out.push({
        sheet, row: r.number, key: cell(columns[0]), name: cell('File Name'),
        type: cell(sheet === 'Media' ? 'Media Type' : 'Document Type'),
        order: cell('Display Order'), cover: cell('Is Cover Image'), description: cell('Document Description'),
      });
      if (out.length > MAX_REFERENCES) return out;
    }
  }
  return out;
}

/** What is wrong with a sheet line by itself, or ''. */
function lineProblem(ref) {
  if (!ref.key) return 'Auction Key is required';
  if (!ref.name) return 'File Name is required';
  if (ref.name.length > 120) return 'Keep the file name to 120 characters';
  const picture = ref.sheet === 'Media';
  const path = referenceProblem(ref.name);
  if (path) return path;
  if (!(picture ? IMAGE_NAME : DOCUMENT_NAME).test(ref.name)) return picture ? 'Pictures must end in .jpg, .png or .webp' : 'Documents must end in .pdf, .jpg, .png or .webp';
  if (picture && ref.order && !/^[1-9]\d{0,2}$/.test(ref.order)) return 'Display Order must be a whole number from 1';
  if (picture && ref.cover && !/^(true|false|yes|no|1|0)$/i.test(ref.cover)) return 'Is Cover Image must be true or false';
  if (!picture && !fields.documentKind(ref.type)) return `Document Type must be one of: ${fields.DOCUMENT_KIND_LABELS.join(', ')}`;
  if (!picture && ref.description.length > 300) return 'Keep descriptions to 300 characters';
  return '';
}

const isCover = (ref) => /^(true|yes|1)$/i.test(ref.cover || '');

/**
 * `rows`: [{ row, values, status }]; `refs`: readSheets(); `manifest`: the ZIP's
 * files. → { byRow: Map(row → { files, problems }), loose: [problems that belong
 * to no row], zip: counts }.
 */
function check(rows, refs, manifest) {
  const files = matcher(manifest, rows.map((r) => keyOf(r.values)));
  const loose = [];
  const byRow = new Map(rows.map((r) => [r.row, { files: [], problems: [] }]));
  const keyed = new Map();
  for (const r of rows) {
    const k = norm(keyOf(r.values));
    if (k) keyed.set(k, [...(keyed.get(k) || []), r]);
  }
  const lines = new Map();
  for (const ref of refs) {
    const k = norm(ref.key);
    const note = (message) => loose.push({ sheet: ref.sheet, row: ref.row, key: ref.key, file: ref.name, message });
    const targets = keyed.get(k);
    if (!targets) { note(ref.key ? `No row on the Auctions sheet has the Auction Key "${ref.key}"` : 'Auction Key is required'); continue; }
    if (!lines.has(k)) lines.set(k, []);
    lines.get(k).push(ref);
  }

  const documentOwner = new Map();
  for (const r of rows) {
    const out = byRow.get(r.row);
    const key = keyOf(r.values);
    const mine = lines.get(norm(key)) || [];
    const value = r.values || {};
    const field = (sheet) => (sheet === 'Media' ? 'image_files' : 'document_files');
    const fail = (ref, message) => out.problems.push({
      field: field(ref.column || ref.sheet),
      message: `${ref.sheet === 'Auctions' ? '' : `${ref.sheet} sheet row ${ref.row}, `}key "${key}", file "${ref.name}": ${message}`,
    });

    if (mine.length && keyed.get(norm(key)).length > 1) {
      const others = keyed.get(norm(key)).filter((x) => x.row !== r.row).map((x) => x.row);
      out.problems.push({ field: 'auction_key', message: `The Auction Key "${key}" is also on row ${others.join(', ')}, so its files cannot be told apart` });
    }

    // the sheets first: their order and cover settings win over a name repeated in a column
    const wanted = mine.map((ref) => ({ ...ref }));
    const inColumn = (sheet, name, type) => {
      if (!mine.some((m) => m.sheet === sheet && norm(m.name) === norm(name))) wanted.push({ sheet: 'Auctions', column: sheet, row: r.row, name, type, order: '', cover: '', description: '' });
    };
    // a column the row checks already refused is not reported a second time
    const refused = new Set((r.refused || []));
    if (!refused.has('image_files')) for (const name of String(value.image_files || '').split(/[;,\n|]+/).map((s) => s.trim()).filter(Boolean)) inColumn('Media', name);
    if (!refused.has('document_files')) for (const d of fields.documentFileList(value.document_files)) inColumn('Documents', d.name, d.type);

    const seen = new Set();
    const kinds = new Set();
    let covers = 0;
    for (const ref of wanted) {
      const picture = (ref.column || ref.sheet) === 'Media';
      const column = ref.sheet === 'Auctions';
      const problem = column ? referenceProblem(ref.name) : lineProblem(ref);
      if (problem) { fail(ref, problem); continue; }
      const hit = files.resolve(picture ? 'media' : 'documents', ref.name, key, picture ? PICTURES : DOCUMENTS);
      if (hit.error) { fail(ref, hit.error); continue; }
      const { path, type, size } = hit.file;
      if (seen.has(path)) { fail(ref, 'This file is listed twice for this auction'); continue; }
      seen.add(path);
      const docKind = picture ? null : fields.documentKind(ref.type) || 'SUPPORTING';
      if (!picture) {
        if (docKind !== 'SUPPORTING' && kinds.has(docKind)) { fail(ref, 'Only one document of this type per auction'); continue; }
        kinds.add(docKind);
        if (docKind === 'AUCTION_NOTICE' && type !== 'application/pdf') { fail(ref, 'The official auction notice must be a PDF'); continue; }
        const owner = documentOwner.get(path);
        if (owner && owner !== r.row) { fail(ref, `This is already the document of row ${owner}. A document belongs to one auction`); continue; }
        documentOwner.set(path, r.row);
      }
      if (picture && isCover(ref) && (covers += 1) > 1) { fail(ref, 'Only one picture can be the cover'); continue; }
      out.files.push({
        kind: picture ? 'image' : 'document', name: ref.name, path, size, order: ref.order ? Number(ref.order) : null,
        cover: picture && isCover(ref), docKind, description: ref.description || null,
      });
    }
    if (out.files.filter((f) => f.kind === 'image').length > fields.MAX_IMAGES) {
      out.problems.push({ field: 'image_files', message: `At most ${fields.MAX_IMAGES} pictures per auction` });
    }
    // display order first, then the order they were written; the cover leads
    out.files.sort((a, b) => Number(b.cover) - Number(a.cover) || (a.order ?? 1000) - (b.order ?? 1000));
  }
  return { byRow, loose: loose.slice(0, 500), zip: files.stats() };
}

module.exports = { readSheets, check, keyOf, SHEETS };
