// The bulk import contract for bank auction listings: every column, what it
// means, how a cell is read and where it is stored. The template, the column
// mapping, the row checks and the documentation all come from this one list.
// Values are stored through the same schema as a listing typed in by hand
// (services/bankAuction/input.js), so an import can never accept what the form
// would refuse.
const { POSSESSION } = require('../../models/BankAuction');
const input = require('../bankAuction/input');
const { FORMULA, isNumberLike } = require('../../utils/csv');
const { referenceProblem, norm: pathNorm } = require('../importArchive/match');

const TYPES_BY_CATEGORY = {
  RESIDENTIAL: ['Apartment', 'Independent house', 'Villa', 'Plot with house', 'Row house'],
  COMMERCIAL: ['Shop', 'Office', 'Showroom', 'Commercial building', 'Hotel'],
  INDUSTRIAL: ['Factory', 'Warehouse', 'Industrial shed', 'Industrial plot'],
  LAND: ['Residential plot', 'Commercial plot', 'Layout', 'Vacant land'],
  AGRICULTURAL: ['Agricultural land', 'Farm house', 'Plantation', 'Orchard'],
};
const CATEGORY_LABEL = { RESIDENTIAL: 'Residential', COMMERCIAL: 'Commercial', INDUSTRIAL: 'Industrial', LAND: 'Land', AGRICULTURAL: 'Agricultural' };
const PROPERTY_TYPES = Object.values(TYPES_BY_CATEGORY).flat();

const squash = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// "Flat" and "House" are what people type; the stored type is one of the listing form's own
const TYPE_ALIASES = {
  flat: 'Apartment', 'residential flat': 'Apartment', 'residential apartment': 'Apartment', house: 'Independent house', 'residential house': 'Independent house',
  bungalow: 'Independent house', plot: 'Residential plot', 'residential land': 'Residential plot', land: 'Vacant land', 'open plot': 'Residential plot',
  godown: 'Warehouse', 'industrial building': 'Factory', 'agricultural': 'Agricultural land', 'agriculture land': 'Agricultural land', farm: 'Farm house', 'farmhouse': 'Farm house',
  'commercial property': 'Commercial building', 'commercial space': 'Commercial building', 'office space': 'Office', 'shop cum office': 'Shop',
};
const TYPE_LOOKUP = new Map();
for (const [category, types] of Object.entries(TYPES_BY_CATEGORY)) for (const t of types) TYPE_LOOKUP.set(squash(t), { category, type: t });
for (const [alias, type] of Object.entries(TYPE_ALIASES)) TYPE_LOOKUP.set(squash(alias), { ...TYPE_LOOKUP.get(squash(type)) });
// a bare category is accepted too ("Residential"); it is stored as that kind of property
const CATEGORY_DEFAULT_TYPE = { RESIDENTIAL: 'Residential property', COMMERCIAL: 'Commercial building', INDUSTRIAL: 'Industrial building', LAND: 'Vacant land', AGRICULTURAL: 'Agricultural land' };
for (const [category, label] of Object.entries(CATEGORY_LABEL)) if (!TYPE_LOOKUP.has(squash(label))) TYPE_LOOKUP.set(squash(label), { category, type: CATEGORY_DEFAULT_TYPE[category] });

const POSSESSION_LABELS = { Physical: 'PHYSICAL', Symbolic: 'SYMBOLIC', Constructive: 'CONSTRUCTIVE', 'Not specified': 'NOT_SPECIFIED' };
const AREA_UNITS = { 'sq.ft': 'sqft', 'sq.yd': 'sqyd', 'sq.m': 'sqm', cent: 'cent', acre: 'acre', hectare: 'hectare' };
const AREA_UNIT_ALIASES = {
  sqft: 'sqft', 'sq ft': 'sqft', 'square feet': 'sqft', 'square foot': 'sqft', sqyd: 'sqyd', 'sq yd': 'sqyd', 'square yards': 'sqyd',
  sqm: 'sqm', 'sq m': 'sqm', 'square metres': 'sqm', 'square meters': 'sqm', cent: 'cent', cents: 'cent', acre: 'acre', acres: 'acre', hectare: 'hectare', hectares: 'hectare', ha: 'hectare',
};
const AUCTION_TYPES = { 'E-auction': 'E_AUCTION', 'Public auction': 'PUBLIC_AUCTION' };

class Problem extends Error {}
const fail = (message) => { throw new Problem(message); };

/* ------------------------------------------------------------ cell readers */

const text = (max, min = 0) => (v) => {
  if (v.length > max) fail(`Too long: at most ${max} characters (this has ${v.length})`);
  if (v.length < min) fail(`Enter at least ${min} characters`);
  return v;
};

function money(v) {
  let s = v.replace(/[₹,\s]/g, '').replace(/^(rs\.?|inr)/i, '');
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(s)) s = String(Number(s));
  if (!/^\d+(\.\d{1,2})?$/.test(s)) fail('Enter the amount in rupees as a number, such as 5000000');
  const n = Number(s);
  if (!(n > 0)) fail('The amount must be more than zero');
  if (n > 1e13) fail('That amount is too large');
  return n;
}

const decimal = (min, max, label) => (v) => {
  const s = v.replace(/,/g, '').trim();
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) fail(`${label} must be a number`);
  const n = Number(s);
  if (n < min || n > max) fail(`${label} must be between ${min} and ${max}`);
  return n;
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function date(v) {
  let y; let m; let d;
  let hit;
  if ((hit = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/))) [, y, m, d] = hit;
  else if ((hit = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [, d, m, y] = hit; // day first, as in India
  else if ((hit = v.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})[ ,-]+(\d{4})$/))) {
    [, d, , y] = hit; m = MONTHS.indexOf(hit[2].slice(0, 3).toLowerCase()) + 1;
    if (m < 1) fail('Use a date such as 2027-02-10 or 10/02/2027');
  } else fail('Use a date such as 2027-02-10 or 10/02/2027');
  [y, m, d] = [Number(y), Number(m), Number(d)];
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) fail('That is not a real calendar date');
  if (y < 2000 || y > 2100) fail('The year must be between 2000 and 2100');
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function time(v) {
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) fail('Enter the time as text such as 11:00 (format the column as Text in Excel)');
  if (/^0?\.\d+$/.test(v)) { // Excel stores 11:00 as the fraction 0.458333
    const minutes = Math.round(Number(v) * 1440);
    return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  }
  const hit = v.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/);
  if (!hit) fail('Use a time such as 11:00 or 2:30 PM');
  let h = Number(hit[1]); const mi = Number(hit[2]);
  if (hit[3]) {
    if (h < 1 || h > 12) fail('Use a time such as 11:00 or 2:30 PM');
    h = (h % 12) + (hit[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  if (h > 23 || mi > 59) fail('That is not a real time of day');
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

const choice = (map, label, aliases = {}) => (v) => {
  const k = squash(v);
  const exact = Object.entries(map).find(([name]) => squash(name) === k);
  if (exact) return exact[1];
  if (aliases[k]) return aliases[k];
  return fail(`${label} must be one of: ${Object.keys(map).join(', ')}`);
};

function propertyType(v) {
  const found = TYPE_LOOKUP.get(squash(v));
  if (!found) fail(`Property type not recognised. Use a category (${Object.values(CATEGORY_LABEL).join(', ')}) or a type such as ${['Apartment', 'Shop', 'Warehouse', 'Residential plot', 'Agricultural land'].join(', ')}`);
  return found;
}

function officialUrl(v) {
  if (/\s/.test(v)) fail('The address must not contain spaces');
  const problem = input.officialUrlProblem(v);
  if (problem) fail(problem);
  if (v.length > 600) fail('Too long: at most 600 characters');
  return v;
}

function urlList(v) {
  const parts = v.split(/[\s,;|]+/).filter(Boolean);
  if (parts.length > 5) fail('At most 5 document links');
  return parts.map((u) => {
    if (u.length > 600) fail('A document link is too long (600 characters at most)');
    const problem = input.officialUrlProblem(u);
    if (problem) fail(`"${u.slice(0, 60)}": ${problem.replace('the auction website', 'the document')}`);
    return u;
  });
}

const MAX_IMAGES = 10;
function imageUrls(v) {
  const parts = v.split(/[\s,;|]+/).filter(Boolean);
  if (parts.length > MAX_IMAGES) fail(`At most ${MAX_IMAGES} image links`);
  return parts.map((u) => {
    if (u.length > 500) fail('An image link is too long (500 characters at most)');
    const problem = input.officialUrlProblem(u);
    if (problem) fail(`"${u.slice(0, 60)}": ${problem.replace('the auction website', 'the image')}`);
    return u;
  });
}

const IMAGE_NAME = /^[^:*?"<>|\u0000-\u001f]{1,120}\.(jpe?g|png|webp)$/i; // a name, or a path inside the ZIP's media folder
function imageFiles(v) {
  // file names are separated by ; , or a new line (a name may contain spaces)
  const parts = v.split(/[;,\n|]+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length > MAX_IMAGES) fail(`At most ${MAX_IMAGES} image files`);
  const seen = new Set();
  for (const name of parts) {
    if (!IMAGE_NAME.test(name) || referenceProblem(name)) fail(`"${name.slice(0, 40)}" is not a file name ending in .jpg, .jpeg, .png or .webp`);
    if (seen.has(name.toLowerCase())) fail(`"${name}" is listed twice`);
    seen.add(name.toLowerCase());
  }
  return parts;
}

// the listing's document kinds, and the words people use for them
const DOCUMENT_KINDS = {
  'Auction notice': 'AUCTION_NOTICE', 'Sale notice': 'SALE_NOTICE', 'Authorization letter': 'AUTHORIZATION_LETTER',
  'Identity proof': 'IDENTITY_PROOF', Supporting: 'SUPPORTING', Location: 'LOCATION', Inspection: 'INSPECTION',
};
const DOCUMENT_KIND_ALIASES = {
  'authorisation letter': 'AUTHORIZATION_LETTER', 'supporting document': 'SUPPORTING', 'title deed': 'SUPPORTING', approval: 'SUPPORTING', other: 'SUPPORTING',
};
const DOCUMENT_KIND_LABELS = Object.keys(DOCUMENT_KINDS);
function documentKind(value) {
  const k = squash(value);
  return Object.entries(DOCUMENT_KINDS).find(([label, kind]) => squash(label) === k || squash(kind) === k)?.[1] || DOCUMENT_KIND_ALIASES[k] || null;
}

/** "Auction notice: notice.pdf; plan.pdf" → [{ type, name }]; no type means a supporting document. */
const documentFileList = (v) => String(v || '').split(/[;\n|]+/).map((s) => s.trim()).filter(Boolean).map((part) => {
  const at = part.indexOf(':');
  return at < 0 ? { type: 'Supporting', name: part } : { type: part.slice(0, at).trim(), name: part.slice(at + 1).trim() };
});

function documentFiles(v) {
  const list = documentFileList(v);
  if (list.length > 10) fail('At most 10 document files');
  const seen = new Set();
  for (const d of list) {
    if (!documentKind(d.type)) fail(`"${d.type.slice(0, 40)}" is not a document type. Use: ${DOCUMENT_KIND_LABELS.join(', ')}`);
    if (d.name.length > 120 || referenceProblem(d.name) || !/\.(pdf|jpe?g|png|webp)$/i.test(d.name)) fail(`"${d.name.slice(0, 40)}" is not a file name ending in .pdf, .jpg, .png or .webp`);
    if (seen.has(pathNorm(d.name))) fail(`"${d.name}" is listed twice`);
    seen.add(pathNorm(d.name));
  }
  return list;
}

const pincode = (v) => {
  const s = v.replace(/\.0$/, '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(s)) fail('PIN code has 6 digits');
  return s;
};

const email = (v) => {
  if (v.length > 160 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(v)) fail('Enter a valid email address');
  return v.toLowerCase();
};

const phone = (v) => {
  const s = v.replace(/[\s().-]/g, '');
  if (!/^\+?\d{7,15}$/.test(s)) fail('Enter a valid phone number (7 to 15 digits)');
  return s;
};

/* ------------------------------------------------------------------ fields */
// type: how a leading = + - @ is judged. 'number' and 'phone' may start with a sign.
const f = (key, header, o) => ({ key, header, ...o });

const FIELDS = [
  f('bank_name', 'Bank Name', { required: true, read: text(160), example: 'State Bank of India', aliases: ['bank', 'name of bank', 'secured creditor bank'], help: 'The bank holding the auction' }),
  f('bank_branch', 'Bank Branch', { required: true, read: text(160), example: 'Adyar Branch', aliases: ['branch', 'branch name'], help: 'Branch conducting the auction' }),
  f('notice_number', 'Auction Notice Number', { required: true, read: text(120), example: 'SBI/ADYAR/2027/045', aliases: ['notice number', 'notice no', 'auction reference number', 'reference number', 'auction notice no'], help: 'From the bank\'s notice. With the bank name it identifies the auction, so it is also used to catch duplicates' }),
  f('title', 'Property Title', { required: true, read: text(200, 8), example: '3 BHK flat in Adyar, Chennai', aliases: ['title', 'property name'], help: 'At least 8 characters' }),
  f('property_type', 'Property Type', {
    required: true, read: propertyType, example: 'Apartment', aliases: ['type', 'property category', 'category'],
    choices: [...Object.values(CATEGORY_LABEL), ...PROPERTY_TYPES], help: 'A category or a specific type; common words such as Flat, House or Plot are understood',
  }),
  f('address', 'Property Address', { required: true, read: text(500), example: '12 Main Road, Adyar, Chennai', aliases: ['address', 'full address', 'property full address'], help: 'The full address as in the notice' }),
  f('state', 'State', { required: true, read: text(80), example: 'Tamil Nadu' }),
  f('district', 'District', { required: true, read: text(80), example: 'Chennai' }),
  f('city', 'City', { required: true, read: text(80), example: 'Chennai', aliases: ['town'] }),
  f('reserve_price', 'Reserve Price', { required: true, kind: 'number', read: money, example: '5000000', aliases: ['reserve price rs', 'reserve price inr', 'reserve'], help: 'In rupees, digits only (commas and ₹ are ignored)' }),
  f('emd_amount', 'EMD Amount', { required: true, kind: 'number', read: money, example: '500000', aliases: ['emd', 'earnest money deposit'], help: 'In rupees; cannot be more than the reserve price' }),
  f('auction_date', 'Auction Date', { required: true, read: date, example: '2027-02-10', aliases: ['date of auction', 'auction on'], help: 'YYYY-MM-DD or DD/MM/YYYY' }),
  f('auction_time', 'Auction Time', { required: true, read: time, example: '11:00', aliases: ['time of auction'], help: '24-hour such as 11:00, or 2:30 PM. Format the column as Text in Excel' }),
  f('possession', 'Possession Status', { required: true, read: choice(POSSESSION_LABELS, 'Possession status'), choices: Object.keys(POSSESSION_LABELS), example: 'Symbolic', aliases: ['possession', 'possession type'] }),
  f('official_url', 'Official Auction URL', { required: true, read: officialUrl, example: 'https://auction.example.org/lot/45', aliases: ['auction url', 'official url', 'auction link', 'e auction url'], help: 'The bank\'s or its e-auction platform\'s own web address (https://)' }),
  f('description', 'Property Description', { required: true, read: text(5000), example: 'Second floor flat, 1100 sq ft, with covered parking.', aliases: ['description', 'details'] }),

  f('pincode', 'PIN Code', { read: pincode, example: '600020', aliases: ['pin', 'pincode', 'postal code', 'zip'] }),
  f('area', 'Property Area', { kind: 'number', read: decimal(0.01, 1e9, 'Area'), example: '1100', aliases: ['area', 'land area'], help: 'Needs an area unit' }),
  f('area_unit', 'Area Unit', { read: choice(AREA_UNITS, 'Area unit', AREA_UNIT_ALIASES), choices: Object.keys(AREA_UNITS), example: 'sq.ft', aliases: ['unit', 'unit of area'], help: 'Defaults to sq.ft when an area is given' }),
  f('latitude', 'Latitude', { kind: 'number', read: decimal(-90, 90, 'Latitude'), example: '13.0067', help: 'Give both latitude and longitude, or neither' }),
  f('longitude', 'Longitude', { kind: 'number', read: decimal(-180, 180, 'Longitude'), example: '80.2572' }),
  f('contact_person', 'Contact Person', { read: text(120), example: 'Mr Raman', aliases: ['contact name'], help: 'Kept private to RNI reviewers' }),
  f('contact_number', 'Contact Number', { kind: 'phone', read: phone, example: '9876543210', aliases: ['contact phone', 'contact mobile', 'phone'], help: 'Kept private to RNI reviewers' }),
  f('contact_email', 'Contact Email', { read: email, example: 'contact@bank.example', aliases: ['contact mail'], help: 'Kept private to RNI reviewers' }),
  f('inspection_date', 'Inspection Date', { read: date, example: '2027-02-05', help: 'YYYY-MM-DD or DD/MM/YYYY' }),
  f('inspection_time', 'Inspection Time', { read: time, example: '10:30' }),
  f('document_urls', 'Document URLs', { read: urlList, example: 'https://bank.example/notice.pdf', aliases: ['documents', 'document links', 'document url'], help: 'Up to 5 links separated by spaces or commas. They are recorded for the reviewer; nothing is downloaded' }),
  f('image_urls', 'Image URLs', { read: imageUrls, example: 'https://images.example.org/flat-front.jpg', aliases: ['images', 'image links', 'photo urls', 'photos'], help: `Up to ${MAX_IMAGES} web links to photos, separated by spaces or commas. They are shown as given, after approval` }),
  f('image_files', 'Image Files', { read: imageFiles, example: 'flat-front.jpg; flat-hall.jpg', aliases: ['image file names', 'photo files', 'photo file names', 'pictures'], help: `Up to ${MAX_IMAGES} picture file names (.jpg .png .webp) separated by ; . The files go in the media folder of the ZIP` }),
  f('document_files', 'Document Files', { read: documentFiles, example: '', aliases: ['document file names', 'document file'], help: `File names in the ZIP's documents folder, as "Type: file.pdf" separated by ; . Types: ${DOCUMENT_KIND_LABELS.join(', ')}. Kept private` }),
  f('auction_key', 'Auction Key', { read: text(60), example: '', aliases: ['key', 'import auction key'], help: 'Your own reference for the Media and Documents sheets. The notice number is used when this is empty' }),
  f('notes', 'Additional Notes', { read: text(1000), example: '', aliases: ['notes', 'remarks'] }),
  f('auction_type', 'Auction Type', { read: choice(AUCTION_TYPES, 'Auction type', { 'e auction': 'E_AUCTION', eauction: 'E_AUCTION', online: 'E_AUCTION', public: 'PUBLIC_AUCTION' }), choices: Object.keys(AUCTION_TYPES), example: 'E-auction', help: 'Optional. The reviewer may ask for it' }),
  f('auction_platform', 'Auction Platform', { read: text(160), example: 'IBAPI e-auction portal', aliases: ['platform', 'e auction platform'], help: 'Optional' }),
];
const FIELD = Object.fromEntries(FIELDS.map((x) => [x.key, x]));
const REQUIRED = FIELDS.filter((x) => x.required);

const EXAMPLE_ROW = Object.fromEntries(FIELDS.map((x) => [x.key, x.example || '']));
const EXAMPLE_MARK = 'EXAMPLE-DELETE-THIS-ROW';

/* ------------------------------------------------------------ the checking */

const clean = (v) => String(v ?? '')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
  .replace(/\r\n?/g, '\n').trim();

/** Fields as { group.field → key }, for turning a schema complaint back into a column. */
const PATH_TO_KEY = {
  'bank.name': 'bank_name', 'bank.branchName': 'bank_branch', 'auction.referenceNumber': 'notice_number', 'property.title': 'title',
  'property.type': 'property_type', 'property.category': 'property_type', 'property.fullAddress': 'address', 'property.state': 'state',
  'property.district': 'district', 'property.city': 'city', 'financial.reservePrice': 'reserve_price', 'financial.emdAmount': 'emd_amount',
  'auction.startDate': 'auction_date', 'auction.time': 'auction_time', 'legal.possessionStatus': 'possession', 'auction.url': 'official_url',
  'property.description': 'description', 'property.pincode': 'pincode', 'property.landArea': 'area', 'property.landAreaUnit': 'area_unit',
  'property.latitude': 'latitude', 'property.images': 'image_urls', 'property.longitude': 'longitude', 'bank.contactDetails': 'contact_person', 'auction.inspectionStart': 'inspection_date',
  'auction.type': 'auction_type', 'auction.platform': 'auction_platform',
};

/**
 * One row's values ({ key: text }) → { errors, patch, meta, dedupeKey }.
 * `patch` is what the listing schema accepted (the same schema as the form);
 * `meta` is what the file says beyond it. A row with any error has no patch.
 */
function evaluate(values = {}) {
  const errors = [];
  const bad = (field, message) => errors.push({ field, message });
  const read = {};

  for (const def of FIELDS) {
    const raw = clean(values[def.key]);
    if (!raw) { if (def.required) bad(def.key, `${def.header} is required`); continue; }
    // a cell that opens with = + - @ could run as a formula in someone's spreadsheet
    const okSign = (def.kind === 'number' && isNumberLike(raw.replace(/,/g, ''))) || (def.kind === 'phone' && /^\+\d/.test(raw));
    if (FORMULA.test(raw) && !okSign) { bad(def.key, 'Must not start with = + - @ or a tab (it could run as a formula in a spreadsheet). Remove that character'); continue; }
    try { read[def.key] = def.read(raw); } catch (e) { if (e instanceof Problem) bad(def.key, e.message); else throw e; }
  }

  if (/^example\b/i.test(clean(values.notice_number)) || clean(values.notice_number) === EXAMPLE_MARK) bad('notice_number', 'This is the template\'s example row. Delete it or replace it with a real auction');
  if (read.reserve_price && read.emd_amount && read.emd_amount > read.reserve_price) bad('emd_amount', 'EMD cannot be more than the reserve price');
  if ((read.latitude === undefined) !== (read.longitude === undefined)) bad(read.latitude === undefined ? 'latitude' : 'longitude', 'Give both latitude and longitude, or neither');
  if (read.area_unit && read.area === undefined) bad('area', 'Give the property area that goes with the area unit');
  if (read.inspection_time && !read.inspection_date) bad('inspection_date', 'Give the inspection date that goes with the inspection time');
  if (read.inspection_date && read.auction_date && read.inspection_date > read.auction_date) bad('inspection_date', 'Inspection must be on or before the auction date');

  const contact = [read.contact_person, read.contact_number, read.contact_email].filter(Boolean).join(' · ');
  if (contact.length > 300) bad('contact_person', 'The contact details together are too long');

  const found = read.property_type;
  const draft = {
    bank: { name: read.bank_name, branchName: read.bank_branch, contactDetails: contact || undefined },
    auction: {
      referenceNumber: read.notice_number, url: read.official_url, startDate: read.auction_date, time: read.auction_time,
      type: read.auction_type, platform: read.auction_platform, inspectionStart: read.inspection_date,
    },
    property: {
      title: read.title, category: found?.category, type: found?.type, description: read.description,
      state: read.state, district: read.district, city: read.city, fullAddress: read.address, pincode: read.pincode,
      landArea: read.area, landAreaUnit: read.area !== undefined ? (read.area_unit || 'sqft') : undefined,
      latitude: read.latitude, longitude: read.longitude, images: read.image_urls,
    },
    financial: { reservePrice: read.reserve_price, emdAmount: read.emd_amount },
    legal: { possessionStatus: read.possession },
  };
  for (const g of Object.values(draft)) for (const k of Object.keys(g)) if (g[k] === undefined) delete g[k];

  let patch;
  if (!errors.length) {
    // the listing's own schema has the last word
    const parsed = input.draftSchema.safeParse(draft);
    if (parsed.success) patch = parsed.data;
    else for (const issue of parsed.error.issues) bad(PATH_TO_KEY[issue.path.join('.')] || 'row', issue.message);
  }

  const meta = {
    documentUrls: read.document_urls, imageFiles: read.image_files, notes: read.notes, inspectionTime: read.inspection_time,
    contactPerson: read.contact_person, contactNumber: read.contact_number, contactEmail: read.contact_email,
  };
  return {
    errors, patch: errors.length ? undefined : patch, meta,
    dedupeKey: read.bank_name && read.notice_number ? input.dedupeKeyOf({ bank: { name: read.bank_name }, auction: { referenceNumber: read.notice_number } }) : undefined,
    title: read.title || clean(values.title) || undefined,
  };
}

/* ----------------------------------------------------------------- mapping */

const norm = (h) => String(h ?? '').toLowerCase().replace(/\*/g, '').replace(/[^a-z0-9]+/g, '');

/** The file's headings → { fieldKey: column index }, matched by name. */
function autoMap(headers) {
  const byName = new Map();
  headers.forEach((h, i) => { const n = norm(h); if (n && !byName.has(n)) byName.set(n, i); });
  const used = new Set();
  const mapping = {};
  for (const def of FIELDS) {
    for (const name of [def.key, def.header, ...(def.aliases || [])]) {
      const i = byName.get(norm(name));
      if (i !== undefined && !used.has(i)) { mapping[def.key] = i; used.add(i); break; }
    }
  }
  return mapping;
}

/** Keeps only valid, unique, in-range assignments; anything else is dropped. */
function cleanMapping(mapping, width) {
  const out = {}; const used = new Set();
  for (const [key, i] of Object.entries(mapping || {})) {
    if (!FIELD[key] || i === null || i === undefined || i === '') continue;
    const n = Number(i);
    if (!Number.isInteger(n) || n < 0 || n >= width) continue;
    if (used.has(n)) continue;
    used.add(n); out[key] = n;
  }
  return out;
}

const missingRequired = (mapping) => REQUIRED.filter((d) => mapping[d.key] === undefined).map((d) => ({ key: d.key, header: d.header }));

/** A file row's cells → { fieldKey: text }, through the mapping. */
const valuesFromCells = (cells, mapping) => Object.fromEntries(Object.entries(mapping).map(([key, i]) => [key, clean(cells[i])]));

/** What the client needs to draw the template instructions and the mapping step. */
const guide = () => FIELDS.map((d) => ({ key: d.key, header: d.header, required: !!d.required, help: d.help || null, example: d.example || null, choices: d.choices || null }));

module.exports = {
  FIELDS, FIELD, REQUIRED, EXAMPLE_ROW, EXAMPLE_MARK, TYPES_BY_CATEGORY, POSSESSION_LABELS,
  evaluate, autoMap, cleanMapping, missingRequired, valuesFromCells, guide, clean,
  documentKind, documentFileList, DOCUMENT_KIND_LABELS, MAX_IMAGES,
};
