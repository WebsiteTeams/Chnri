// Workbook → checked property groups. Nothing is written here. A group is one
// Properties row with its units, media and documents: any error in any of them
// holds the whole group back, so a building is never created half complete.
const crypto = require('crypto');
const Property = require('../../models/Property');
const { unitKey } = require('../../models/PropertyUnit');
const input = require('../propertyInput');
const units = require('../unitInput');
const review = require('../propertyVerification');
const { parseTourEmbed } = require('../../utils/embed');
const { HttpError } = require('../../utils/helpers');
const { SHEETS, FORBIDDEN, headingKey, MEDIA_TYPES, DOC_TYPES } = require('./columns');
const { matcher, referenceProblem, baseName, norm: pathNorm } = require('../importArchive/match');

const IMAGE_FILE = /\.(jpe?g|png|webp|gif|avif)$/i;
const DOCUMENT_FILE = /\.(pdf|jpe?g|png|webp)$/i;
const MAX_DOCUMENTS = 40;
// identity numbers have no place in an import
const PAN = /\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/i;
const AADHAAR = /(?<!\d)[2-9]\d{3}[ -]\d{4}[ -]\d{4}(?!\d)|a+dh?a+r\D{0,12}\d{4}[ -]?\d{4}[ -]?\d{4}/i;
const BARE_TWELVE = /(?<!\d)[2-9]\d{11}(?!\d)/;

const structureError = (issues) => Object.assign(
  new HttpError(422, 'This workbook does not match the import template. Download the template and copy your data into it.'),
  { issues }
);

/* ----------------------------------------------------------------- layout */

/** The four data sheets as [{ number, values: { key: text } }]. */
function readLayout(workbook) {
  const problems = [];
  const fail = (sheet, field, message, row = 1) => problems.push({ sheet, row, field, level: 'error', message });
  const byName = new Map([...workbook].map(([name, rows]) => [headingKey(name), rows]));
  const out = {};

  for (const name of byName.keys()) {
    if (name !== 'instructions' && !SHEETS.some((s) => headingKey(s.name) === name) && byName.get(name).length) {
      fail(name, '', `Unknown sheet "${name}". Only Instructions, Properties, Units, Media and Documents are read.`);
    }
  }

  for (const sheet of SHEETS) {
    const rows = byName.get(headingKey(sheet.name));
    if (!rows) { fail(sheet.name, '', `The "${sheet.name}" sheet is missing.`); continue; }
    const [header, ...data] = rows;
    if (!header || header.number !== 1) { fail(sheet.name, '', `Row 1 of "${sheet.name}" must hold the column headings.`); continue; }
    const columns = new Map(sheet.columns.flatMap((c) => [c.header, ...(c.also || [])].map((h) => [headingKey(h), c])));
    const at = [];
    const seen = new Set();
    header.cells.forEach((text, i) => {
      if (!text) return;
      const key = headingKey(text);
      if (FORBIDDEN.includes(key)) return fail(sheet.name, text, `"${text}" cannot be set from a file. The portal decides ownership, verification and publishing. Remove the column.`);
      const column = columns.get(key);
      if (!column) return fail(sheet.name, text, `Unknown column "${text}". Its data would not be saved, so remove it or use a template column.`);
      if (seen.has(column.key)) return fail(sheet.name, text, `The column "${text}" appears twice.`);
      seen.add(column.key);
      at[i] = column;
      return undefined;
    });
    for (const c of sheet.columns) if (c.required && !seen.has(c.key)) fail(sheet.name, c.header, `The required column "${c.header}" is missing.`);
    if (data.length > sheet.maxRows) fail(sheet.name, '', `"${sheet.name}" has ${data.length} rows; the limit is ${sheet.maxRows}.`);

    out[sheet.name] = data.slice(0, sheet.maxRows).map((row) => {
      const values = {};
      row.cells.forEach((value, i) => {
        if (!value) return;
        if (at[i]) values[at[i].key] = value;
        else if (!header.cells[i]) fail(sheet.name, `Column ${i + 1}`, 'There is data under a column with no heading.', row.number);
      });
      return { number: row.number, values };
    }).filter((r) => Object.keys(r.values).length);
  }

  if (!problems.length && !out.Properties.length) fail('Properties', '', 'The Properties sheet has no rows to import.', 2);
  if (problems.length) throw structureError(problems.slice(0, 100));
  return out;
}

/* ------------------------------------------------------------------ cells */

function convert(column, text) {
  if (text === '#ERROR') throw new Error('The cell holds a formula error');
  if (column.choices) {
    const wanted = text.toLowerCase();
    const label = Object.keys(column.choices).find((l) => l.toLowerCase() === wanted);
    if (label) return column.choices[label];
    const direct = Object.values(column.choices).find((v) => String(v).toLowerCase() === wanted) ?? column.aliases?.[wanted];
    if (direct !== undefined) return direct;
    throw new Error(`Use one of: ${Object.keys(column.choices).join(', ')}`);
  }
  if (column.type === 'number') {
    const clean = text.replace(/[,\s]/g, '');
    if (!/^-?\d+(\.\d+)?$/.test(clean)) throw new Error('Enter a number only, without currency signs or words');
    const n = Number(clean);
    if (n < 0 && column.key !== 'floor_no') throw new Error('Cannot be negative');
    return n;
  }
  if (column.type === 'bhk') {
    const m = /^(\d{1,2})\s*(bhk|rk)?$/i.exec(text);
    if (!m || Number(m[1]) > 20) throw new Error('Write the BHK as a number, e.g. 3 or "3 BHK"');
    return Number(m[1]);
  }
  if (column.type === 'date') {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    const local = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text);
    const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : [];
    const date = new Date(Date.UTC(+y, +m - 1, +d));
    if (!y || date.getUTCMonth() !== +m - 1 || date.getUTCDate() !== +d) throw new Error('Enter a real date as YYYY-MM-DD');
    return date.toISOString().slice(0, 10);
  }
  if (column.type === 'list') return text.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  if (column.type === 'parking') {
    const out = {};
    for (const part of text.split(/[,+&]/).map((s) => s.trim()).filter(Boolean)) {
      const m = /^(\d{1,3})\s*(covered|open)$/i.exec(part);
      if (!m) throw new Error('Say which kind of parking, e.g. "2 Covered" or "1 Covered, 1 Open"');
      out[`${m[2].toLowerCase()}_parking`] = Number(m[1]);
    }
    return out;
  }
  return text;
}

/** The typed values of a row; problems are reported through `note`. */
function typedRow(sheet, row, note) {
  const out = {};
  for (const column of sheet.columns) {
    const text = row.values[column.key];
    if (text === undefined) {
      if (column.required) note('error', column.header, `${column.header} is required`);
      continue;
    }
    if (column.type !== 'number' && column.key !== 'url' && column.key !== 'map') {
      const strict = ['owner_name', 'joint_owners', 'reference'].includes(column.key);
      if (PAN.test(text) || AADHAAR.test(text) || (strict && BARE_TWELVE.test(text))) {
        note('error', column.header, 'This looks like an Aadhaar or PAN number. Remove it: identity numbers are not accepted in an import.');
        continue;
      }
    }
    try { out[column.key] = convert(column, text); } catch (e) { note('error', column.header, e.message); }
  }
  return out;
}

/* --------------------------------------------------------------- helpers */

const MAP_HOSTS = ['maps.google.com', 'maps.app.goo.gl'];
const PATH_HOSTS = ['goo.gl', 'google.com', 'www.google.com', 'google.co.in', 'www.google.co.in']; // only their /maps pages

/** Only what the cell literally says: a typed pair, or the link itself. */
function readMap(text) {
  const pair = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (pair) return { latitude: Number(pair[1]), longitude: Number(pair[2]) };
  const url = publicHttps(text);
  if (url && (MAP_HOSTS.includes(url.hostname) || (PATH_HOSTS.includes(url.hostname) && url.pathname.startsWith('/maps')))) {
    return { map_url: url.href };
  }
  throw new Error('Give coordinates as "latitude, longitude" or an https Google Maps link');
}

/** An https address on a public host name. Nothing from a workbook is ever
 *  fetched by the server; this keeps unusable or internal addresses out of
 *  what visitors' browsers are asked to open. */
function publicHttps(text) {
  let url;
  try { url = new URL(String(text).trim()); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!host.includes('.') || host.endsWith('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) return null;
  if (/(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid)$/.test(host)) return null;
  return url;
}

const compact = (o) => {
  const out = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return Object.keys(out).length ? out : undefined;
};

const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const identity = (p) => [p.title, p.property_type, p.purpose, p.city, p.locality, p.location?.door_number, p.location?.survey_number].map(norm).join('|');
const fingerprintOf = (key, p) => `bulk:${crypto.createHash('sha256').update(`${norm(key)}|${identity(p)}`).digest('hex').slice(0, 56)}`;

const headerFor = (sheetName, key) => SHEETS.find((s) => s.name === sheetName).columns.find((c) => c.key === key)?.header || key;
// where a schema's field names come from in the sheet
const PROPERTY_PATH = {
  'location.map_url': 'map', latitude: 'map', longitude: 'map', 'specs.covered_parking': 'parking', 'specs.open_parking': 'parking',
  'owner_info.name': 'owner_name', 'owner_info.ownership_type': 'ownership_type', 'owner_info.joint_owners': 'joint_owners',
};

/* ------------------------------------------------------------ the groups */

function propertyGroup(row, issues) {
  const sheet = SHEETS[0];
  const group = {
    row: row.number, key: row.values.key || '', title: row.values.title || '(no title)',
    errors: 0, warnings: 0, units: [], media: [], documents: [], unitRows: [],
  };
  group.note = (level, field, message, where = 'Properties', at = row.number) => {
    issues.push({ sheet: where, row: at, field, level, message, key: group.key });
    group[level === 'error' ? 'errors' : 'warnings'] += 1;
  };
  const v = typedRow(sheet, row, group.note);
  if (group.key.length > 60) group.note('error', 'Import Property Key', 'Keep the key to 60 characters');
  let map = {};
  if (v.map) { try { map = readMap(v.map); } catch (e) { group.note('error', headerFor('Properties', 'map'), e.message); } }

  const sale = v.purpose === 'sale';
  let price = v.price;
  if (v.purpose && !sale) {
    if (v.rent !== undefined && v.price !== undefined && v.rent !== v.price) {
      group.note('error', 'Monthly Rent', 'Expected Price and Monthly Rent differ. For a rental, fill only Monthly Rent.');
    }
    price = v.rent ?? v.price;
  } else if (sale && v.rent !== undefined) {
    group.note('warning', 'Monthly Rent', 'Monthly Rent applies to rent, lease and PG listings. It will not be saved on a sale listing.');
  }

  if (input.NO_ROOMS.includes(v.property_type)) {
    for (const k of ['bhk', 'bathrooms', 'balconies', 'furnishing']) {
      if (v[k] !== undefined) group.note('warning', headerFor('Properties', k), `${headerFor('Properties', k)} does not apply to this property type and will not be saved.`);
    }
  }

  group.rate = v.rate;
  group.authorizationRef = v.authorization_ref;
  group.data = {
    title: v.title, description: v.description, property_type: v.property_type, purpose: v.purpose,
    availability: v.availability, availability_date: v.availability_date,
    bhk: v.bhk, bathrooms: v.bathrooms, balconies: v.balconies, floor_no: v.floor_no, total_floors: v.total_floors,
    furnishing: v.furnishing, carpet_area: v.carpet_area, facing: v.facing, age_years: v.age_years,
    built_up_area: v.built_up_area, area_unit: v.area_unit, price, price_negotiable: v.negotiable,
    maintenance: v.maintenance, locality: v.locality, city: v.city, state: v.state, pincode: v.pincode,
    latitude: map.latitude, longitude: map.longitude, amenities: v.amenities, rera_number: v.rera_number,
    location: compact({ country: v.country, district: v.district, street: v.street, door_number: v.door_number, survey_number: v.survey_number, landmark: v.landmark, map_url: map.map_url }),
    specs: compact({ total_area: v.total_area, plot_area: v.plot_area, road_width: v.road_width, water: v.water, electricity: v.electricity, ...v.parking }),
    pricing: compact({ advance: v.advance, brokerage: v.brokerage, payment_terms: v.payment_terms, owner_min_price: v.owner_min_price }),
    owner_info: compact({ name: v.owner_name, ownership_type: v.ownership_type, joint_owners: v.joint_owners }),
  };
  if (v.joint_owners && v.ownership_type !== 'joint') group.note('warning', 'Joint Owner Details', 'Ownership Type is not "Joint" although joint owners are listed.');
  return group;
}

function addUnit(group, row, issues) {
  const sheet = SHEETS[1];
  let bad = 0;
  const note = (level, field, message) => { if (level === 'error') bad += 1; group.note(level, field, message, 'Units', row.number); };
  const v = typedRow(sheet, row, note);
  const { parent, rate, ...fields } = v;
  fields.area_unit ||= group.data.area_unit;
  const parsed = units.createUnit.safeParse(fields);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = headerFor('Units', String(issue.path[0]));
      // a missing or unreadable cell has been reported already
      if (!issues.some((i) => i.sheet === 'Units' && i.row === row.number && i.field === field)) note('error', field, issue.message);
    }
  }
  const data = units.toUnit(parsed.success ? parsed.data : fields);
  if (parsed.success) {
    for (const problem of units.unitProblems(data, group.data.purpose)) note('error', headerFor('Units', problem.field), problem.message);
    if (group.data.area_unit && data.areaUnit !== group.data.area_unit) note('warning', 'Area Unit', 'This unit uses a different area unit from its building.');
    if (group.data.total_floors != null && data.floorNo > group.data.total_floors) note('warning', 'Floor Number', "The floor is above the building's Total Floors.");
    const amount = group.data.purpose === 'sale' ? data.price : null;
    if (rate && amount && Math.abs(amount / data.builtUpArea - rate) / rate > 0.02) {
      note('warning', 'Price per Sq.ft', 'This does not match price ÷ area. The portal calculates the rate itself; the typed figure is not saved.');
    }
    if (data.price !== undefined && data.price !== null && group.data.purpose !== 'sale') note('warning', 'Expected Price', 'Saved with the unit, but a rental listing shows the monthly rent.');
  }
  const number = row.values.unit_number || '';
  const key = unitKey(number);
  const twin = key && group.unitRows.find((u) => u.key === key);
  if (twin) note('error', 'Unit Number', `Unit "${number}" is already on row ${twin.row} for this building.`);
  group.unitRows.push({ key, row: row.number, number, ok: bad === 0, data, input: parsed.success ? parsed.data : null });
}

function addMedia(group, row) {
  const sheet = SHEETS[2];
  const note = (level, field, message) => group.note(level, field, message, 'Media', row.number);
  const v = typedRow(sheet, row, note);
  const type = v.media_type;
  if (!type) return;
  let unit = null;
  if (v.unit_number) {
    unit = group.unitRows.find((u) => u.key === unitKey(v.unit_number));
    if (!unit) return note('error', 'Unit Number', `The building has no unit "${v.unit_number}" on the Units sheet.`);
  }
  if (type.unitOnly && !unit) return note('error', 'Unit Number', 'A Unit Image needs a Unit Number.');
  if (type.kind !== 'image') {
    if (unit) return note('error', 'Unit Number', 'Videos and 360 views belong to the building, not to a unit.');
    if (!v.url) return note('error', 'URL', 'Give the https link of the video or 360 view.');
    if (v.file_name) note('warning', 'File Name', 'Video files are not uploaded; only the link is saved.');
    if (group.media.some((m) => m.kind === type.kind)) return note('error', 'Media Type', 'Only one video and one 360 view per building.');
    const url = publicHttps(v.url);
    if (!url || url.href.length > 600) return note('error', 'URL', 'Use a public https address.');
    if (type.kind === 'tour' && !parseTourEmbed(url.href)) return note('error', 'URL', 'That 360 view provider is not supported.');
    if (v.caption) note('warning', 'Caption', 'Captions are saved for pictures only.');
    return group.media.push({ kind: type.kind, url: url.href });
  }
  if (v.url) return note('error', 'URL', 'Picture links are not downloaded. Remove the URL, give a File Name and put the file in the ZIP.');
  if (!v.file_name) return note('error', 'File Name', 'Give the file name of the picture inside the ZIP.');
  if (referenceProblem(v.file_name) || !IMAGE_FILE.test(v.file_name)) {
    return note('error', 'File Name', referenceProblem(v.file_name) || 'Give a file name ending in .jpg, .png, .webp, .gif or .avif');
  }
  if (v.order !== undefined && !(Number.isInteger(v.order) && v.order >= 1 && v.order <= 999)) return note('error', 'Display Order', 'Use a whole number from 1');
  const cover = v.is_cover ?? (!!type.cover && !unit && !group.media.some((m) => m.cover));
  if (cover && unit) return note('error', 'Is Cover Image', 'The cover picture belongs to the building, not to a unit.');
  if (v.is_cover && group.media.some((m) => m.coverAsked)) return note('error', 'Is Cover Image', 'Only one picture can be the cover.');
  if (v.is_cover) for (const m of group.media) m.cover = false; // what is asked for wins over the media type
  if ((v.caption || '').length > 160) return note('error', 'Caption', 'Keep captions to 160 characters.');
  if (group.media.some((m) => m.kind === 'image' && m.unitKey === (unit?.key || null) && norm(m.fileName) === norm(v.file_name))) {
    return note('error', 'File Name', 'This file is listed twice for the same place.');
  }
  const sameTarget = group.media.filter((m) => m.kind === 'image' && m.unitKey === (unit?.key || null)).length;
  if (sameTarget >= (unit ? 20 : input.MAX_IMAGES)) return note('error', 'File Name', `Too many pictures (the limit is ${unit ? 20 : input.MAX_IMAGES}).`);
  if (type.cover && v.is_cover === undefined && !cover && !unit) note('warning', 'Media Type', 'Only one picture becomes the cover.');
  return group.media.push({
    kind: 'image', fileName: v.file_name, category: type.category, caption: v.caption, label: row.values.media_type,
    cover, coverAsked: !!v.is_cover, order: v.order, row: row.number, unitKey: unit?.key || null, unitNumber: unit?.number,
  });
}

function addDocument(group, row) {
  const sheet = SHEETS[3];
  const note = (level, field, message) => group.note(level, field, message, 'Documents', row.number);
  const v = typedRow(sheet, row, note);
  if (!v.document_type || !v.file_name) return;
  v.reference ||= baseName(v.file_name.replace(/\\/g, '/'));
  if (/:\/\/|^www\./i.test(v.reference) || /:\/\//.test(v.file_name)) return note('error', 'File Name', 'Do not put document links in the file. Give a file name and put the document in the ZIP.');
  if (v.reference.length > 120) return note('error', 'Document Reference', 'Keep the reference to 120 characters.');
  if (referenceProblem(v.file_name) || !DOCUMENT_FILE.test(v.file_name)) {
    return note('error', 'File Name', referenceProblem(v.file_name) || 'Give a file name ending in .pdf, .jpg, .png or .webp');
  }
  if ((v.description || '').length > 300) return note('error', 'Document Description', 'Keep descriptions to 300 characters.');
  if (group.documents.some((d) => pathNorm(d.fileName) === pathNorm(v.file_name))) return note('error', 'File Name', `"${v.file_name}" is listed twice for this property.`);
  if (group.documents.some((d) => norm(d.reference) === norm(v.reference))) return note('error', 'Document Reference', 'This reference is used twice for this building.');
  if (group.documents.length >= MAX_DOCUMENTS) return note('error', 'Document Reference', `A listing holds at most ${MAX_DOCUMENTS} documents.`);
  return group.documents.push({
    type: v.document_type, label: row.values.document_type, reference: v.reference, fileName: v.file_name, description: v.description, row: row.number,
  });
}

/** Fills what the listing needs from its units, checks the whole listing with
 *  the same rules as the posting form, and cross-checks the references. */
function finishGroup(group, issues) {
  const d = group.data;
  const good = group.unitRows.filter((u) => u.ok);
  if (group.unitRows.length) {
    if (d.price === undefined) {
      const values = good.map((u) => (d.purpose === 'sale' ? u.data.price : u.data.rent)).filter((n) => n > 0);
      if (values.length) {
        d.price = Math.round(Math.min(...values));
        group.note('warning', d.purpose === 'sale' ? 'Expected Price' : 'Monthly Rent', 'Left empty: the building is listed with the lowest unit amount.');
      }
    }
    if (!d.built_up_area && !d.specs?.total_area && !d.specs?.plot_area) {
      const areas = good.filter((u) => u.data.areaUnit === d.area_unit).map((u) => u.data.builtUpArea);
      if (areas.length) {
        d.built_up_area = Math.round(Math.min(...areas));
        group.note('warning', 'Built-up Area', 'Left empty: the building is listed with the smallest unit area.');
      }
    }
  }

  const amountColumn = d.purpose && d.purpose !== 'sale' ? 'Monthly Rent' : 'Expected Price';
  const unreadable = issues.some((i) => i.sheet === 'Properties' && i.row === group.row && i.field === amountColumn && i.level === 'error');
  if (d.price === undefined && !unreadable) group.note('error', amountColumn, `${amountColumn} is required`);

  const parsed = input.createInput.safeParse(JSON.parse(JSON.stringify(d)));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const path = issue.path.join('.');
      if (path === 'price' && d.price === undefined) continue; // reported above
      const field = headerFor('Properties', PROPERTY_PATH[path] || String(issue.path.at(-1)));
      if (!issues.some((i) => i.sheet === 'Properties' && i.row === group.row && i.field === field && i.level === 'error')) {
        group.note('error', field, issue.message);
      }
    }
  } else if (group.rate && d.purpose === 'sale' && d.built_up_area && Math.abs(d.price / d.built_up_area - group.rate) / group.rate > 0.02) {
    group.note('warning', 'Price per Sq.ft', 'This does not match price ÷ built-up area. The portal calculates the rate itself; the typed figure is not saved.');
  }

  if (group.authorizationRef && !group.documents.some((doc) => doc.type === 'authorisation_letter' && norm(doc.reference) === norm(group.authorizationRef))) {
    group.note('error', 'Authorization Letter Reference', 'No Authorization Letter with this Document Reference is on the Documents sheet.');
  }
  const named = new Set(group.documents.map((doc) => doc.type));
  const missing = review.requiredDocsFor({ purpose: d.purpose }).filter((t) => !named.has(t));
  if (missing.length) group.note('warning', 'Required documents', `Approval will also need: ${missing.map((t) => review.DOC_LABEL[t]).join(', ')}. You can upload them later.`, 'Documents', null);
  if (!group.media.some((m) => m.kind === 'image' && !m.unitKey)) group.note('warning', 'Pictures', 'No building pictures are listed. You can add them later.', 'Media', null);
}

/** Listings this account already has that a group would repeat. */
async function findExisting(userId, groups) {
  const candidates = groups.filter((g) => g.fingerprint);
  if (!candidates.length) return;
  const rows = await Property.find({
    user: userId,
    $or: [
      { submissionKey: { $in: candidates.map((g) => g.fingerprint) } },
      { city: { $in: [...new Set(candidates.map((g) => g.data.city))] } },
    ],
  }).collation({ locale: 'en', strength: 2 })
    .select('title propertyType purpose city locality location.doorNumber location.surveyNumber submissionKey importSource status').lean();
  const usable = rows.filter((p) => p.importSource?.complete !== false); // an unfinished import is not a listing yet
  for (const g of candidates) {
    const mine = identity(g.data);
    const hit = usable.find((p) => p.submissionKey === g.fingerprint || identity({
      title: p.title, property_type: p.propertyType, purpose: p.purpose, city: p.city, locality: p.locality,
      location: { door_number: p.location?.doorNumber, survey_number: p.location?.surveyNumber },
    }) === mine);
    if (hit) g.existing = { id: String(hit._id), title: hit.title, status: hit.status };
  }
}

/** Every named file is looked up in the ZIP; a group with one that cannot be used is held back. */
function matchFiles(groups, manifest) {
  const files = matcher(manifest, groups.map((g) => g.key));
  const owners = new Map(); // zip path → the first group and row that used it
  for (const g of groups) {
    g.files = [];
    const wanted = [
      ...g.media.filter((m) => m.kind === 'image').map((m) => ({ item: m, sheet: 'Media', folder: 'media' })),
      ...g.documents.map((d) => ({ item: d, sheet: 'Documents', folder: 'documents' })),
    ];
    const taken = new Set();
    for (const { item, sheet, folder } of wanted) {
      const allowed = folder === 'documents' ? ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] : undefined;
      let { file, error } = files.resolve(folder, item.fileName, g.key, allowed);
      if (file) {
        const place = `${item.unitKey || ''}|${file.path}`;
        const owner = owners.get(file.path);
        if (taken.has(place)) error = `"${item.fileName}" is listed twice for the same place`;
        else if (owner && owner.group !== g) {
          if (folder === 'documents') error = `"${item.fileName}" is already the document of "${owner.group.key}" (row ${owner.row}). A document belongs to one property`;
          else g.note('warning', 'File Name', `"${item.fileName}" is also used by "${owner.group.key}".`, sheet, item.row);
        }
        taken.add(place);
        if (!owner) owners.set(file.path, { group: g, row: item.row });
      }
      if (error) g.note('error', 'File Name', error, sheet, item.row);
      else item.path = file.path;
      g.files.push({
        kind: folder === 'media' ? 'image' : 'document', sheet, row: item.row, name: item.fileName, path: file?.path || null, size: file?.size ?? null,
        label: item.label, unit: item.unitNumber || null, order: item.order ?? null, cover: !!item.cover, ok: !error, error: error || null,
      });
    }
  }
  return files.stats();
}

const bhkMix = (list) => {
  const count = new Map();
  for (const u of list) if (u.data.bhk !== undefined) count.set(u.data.bhk, (count.get(u.data.bhk) || 0) + 1);
  return [...count].sort((a, b) => a[0] - b[0]).map(([bhk, n]) => ({ bhk, count: n }));
};

/** Map(sheet → rows), the ZIP's files → { preview, issues, totals, payload, zip }. */
async function analyse(workbook, userId, manifest = []) {
  const sheets = readLayout(workbook);
  const issues = [];
  const groups = sheets.Properties.map((row) => propertyGroup(row, issues));

  const byKey = new Map();
  for (const g of groups) {
    if (!g.key) continue;
    const k = norm(g.key);
    const first = byKey.get(k);
    if (!first) { byKey.set(k, g); continue; }
    g.note('error', 'Import Property Key', `The key "${g.key}" is already used on row ${first.row}.`);
    if (!first.repeated) { first.repeated = true; first.note('error', 'Import Property Key', `The key "${first.key}" is used again on row ${g.row}.`); }
  }

  let orphans = 0;
  const attach = (sheetName, add) => {
    for (const row of sheets[sheetName]) {
      const group = byKey.get(norm(row.values.parent));
      if (group) { add(group, row, issues); continue; }
      orphans += sheetName === 'Units' ? 1 : 0;
      issues.push({
        sheet: sheetName, row: row.number, field: 'Parent Property Key', level: 'error',
        message: row.values.parent ? `No property on the Properties sheet has the key "${row.values.parent}".` : 'Parent Property Key is required',
      });
    }
  };
  attach('Units', (g, row) => {
    if (g.data.property_type && !units.UNIT_PARENT_TYPES.includes(g.data.property_type)) {
      g.note('error', 'Parent Property Key', 'Units can only be added to a property of type Apartment.', 'Units', row.number);
    }
    addUnit(g, row, issues);
  });
  attach('Media', addMedia);
  attach('Documents', addDocument);
  const zipStats = matchFiles(groups, manifest);

  const seen = new Map();
  for (const g of groups) {
    finishGroup(g, issues);
    if (!g.data.title || !g.data.city) continue;
    const mine = identity(g.data);
    if (seen.has(mine)) g.note('error', 'Property Title', `This repeats the property on row ${seen.get(mine)}. Add flats on the Units sheet instead of repeating the building.`);
    else seen.set(mine, g.row);
    if (!g.errors) g.fingerprint = fingerprintOf(g.key, g.data);
  }
  await findExisting(userId, groups);

  const preview = groups.map((g) => {
    const status = g.errors ? 'invalid' : g.existing ? 'duplicate' : 'valid';
    if (status === 'duplicate') {
      issues.push({ sheet: 'Properties', row: g.row, field: 'Property Title', level: 'warning', key: g.key, message: 'You already have this listing. It will be skipped and the existing listing is left unchanged.' });
      g.warnings += 1;
    }
    return {
      key: g.key, row: g.row, title: g.title, status, errors: g.errors, warnings: g.warnings,
      property_type: g.data.property_type || null, purpose: g.data.purpose || null, city: g.data.city || null, locality: g.data.locality || null,
      price: g.data.price ?? null, media: g.media.length, documents: g.documents.length, existing: g.existing || null, files: g.files,
      bhk_mix: bhkMix(g.unitRows),
      units: g.unitRows.map((u) => ({
        row: u.row, unit_number: u.number, bhk: u.data.bhk ?? null, area: u.data.builtUpArea ?? null, area_unit: u.data.areaUnit ?? null,
        floor_no: u.data.floorNo ?? null, price: u.data.price ?? null, rent: u.data.rent ?? null,
        availability: u.data.availability || 'available', ok: u.ok,
      })),
    };
  });

  const payload = groups.filter((g, i) => preview[i].status === 'valid').map((g) => ({
    key: g.key, row: g.row, title: g.title, fingerprint: g.fingerprint,
    property: JSON.parse(JSON.stringify(g.data)),
    units: g.unitRows.map((u) => u.input),
    media: g.media, documents: g.documents,
  }));

  const count = (status) => preview.filter((p) => p.status === status).length;
  const totals = {
    properties: preview.length,
    buildings: preview.filter((p) => p.units.length).length,
    units: sheets.Units.length,
    media: sheets.Media.length,
    documents: sheets.Documents.length,
    valid_properties: payload.length,
    valid_units: payload.reduce((n, g) => n + g.units.length, 0),
    invalid_properties: count('invalid'),
    duplicate_properties: count('duplicate'),
    orphan_units: orphans,
    errors: issues.filter((i) => i.level === 'error').length,
    warnings: issues.filter((i) => i.level === 'warning').length,
  };
  const order = ['Properties', 'Units', 'Media', 'Documents'];
  issues.sort((a, b) => order.indexOf(a.sheet) - order.indexOf(b.sheet) || (a.row || 0) - (b.row || 0));
  return { preview, issues: issues.slice(0, 3000), totals, payload, zip: zipStats, mediaTypes: MEDIA_TYPES, documentTypes: DOC_TYPES };
}

module.exports = { analyse, readLayout, publicHttps, readMap };
