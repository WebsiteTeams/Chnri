// Excel/CSV + ZIP imports: the secure ZIP reader, reference matching, and both
// imports end to end with their files attached, refused, retried and protected.
// (Unsafe entry names here point at nothing real.)
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const h = require('./helpers');
const mongoose = require('mongoose');
const Property = require('../src/models/Property');
const PropertyUnit = require('../src/models/PropertyUnit');
const PropertyImport = require('../src/models/PropertyImport');
const PropertyImage = require('../src/models/PropertyImage');
const PropertyDocument = require('../src/models/PropertyDocument');
const { BankAuctionProperty, AuctionDocument } = require('../src/models/BankAuction');
const { BankAuctionImport, BankAuctionImportRow } = require('../src/models/BankAuctionImport');
const { SubscriptionPlan } = require('../src/models/Subscription');
const { grantPlan } = require('../src/services/subscription');
const { SHEETS } = require('../src/services/bulkImport/columns');
const { buildTemplate } = require('../src/services/bulkImport/template');
const { hooks } = require('../src/services/bulkImport/run');
const { openArchive } = require('../src/services/importArchive/zip');
const fields = require('../src/services/bankAuctionImport/fields');
const { writeWorkbook } = require('../src/utils/xlsx');

const { api, zipOf, PNG, JPEG, PDF } = h;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const u = {};
const t = {};

before(async () => {
  await h.start();
  await Promise.all([Property.init(), PropertyUnit.init(), PropertyImport.init(), BankAuctionProperty.init(), BankAuctionImport.init(), BankAuctionImportRow.init()]);
  for (const [k, role] of [['admin', 'admin'], ['owner', 'owner'], ['other', 'owner'], ['seller', 'owner']]) u[k] = await h.makeUser(role, { name: `Person ${k}` });
  const plan = await SubscriptionPlan.create({ name: 'Archive plan', slug: 'archive-plan', features: { bankAuctionListings: true }, bankAuctionQuota: 100, periodDays: 365 });
  await grantPlan({ userId: u.seller._id, plan });
  await grantPlan({ userId: u.other._id, plan });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

/* ------------------------------------------------------------ the reader */

async function read(bytes) {
  const file = path.join(os.tmpdir(), `rni-test-${process.pid}-${Math.random().toString(36).slice(2)}.zip`);
  await fs.writeFile(file, bytes);
  try {
    const archive = await openArchive(file);
    await archive.dispose();
    return archive.files;
  } finally {
    await fs.rm(file, { force: true });
  }
}
const refused = (bytes, pattern) => assert.rejects(() => read(bytes), (e) => { assert.match(e.message, pattern); assert.ok(e.status >= 400 && e.status < 500); return true; });

describe('the ZIP reader', () => {
  test('a single wrapping folder is ignored, system files are skipped, nested folders are kept', async () => {
    const files = await read(zipOf([
      ['Pack/media/SKY/front.jpg', JPEG], ['Pack/documents/deed.pdf', PDF], ['Pack/media/.DS_Store', 'x'], ['__MACOSX/Pack/media/front.jpg', 'x'], ['Pack/Thumbs.db', 'x'],
    ]));
    assert.deepEqual(files.map((f) => [f.path, f.folder, f.type, f.problem]), [
      ['media/SKY/front.jpg', 'media', 'image/jpeg', null], ['documents/deed.pdf', 'documents', 'application/pdf', null],
    ]);
  });

  test('a path that climbs out, an absolute path or a drive letter refuses the whole archive', async () => {
    for (const name of ['../outside.jpg', 'media/../../outside.jpg', '/media/a.jpg', 'C:/media/a.jpg', 'media\\..\\..\\outside.jpg']) {
      await refused(zipOf([['media/ok.png', PNG], [name, PNG]]), /points outside the archive/);
    }
  });

  test('links, encryption and damaged archives are refused', async () => {
    await refused(zipOf([['media/link.jpg', 'target', { mode: 0o120777 }]]), /symbolic link/);
    await refused(zipOf([['media/a.png', PNG, { flags: 1 }]]), /Password protected/);
    await refused(Buffer.from('this is not a zip archive at all, only text'), /damaged or is not a ZIP/);
    await refused(zipOf([['media/a.png', PNG]]).subarray(0, 60), /damaged or is not a ZIP/);
  });

  test('bombs: extreme compression, a lying size, too much or too many', async () => {
    const zeros = Buffer.alloc(4 * 1024 * 1024);
    await refused(zipOf([['media/a.png', zeros]]), /compressed far beyond/);
    await refused(zipOf([['media/a.png', zeros.subarray(0, 100000), { size: 100 }]]), /more than the archive declares/);
    process.env.BULK_ZIP_MAX_EXTRACTED_MB = '1';
    process.env.BULK_ZIP_MAX_FILES = '2';
    try {
      await refused(zipOf([['media/a.png', Buffer.alloc(700000, 7), { store: true }], ['media/b.png', Buffer.alloc(700000, 7), { store: true }]]), /unpacks to more than/);
      await refused(zipOf([['media/a.png', PNG], ['media/b.png', PNG], ['media/c.png', PNG]]), /more than 2 files/);
      process.env.BULK_ZIP_MAX_MB = '0.001';
      await refused(zipOf([['media/a.png', Buffer.alloc(5000, 7), { store: true }]]), /larger than/);
    } finally {
      for (const k of ['BULK_ZIP_MAX_EXTRACTED_MB', 'BULK_ZIP_MAX_FILES', 'BULK_ZIP_MAX_MB']) delete process.env[k];
    }
  });

  test('a single unusable file is marked, not extracted: type, content, size, checksum, repeats', async () => {
    const files = await read(zipOf([
      ['media/run.exe', 'MZ'], ['media/page.jpg', '<html>not a picture</html>'], ['media/scan.pdf', PNG], ['media/big.png', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024, 3)]), { store: true }],
      ['media/broken.png', PNG, { crc: 1 }], ['media/twice.png', PNG], ['media/TWICE.png', PNG], ['media/inner.zip', 'PK'],
    ]));
    const why = Object.fromEntries(files.map((f) => [f.path, f.problem]));
    assert.match(why['media/run.exe'], /Unsupported file type/);
    assert.match(why['media/inner.zip'], /Unsupported file type/);
    assert.match(why['media/page.jpg'], /does not match/);
    assert.match(why['media/scan.pdf'], /does not match/);
    assert.match(why['media/big.png'], /Larger than 5 MB/);
    assert.match(why['media/broken.png'], /damaged/);
    assert.match(why['media/twice.png'], /more than once/);
    assert.match(why['media/TWICE.png'], /more than once/);
    assert.ok(files.every((f) => f.disk === null || f.path === 'media/twice.png'));
  });
});

/* -------------------------------------------------------- property import */

const rowOf = (sheet, values) => SHEETS.find((s) => s.name === sheet).columns.map((c) => values[c.key] ?? '');
const workbook = ({ properties = [], units = [], media = [], documents = [] }) => buildTemplate({
  Properties: properties.map((v) => rowOf('Properties', v)), Units: units.map((v) => rowOf('Units', v)),
  Media: media.map((v) => rowOf('Media', v)), Documents: documents.map((v) => rowOf('Documents', v)),
});
let seq = 0;
const home = (key) => {
  seq += 1;
  return { key, title: `Archive home number ${seq}`, property_type: 'Villa', purpose: 'Sale', city: 'Chennai', locality: 'Adyar', area_unit: 'sq.ft', built_up_area: 1500, price: 8000000 };
};
const picture = (parent, file_name, extra = {}) => ({ parent, file_name, media_type: 'Interior', ...extra });
const paper = (parent, file_name, extra = {}) => ({ parent, file_name, document_type: 'Title Deed', ...extra });

const analyse = (data, zip, token = t.owner) => api('POST', '/property-imports/analyze', { token, body: h.importForm(workbook(data), XLSX, 'homes.xlsx', zip) });
const checked = async (data, zip, token) => { const r = await analyse(data, zip, token); assert.equal(r.status, 201, r.text); return r.json.data; };
const replace = (id, { sheet, zip }, token = t.owner) => {
  const fd = new FormData();
  if (sheet) fd.append('file', new Blob([sheet], { type: XLSX }), 'fixed.xlsx');
  if (zip) fd.append('archive', new Blob([zip], { type: 'application/zip' }), 'fixed.zip');
  return api('PUT', `/property-imports/${id}/sources`, { token, body: fd });
};
async function confirm(id, token = t.owner) {
  const r = await api('POST', `/property-imports/${id}/confirm`, { token, body: { confirm: true, declared: true } });
  assert.equal(r.status, 202, r.text);
  for (let i = 0; i < 200; i += 1) {
    const b = (await api('GET', `/property-imports/${id}`, { token })).json.data;
    if (b.status !== 'processing') return b;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the import did not finish');
}
const errors = (b) => b.issues.filter((i) => i.level === 'error').map((i) => `${i.sheet}:${i.row}:${i.key}: ${i.message}`).join('\n');
const statuses = (b) => Object.fromEntries(b.preview.map((p) => [p.key, p.status]));
const filesIn = (bucket) => mongoose.connection.db.collection(`${bucket}.files`).countDocuments();
const download = async (url, token) => {
  const r = await fetch(h.baseUrl() + url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: r.status, bytes: Buffer.from(await r.arrayBuffer()) };
};

describe('property import with a ZIP', () => {
  test('both files are required, and the second must be a ZIP', async () => {
    const data = { properties: [home('NEED-1')] };
    assert.match((await analyse(data, null)).json.message, /ZIP file/);
    const r = await api('POST', '/property-imports/analyze', { token: t.owner, body: h.importForm(workbook(data), XLSX, 'homes.xlsx', zipOf([]), 'files.rar') });
    assert.equal(r.status, 400); assert.match(r.json.message, /\.zip/);
    const bad = await analyse(data, zipOf([['../outside.jpg', PNG]]));
    assert.equal(bad.status, 400); assert.match(bad.json.message, /refused/);
    assert.equal(await PropertyImport.countDocuments({ user: u.owner._id }), 0, 'nothing is kept from a refused upload');
    assert.equal(await filesIn('import_archives'), 0);
  });

  test('every kind of bad reference is reported with sheet, row, key and file; the good record still imports', async () => {
    const keys = ['GOOD', 'NOPIC', 'NODOC', 'FOLDER', 'TYPE', 'AMBIG', 'TWICE', 'SHARED', 'THEIRS'];
    const batch = await checked({
      properties: keys.map((k) => home(k)),
      media: [
        picture('GOOD', 'good.jpg', { order: 2 }), picture('GOOD', 'GOOD/cover.png', { order: 3, is_cover: 'true', media_type: 'Cover' }), picture('GOOD', 'first.png', { order: 1 }),
        picture('NOPIC', 'absent.jpg'), picture('FOLDER', 'misplaced.jpg'), picture('TYPE', 'fake.jpg'), picture('AMBIG', 'same.jpg'),
        picture('TWICE', 'twice.jpg'), picture('TWICE', 'TWICE.jpg'), picture('THEIRS', 'media/GOOD/other.png'), picture('WHO', 'good.jpg'),
      ],
      documents: [paper('GOOD', 'good.pdf', { description: 'Parent deed' }), paper('NODOC', 'absent.pdf'), paper('SHARED', 'good.pdf')],
    }, zipOf([
      ['media/good.jpg', JPEG], ['media/GOOD/cover.png', PNG], ['media/first.png', PNG], ['documents/good.pdf', PDF],
      ['documents/misplaced.jpg', JPEG], ['media/fake.jpg', 'plain text'], ['media/a/same.jpg', JPEG], ['media/b/same.jpg', JPEG],
      ['media/twice.jpg', JPEG], ['media/GOOD/other.png', PNG], ['media/spare.png', PNG],
    ]));

    const text = errors(batch);
    assert.match(text, /Media:\d+:NOPIC: "absent\.jpg" was not found/);
    assert.match(text, /Documents:\d+:NODOC: "absent\.pdf" was not found/);
    assert.match(text, /FOLDER: "misplaced\.jpg" is in the wrong place/);
    assert.match(text, /TYPE: "fake\.jpg": The content of the file does not match/);
    assert.match(text, /AMBIG: "same\.jpg" matches 2 files/);
    assert.match(text, /TWICE: (This file is listed twice|"TWICE\.jpg" is listed twice)/);
    assert.match(text, /SHARED: "good\.pdf" is already the document of "GOOD"/);
    assert.match(text, /THEIRS: "media\/GOOD\/other\.png" sits in the folder of "good"/);
    assert.match(text, /No property on the Properties sheet has the key "WHO"/);
    assert.deepEqual(statuses(batch), Object.fromEntries(keys.map((k) => [k, k === 'GOOD' ? 'valid' : 'invalid'])));
    assert.equal(batch.zip.total_files, 11);
    assert.equal(batch.zip.invalid_files, 1);
    assert.equal(batch.zip.duplicate_filenames, 1);
    assert.equal(batch.zip.missing_references, 2);
    assert.ok(batch.zip.unreferenced.includes('media/spare.png'));
    assert.equal(batch.validation, 'passed_with_errors');
    assert.ok(batch.zip_size > 0 && batch.file_size > 0);

    const imagesBefore = await filesIn('public_images');
    const done = await confirm(batch.id);
    assert.equal(done.status, 'completed');
    assert.equal(done.imported_properties, 1);
    assert.equal(await filesIn('public_images') - imagesBefore, 3, 'nothing from held or unreferenced files is stored');

    const made = await Property.findById(done.results.find((r) => r.status === 'imported').property).lean();
    const pictures = await PropertyImage.find({ property: made._id }).sort({ sortOrder: 1 }).lean();
    assert.equal(pictures.length, 3);
    assert.equal(made.coverImage, pictures[2].url, 'the cover is the one flagged, whatever its order');
    assert.match(pictures[1].url, /\.jpg$/, 'display order 2');
    assert.equal(made.status, 'pending');
    const [doc] = await PropertyDocument.find({ property: made._id }).lean();
    assert.deepEqual([doc.type, doc.originalName, doc.description, doc.status], ['sale_deed', 'good.pdf', 'Parent deed', 'uploaded']);

    const url = `/properties/${made._id}/documents/${doc._id}/file`;
    assert.equal((await download(url)).status, 401);
    assert.equal((await download(url, t.other)).status, 404);
    assert.deepEqual((await download(url, t.owner)).bytes, PDF);
  });

  test('the ZIP can be replaced and checked again; the originals are private and encrypted', async () => {
    const sheet = { properties: [home('RE-1')], media: [picture('RE-1', 'room.png')], documents: [paper('RE-1', 'deed.pdf')] };
    const first = await checked(sheet, zipOf([['media/room.png', PNG]]));
    assert.equal(first.totals.valid_properties, 0);
    assert.equal((await replace(first.id, { zip: zipOf([['media/room.png', PNG]]) }, t.other)).status, 404);
    const good = zipOf([['media/room.png', PNG], ['documents/deed.pdf', PDF]]);
    const r = await replace(first.id, { zip: good });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.totals.valid_properties, 1, errors(r.json.data));
    assert.equal(r.json.data.zip_name, 'fixed.zip');
    assert.equal(await filesIn('import_archives') >= 2, true);

    assert.deepEqual((await download(`/property-imports/${first.id}/originals/zip`, t.owner)).bytes, good);
    assert.equal((await download(`/property-imports/${first.id}/originals/zip`, t.other)).status, 404);
    assert.equal((await download(`/property-imports/${first.id}/originals/zip`)).status, 401);
    const chunk = await mongoose.connection.db.collection('import_archives.chunks').findOne({});
    assert.notEqual(chunk.data.buffer.subarray(0, 4).toString('latin1'), 'PK\u0003\u0004');

    const stored = await PropertyImport.findById(first.id).lean();
    const gone = await api('DELETE', `/property-imports/${first.id}`, { token: t.owner });
    assert.equal(gone.status, 200);
    assert.equal(await mongoose.connection.db.collection('import_archives.files').countDocuments({ filename: stored.originals.zip.fileKey }), 0);
    assert.equal((await replace(first.id, { zip: good })).status, 409);
  });

  test('a failed record keeps no files, and the retry attaches them once', async () => {
    const batch = await checked({
      properties: [home('RETRY-1')], media: [picture('RETRY-1', 'retry.png')], documents: [paper('RETRY-1', 'retry.pdf')],
    }, zipOf([['media/retry.png', PNG], ['documents/retry.pdf', PDF]]));
    const before = [await filesIn('public_images'), await filesIn('private_documents')];
    hooks.beforeUnits = () => { throw new Error('boom'); };
    let done;
    try { done = await confirm(batch.id); } finally { hooks.beforeUnits = null; }
    assert.equal(done.status, 'failed');
    assert.deepEqual([await filesIn('public_images'), await filesIn('private_documents')], before);
    const again = await confirm(batch.id);
    assert.equal(again.status, 'completed');
    assert.deepEqual([await filesIn('public_images'), await filesIn('private_documents')], [before[0] + 1, before[1] + 1]);
  });
});

/* ---------------------------------------------------- bank auction import */

let notice = 0;
const auction = (over = {}) => {
  notice += 1;
  const base = { ...fields.EXAMPLE_ROW, notice_number: `ZIP/${notice}/2027`, title: `Auction flat ${notice} in Adyar`, bank_name: 'Archive Bank', image_files: '', image_urls: '' };
  const v = { ...base, ...over };
  return fields.FIELDS.map((d) => v[d.key] ?? '');
};
const HEAD = fields.FIELDS.map((d) => d.header);
const MEDIA = ['Auction Key', 'File Name', 'Media Type', 'Display Order', 'Is Cover Image'];
const DOCS = ['Auction Key', 'File Name', 'Document Type', 'Document Description'];
const auctionBook = (rows, media = [], documents = []) => writeWorkbook([
  { name: 'Auctions', rows: [HEAD, ...rows] }, { name: 'Media', rows: [MEDIA, ...media] }, { name: 'Documents', rows: [DOCS, ...documents] },
]);
const asCsv = (rows) => Buffer.from(rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n'), 'utf8');
const upload = async (sheet, zip, name = 'auctions.xlsx', token = t.seller) => {
  const r = await api('POST', '/bank-auction-imports', { token, body: h.importForm(sheet, name.endsWith('.csv') ? 'text/csv' : XLSX, name, zip) });
  assert.equal(r.status, 201, r.text);
  return r.json.data;
};
const rows = async (id) => (await api('GET', `/bank-auction-imports/${id}/rows?limit=100`, { token: t.seller })).json.data;
async function run(id) {
  const r = await api('POST', `/bank-auction-imports/${id}/confirm`, { token: t.seller, body: { confirm: true, declared: true } });
  assert.equal(r.status, 202, r.text);
  for (let i = 0; i < 200; i += 1) {
    const b = (await api('GET', `/bank-auction-imports/${id}`, { token: t.seller })).json.data;
    if (b.status !== 'processing') return b;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the import did not finish');
}
const listingsOf = (id) => BankAuctionProperty.find({ 'importMeta.batch': id }).sort({ 'importMeta.row': 1 }).lean();

describe('bank auction import with a ZIP', () => {
  test('both files are required', async () => {
    const r = await api('POST', '/bank-auction-imports', { token: t.seller, body: h.importForm(auctionBook([auction()]), XLSX, 'a.xlsx', null) });
    assert.equal(r.status, 400); assert.match(r.json.message, /ZIP file/);
    assert.equal(await BankAuctionImport.countDocuments({ user: u.seller._id }), 0);
  });

  test('Media and Documents sheets: held rows are explained; the good one gets ordered pictures and private documents', async () => {
    const batch = await upload(
      auctionBook(
        [auction({ auction_key: 'A1' }), auction({ auction_key: 'A2' }), auction({ auction_key: 'A3' })],
        [['A1', 'b.png', 'Interior', '2', 'false'], ['A1', 'a.jpg', 'Cover', '1', 'true'], ['A2', 'none.jpg', '', '', ''], ['ZZ', 'a.jpg', '', '', '']],
        [['A1', 'notice.pdf', 'Auction notice', 'Official notice'], ['A1', 'deed.pdf', 'Title Deed', ''], ['A3', 'photo.png', 'Auction notice', '']],
      ),
      zipOf([['media/a.jpg', JPEG], ['media/b.png', PNG], ['documents/notice.pdf', PDF], ['documents/deed.pdf', PDF], ['documents/photo.png', PNG], ['documents/extra.pdf', PDF]]),
    );
    assert.deepEqual([batch.totals.valid, batch.totals.invalid], [1, 2]);
    const all = await rows(batch.id);
    assert.match(all[1].errors[0].message, /Media sheet row 4, key "A2", file "none\.jpg": "none\.jpg" was not found/);
    assert.match(all[2].errors[0].message, /must be a PDF/);
    assert.match(batch.refProblems[0].message, /No row on the Auctions sheet has the Auction Key "ZZ"/);
    assert.deepEqual(batch.zip.unreferenced, ['documents/extra.pdf']);
    assert.equal(batch.zip.missing_references, 1);
    assert.equal(batch.zipName, 'files.zip');

    const done = await run(batch.id);
    assert.equal(done.totals.imported, 1);
    const [made] = await listingsOf(batch.id);
    assert.equal(made.property.images.length, 2);
    assert.match(made.property.images[0], /\.jpg$/, 'the cover leads');
    assert.deepEqual([made.verificationStatus, made.publicationStatus], ['PENDING', 'UNPUBLISHED']);
    const docs = await AuctionDocument.find({ listing: made._id }).sort({ kind: 1 }).lean();
    assert.deepEqual(docs.map((d) => [d.kind, d.originalName, d.current, d.publicApproved]), [
      ['AUCTION_NOTICE', 'notice.pdf', true, false], ['SUPPORTING', 'deed.pdf', true, false],
    ]);
    const url = `/bank-auctions/${made._id}/documents/${docs[0]._id}/file`;
    assert.equal((await download(url)).status, 401);
    assert.equal((await download(url, t.other)).status, 404);
    assert.deepEqual((await download(url, t.seller)).bytes, PDF);
    assert.equal((await download(`/bank-auction-imports/${batch.id}/originals/excel`, t.other)).status, 404);
    assert.equal((await download(`/admin/bank-auctions/imports/${batch.id}/originals/zip`, t.admin)).status, 200);
  });

  test('a CSV names its files in the two columns, and a replaced ZIP is checked again', async () => {
    const sheet = asCsv([HEAD, auction({ image_files: 'front.png', document_files: 'Auction notice: n.pdf' })]);
    const batch = await upload(sheet, zipOf([['media/front.png', PNG]]), 'auctions.csv');
    assert.deepEqual([batch.totals.valid, batch.totals.invalid], [0, 1]);
    const fd = new FormData();
    fd.append('archive', new Blob([zipOf([['media/front.png', PNG], ['documents/n.pdf', PDF]])], { type: 'application/zip' }), 'fixed.zip');
    const r = await api('PUT', `/bank-auction-imports/${batch.id}/sources`, { token: t.seller, body: fd });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual([r.json.data.totals.valid, r.json.data.zipName, r.json.data.fileName], [1, 'fixed.zip', 'auctions.csv']);

    const other = new FormData();
    other.append('file', new Blob([asCsv([HEAD, auction({ image_files: 'front.png' }), auction({ image_files: 'front.png' })])], { type: 'text/csv' }), 'two.csv');
    const two = await api('PUT', `/bank-auction-imports/${batch.id}/sources`, { token: t.seller, body: other });
    assert.equal(two.status, 200, two.text);
    assert.deepEqual([two.json.data.totals.rows, two.json.data.totals.valid], [2, 2]);
  });

  test('a row that fails to save keeps no files, and the retry attaches them once', async () => {
    const batch = await upload(auctionBook([auction({ auction_key: 'R1' })], [['R1', 'r.png', '', '', '']], [['R1', 'r.pdf', 'Supporting', '']]),
      zipOf([['media/r.png', PNG], ['documents/r.pdf', PDF]]));
    const before = [await filesIn('public_images'), await filesIn('private_documents'), await AuctionDocument.countDocuments()];
    const save = BankAuctionProperty.prototype.save;
    BankAuctionProperty.prototype.save = async () => { throw new Error('boom'); };
    let done;
    try { done = await run(batch.id); } finally { BankAuctionProperty.prototype.save = save; }
    assert.equal(done.totals.failed, 1);
    assert.deepEqual([await filesIn('public_images'), await filesIn('private_documents'), await AuctionDocument.countDocuments()], before);
    const again = await run(batch.id);
    assert.equal(again.totals.imported, 1);
    assert.deepEqual([await filesIn('public_images'), await filesIn('private_documents'), await AuctionDocument.countDocuments()], before.map((n) => n + 1));
  });
});
