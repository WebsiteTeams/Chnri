// Bulk property import and unit management: parsing, validation, creation,
// retry and duplicates, permissions, verification and privacy.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const Property = require('../src/models/Property');
const PropertyUnit = require('../src/models/PropertyUnit');
const PropertyImport = require('../src/models/PropertyImport');
const PropertyImage = require('../src/models/PropertyImage');
const PropertyDocument = require('../src/models/PropertyDocument');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');
const { SHEETS } = require('../src/services/bulkImport/columns');
const { buildTemplate } = require('../src/services/bulkImport/template');
const { readWorkbook, writeWorkbook, zip } = require('../src/utils/xlsx');
const { publicHttps, readMap } = require('../src/services/bulkImport/parse');
const { hooks } = require('../src/services/bulkImport/run');

const { api } = h;
const u = {};
const t = {};

before(async () => {
  await h.start();
  await Promise.all([Property.init(), PropertyUnit.init(), PropertyImport.init()]);
  const make = async (key, role, extra) => { u[key] = await h.makeUser(role, { name: `Person ${key}`, ...extra }); };
  await make('admin', 'admin');
  await make('owner', 'owner');
  await make('second', 'owner');
  await make('third', 'owner');
  await make('other', 'owner');
  await make('buyer', 'buyer');
  await make('emp', 'employee', { managedPortals: ['owner'] });
  await make('outsider', 'employee', { managedPortals: ['builder'] });
  await make('newbie', 'owner', { approvalStatus: 'pending' });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

const SECRET = { door: 'HIDDEN-DOOR-91', survey: 'HIDDEN-SURVEY-77/2A', min: 6543219, owner: 'Hidden Owner Name', joint: 'HIDDEN-JOINT relative' };
const leaks = (text) => Object.values(SECRET).filter((v) => text.includes(String(v)));

/* --------------------------------------------------------------- workbook */

const rowOf = (sheetName, values) => SHEETS.find((s) => s.name === sheetName).columns.map((c) => values[c.key] ?? '');
const workbook = ({ properties = [], units = [], media = [], documents = [] } = {}) => buildTemplate({
  Properties: properties.map((v) => rowOf('Properties', v)),
  Units: units.map((v) => rowOf('Units', v)),
  Media: media.map((v) => rowOf('Media', v)),
  Documents: documents.map((v) => rowOf('Documents', v)),
});

let seq = 0;
const home = (key, extra = {}) => {
  seq += 1;
  return {
    key, title: `Imported home number ${seq}`, property_type: 'Villa', purpose: 'Sale', city: 'Chennai', locality: 'Velachery',
    area_unit: 'sq.ft', built_up_area: 1800, price: 9500000, ...extra,
  };
};
const building = (key, extra = {}) => home(key, { property_type: 'Apartment', built_up_area: '', price: '', ...extra });
const flat = (parent, number, bhk = 3, area = 1450, extra = {}) => ({ parent, unit_number: number, bhk: `${bhk} BHK`, built_up_area: area, price: area * 6000, ...extra });
const sky = (key = 'SKY-01', title = 'SKY Residency Apartments') => ({
  properties: [building(key, { title })],
  units: [flat(key, 'A-301', 3, 1450), flat(key, 'A-302', 3, 1420), flat(key, 'A-401', 4, 1850), flat(key, 'A-402', 4, 1900)],
});

const send = (bytes, token = t.owner, name = 'listings.xlsx') => api('POST', '/property-imports/analyze', {
  token, body: h.fileForm('file', bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name),
});
async function analyse(data, token = t.owner) {
  const r = await send(workbook(data), token);
  assert.equal(r.status, 201, r.text);
  return r.json.data;
}
async function finished(id, token) {
  for (let i = 0; i < 200; i += 1) {
    const r = await api('GET', `/property-imports/${id}`, { token });
    if (r.json.data.status !== 'processing') return r.json.data;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the import did not finish');
}
async function confirm(id, token = t.owner) {
  const r = await api('POST', `/property-imports/${id}/confirm`, { token, body: { confirm: true, declared: true } });
  assert.equal(r.status, 202, r.text);
  return finished(id, token);
}
const importAll = async (data, token = t.owner) => confirm((await analyse(data, token)).id, token);
const messages = (batch, level = 'error') => batch.issues.filter((i) => i.level === level).map((i) => `${i.sheet}:${i.row}:${i.field}: ${i.message}`).join('\n');
const propertyOf = (batch, key) => Property.findById(batch.results.find((r) => r.key === key).property).lean();

/* ------------------------------------------------------------------ tests */

describe('workbook reading', () => {
  test('the generated template is read back, and is offered for download', async () => {
    const r = await api('GET', '/property-imports/template', { token: t.owner });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), /RNI_Bulk_Property_Import_Template\.xlsx/);
    const sheets = readWorkbook(buildTemplate());
    assert.deepEqual([...sheets.keys()], ['Instructions', 'Properties', 'Units', 'Media', 'Documents']);
    assert.ok(sheets.get('Properties')[0].cells.includes('Import Property Key *'));
    assert.ok(sheets.get('Properties')[0].cells.includes('Owner Minimum Expected Price'));
  });

  test('shared strings, numbers and date cells are understood', () => {
    const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const bytes = zip([
      ['xl/workbook.xml', `<workbook ${ns} xmlns:r="r"><sheets><sheet name="Properties" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ['xl/sharedStrings.xml', `<sst ${ns}><si><t>Fish &amp; Co</t></si><si><r><t>Two </t></r><r><t>runs</t></r></si></sst>`],
      ['xl/styles.xml', `<styleSheet ${ns}><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`],
      ['xl/worksheets/sheet1.xml', `<worksheet ${ns}><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c><c r="D2" s="1"><v>46388</v></c><c r="E2"><v>1450</v></c></row></sheetData></worksheet>`],
    ]);
    const [row] = readWorkbook(bytes).get('Properties');
    assert.equal(row.number, 2);
    assert.deepEqual([row.cells[0], row.cells[1], row.cells[2], row.cells[3], row.cells[4]], ['Fish & Co', undefined, 'Two runs', '2027-01-01', '1450']);
  });

  test('only addresses on public https hosts and literal coordinates are accepted', () => {
    for (const bad of ['http://example.com/v', 'https://localhost/v', 'https://127.0.0.1/v', 'https://10.0.0.5/v', 'https://[::1]/v', 'https://intranet/v', 'https://db.internal/v', 'https://user:pw@example.com/v', 'file:///etc/hosts']) {
      assert.equal(publicHttps(bad), null, bad);
    }
    assert.ok(publicHttps('https://www.youtube.com/watch?v=abc'));
    assert.deepEqual(readMap('13.0067, 80.2573'), { latitude: 13.0067, longitude: 80.2573 });
    assert.deepEqual(Object.keys(readMap('https://www.google.com/maps/@13.0,80.2,15z')), ['map_url']);
    assert.throws(() => readMap('https://www.google.com/search?q=x'));
    assert.throws(() => readMap('near the temple'));
  });

  test('11. a file that is not the template is refused with the reason', async () => {
    for (const [bytes, name, status] of [
      [Buffer.from('name,price\nx,1'), 'data.csv', 400],
      [Buffer.from('this is not a workbook at all'), 'fake.xlsx', 400],
      [writeWorkbook([{ name: 'Sheet1', rows: [['a'], ['b']] }]), 'other.xlsx', 422],
      [Buffer.alloc(5 * 1024 * 1024 + 10, 1), 'huge.xlsx', 413],
    ]) {
      const r = await send(bytes, t.third, name);
      assert.equal(r.status, status, `${name}: ${r.text}`);
    }
    const forbidden = writeWorkbook(SHEETS.map((s) => ({
      name: s.name,
      rows: [[...s.columns.map((c) => c.header), ...(s.name === 'Properties' ? ['Verification Status', 'Owner ID', 'Favourite colour'] : [])]],
    })));
    const r = await send(forbidden, t.third);
    assert.equal(r.status, 422);
    const text = r.json.issues.map((i) => i.message).join(' ');
    assert.match(text, /"Verification Status" cannot be set from a file/);
    assert.match(text, /"Owner ID" cannot be set from a file/);
    assert.match(text, /Unknown column "Favourite colour"/);
    const missing = writeWorkbook([{ name: 'Properties', rows: [['Property Title'], ['x']] }]);
    const m = await send(missing, t.third);
    assert.match(m.json.issues.map((i) => i.message).join(' '), /"Units" sheet is missing/);
    assert.match(m.json.issues.map((i) => i.message).join(' '), /required column "Import Property Key" is missing/);
    assert.equal(await PropertyImport.countDocuments({ user: u.third._id }), 0);
  });
});

describe('validation', () => {
  test('6–10, 12. every bad row is reported with sheet, row and field; nothing is created', async () => {
    const before = await Property.countDocuments();
    const batch = await analyse({
      properties: [
        home('DUP-1'), home('DUP-1'), // 7
        home('MISS-1', { city: '', title: '' }), // 9
        home('NUM-1', { price: 'two crore', built_up_area: -5 }), // 10
        building('UNIT-1'),
        home('MEDIA-1'),
        home('ID-1', { joint_owners: 'Aadhaar 2345 6789 0123', ownership_type: 'Joint' }),
        home('VILLA-U'),
      ],
      units: [
        flat('NOPE-9', 'A-1'), // 6
        flat('UNIT-1', 'A-301'), flat('UNIT-1', 'a 301'), // 8
        flat('UNIT-1', 'A-302', 3, 0), { parent: 'UNIT-1', unit_number: 'A-303', built_up_area: 900 },
        flat('VILLA-U', 'B-1'),
      ],
      media: [
        { parent: 'MEDIA-1', media_type: 'Gallery Image', url: 'https://example.com/a.jpg' }, // 12
        { parent: 'MEDIA-1', media_type: 'Gallery Image', file_name: '../../secret.jpg' },
        { parent: 'MEDIA-1', media_type: 'Video', url: 'http://169.254.169.254/latest' },
        { parent: 'MEDIA-1', media_type: '360 View', url: 'https://unknown-tours.example.com/x' },
      ],
      documents: [{ parent: 'MEDIA-1', document_type: 'Sale Deed', reference: 'D1', file_name: 'https://files.example.com/deed.pdf' }],
    }, t.third);
    const text = messages(batch);
    assert.match(text, /No property on the Properties sheet has the key "NOPE-9"/);
    assert.match(text, /Properties:3:Import Property Key: The key "DUP-1" is already used on row 2/);
    assert.match(text, /Properties:4:City: City is required/);
    assert.match(text, /Properties:5:Expected Price: Enter a number only/);
    assert.match(text, /Properties:5:Built-up Area: Cannot be negative/);
    assert.match(text, /Units:4:Unit Number: Unit "a 301" is already on row 3/);
    assert.match(text, /Units:5:Built-up Area: The area must be at least 1/);
    assert.match(text, /Units:6:BHK: BHK is required/);
    assert.match(text, /Units can only be added to a property of type Apartment/);
    assert.match(text, /Picture links are not downloaded/);
    assert.match(text, /Media:3:File Name: Give a plain file name/);
    assert.match(text, /Media:4:URL: Use a public https address/);
    assert.match(text, /Media:5:URL: That 360 view provider is not supported/);
    assert.match(text, /Do not put document links/);
    assert.match(text, /Aadhaar or PAN/);
    assert.ok(!JSON.stringify(batch).includes('2345 6789'), 'the identity number is not echoed or kept in the preview');
    assert.equal(batch.totals.valid_properties, 0);
    assert.equal(batch.totals.invalid_properties, 8);
    assert.equal(batch.totals.orphan_units, 1);
    assert.equal(await Property.countDocuments(), before);

    const report = await fetch(`${h.baseUrl()}/property-imports/${batch.id}/errors`, { headers: { Authorization: `Bearer ${t.third}` } });
    assert.equal(report.status, 200);
    const rows = readWorkbook(Buffer.from(await report.arrayBuffer())).get('Errors and warnings');
    assert.deepEqual(rows[0].cells.slice(0, 5), ['Sheet', 'Row', 'Field', 'Level', 'Message']);
    assert.ok(rows.length > 10);

    const nothing = await api('POST', `/property-imports/${batch.id}/confirm`, { token: t.third, body: { confirm: true, declared: true } });
    assert.equal(nothing.status, 409);
  });

  test('a building with one bad flat is held back whole; other groups still import', async () => {
    const batch = await analyse({
      properties: [building('BAD-B'), home('GOOD-1')],
      units: [flat('BAD-B', 'C-1'), flat('BAD-B', 'C-1')],
    }, t.third);
    assert.deepEqual(batch.preview.map((p) => p.status), ['invalid', 'valid']);
    const done = await confirm(batch.id, t.third);
    assert.equal(done.status, 'completed');
    assert.deepEqual([done.imported_properties, done.imported_units, done.skipped_properties], [1, 0, 1]);
    assert.equal(await Property.countDocuments({ user: u.third._id, 'importSource.key': 'BAD-B' }), 0);
  });
});

describe('import', () => {
  test('1, 4. independent properties without units, with all their details', async () => {
    const batch = await analyse({
      properties: [
        home('H-1', {
          description: 'Corner villa', country: 'India', state: 'Tamil Nadu', district: 'Chennai', street: 'Lake Road',
          door_number: SECRET.door, survey_number: SECRET.survey, map: '13.0067, 80.2573', amenities: 'Garden, Parking, Lift',
          parking: '2 Covered, 1 Open', bhk: 4, negotiable: 'Yes', owner_min_price: SECRET.min, owner_name: SECRET.owner,
          ownership_type: 'Joint', joint_owners: SECRET.joint, availability_date: '2027-01-15', road_width: 30,
        }),
        home('H-2', { property_type: 'Plot / Land', purpose: 'Sale', built_up_area: '', plot_area: 2400, map: 'https://maps.app.goo.gl/AbCd123' }),
        home('H-3', { purpose: 'Rent', price: '', rent: 35000, advance: 200000 }),
      ],
    });
    assert.equal(batch.totals.valid_properties, 3, messages(batch));
    assert.equal(await Property.countDocuments({ user: u.owner._id }), 0, 'nothing exists before confirmation');
    assert.deepEqual(leaks(JSON.stringify(batch)), [], 'the preview holds no private values');
    const stored = JSON.stringify(await PropertyImport.findById(batch.id).lean());
    assert.deepEqual(leaks(stored), [], 'the waiting rows are stored encrypted');

    const unconfirmed = await api('POST', `/property-imports/${batch.id}/confirm`, { token: t.owner, body: { confirm: true } });
    assert.equal(unconfirmed.status, 422);

    const done = await confirm(batch.id);
    assert.equal(done.status, 'completed', JSON.stringify(done.results));
    assert.equal(done.imported_properties, 3);
    const villa = await propertyOf(done, 'H-1');
    assert.equal(String(villa.user), String(u.owner._id));
    assert.deepEqual([villa.status, villa.verification.status, villa.isVerified, villa.reviewedBy], ['pending', 'pending', false, undefined]);
    assert.deepEqual([villa.price, villa.bhk, villa.latitude, villa.specs.coveredParking, villa.specs.openParking], [9500000, 4, 13.0067, 2, 1]);
    assert.deepEqual([villa.location.doorNumber, villa.location.surveyNumber, villa.pricing.ownerMinPrice, villa.ownerInfo.name], [SECRET.door, SECRET.survey, SECRET.min, SECRET.owner]);
    assert.ok(villa.ownerInfo.jointOwnersEnc.data && !JSON.stringify(villa).includes(SECRET.joint));
    assert.ok(villa.ownerInfo.declaredAt);
    assert.deepEqual(villa.amenities, ['Garden', 'Parking', 'Lift']);
    const plot = await propertyOf(done, 'H-2');
    assert.deepEqual([plot.location.mapUrl, plot.latitude], ['https://maps.app.goo.gl/AbCd123', undefined]);
    assert.equal((await propertyOf(done, 'H-3')).price, 35000);
    assert.equal(await PropertyImport.exists({ _id: done.id, payload: { $exists: true } }), null);
    assert.ok(await AuditLog.exists({ action: 'property_import_confirmed', admin: u.owner._id }));
    assert.ok(await Notification.exists({ user: u.emp._id, title: '3 imported properties to verify' }));
  });

  test('2, 3, 5. buildings get one parent each, with mixed BHK flats linked to it', async () => {
    const two = sky();
    two.properties.push(building('SEA-02', { title: 'Sea Breeze Towers' }));
    two.units.push(flat('SEA-02', '101', 3), flat('sea-02', '102', 3, 1500));
    const done = await importAll(two, t.second);
    assert.equal(done.status, 'completed', JSON.stringify(done.results));
    assert.deepEqual([done.imported_properties, done.imported_units], [2, 6]);
    assert.equal(await Property.countDocuments({ user: u.second._id }), 2);
    const parent = await propertyOf(done, 'SKY-01');
    assert.deepEqual([parent.price, parent.builtUpArea, parent.propertyType, parent.status], [1420 * 6000, 1420, 'apartment', 'pending']);
    const flats = await PropertyUnit.find({ property: parent._id }).sort({ unitKey: 1 }).lean();
    assert.deepEqual(flats.map((f) => [f.unitNumber, f.bhk, f.builtUpArea]), [['A-301', 3, 1450], ['A-302', 3, 1420], ['A-401', 4, 1850], ['A-402', 4, 1900]]);
    assert.ok(flats.every((f) => String(f.createdBy) === String(u.second._id) && f.availability === 'available'));
    u.sky = parent;
  });

  test('15. the same file twice creates nothing new, and a double confirm imports once', async () => {
    const data = { properties: [home('TWICE-1')] };
    const bytes = workbook(data);
    const first = (await send(bytes, t.second)).json.data;
    const both = await Promise.all([1, 2].map(() => api('POST', `/property-imports/${first.id}/confirm`, { token: t.second, body: { confirm: true, declared: true } })));
    assert.deepEqual(both.map((r) => r.status).sort(), [202, 409]);
    await finished(first.id, t.second);
    const again = (await send(bytes, t.second)).json.data;
    assert.equal(again.preview[0].status, 'duplicate');
    assert.equal(again.totals.valid_properties, 0);
    assert.equal(await Property.countDocuments({ user: u.second._id, title: data.properties[0].title }), 1);

    // a listing posted by hand is recognised too, and is not changed
    const manual = await h.makeProperty(u.second, { title: 'Listing posted by hand', locality: 'Velachery', city: 'Chennai', propertyType: 'villa' });
    const same = await analyse({ properties: [home('MAN-1', { title: 'listing posted by HAND' })] }, t.second);
    assert.equal(same.preview[0].existing.id, String(manual._id));
    assert.equal((await Property.findById(manual._id).lean()).price, 5000000);
  });

  test('13, 14. a failure leaves no half-built property, and retry completes without duplicates', async () => {
    const data = sky('RT-02', 'Retry Heights Block');
    data.properties.unshift(home('RT-01'));
    const batch = await analyse(data, t.second);
    hooks.beforeUnits = (group) => { if (group.key === 'RT-02') throw new Error('simulated failure'); };
    let partial;
    try { partial = await confirm(batch.id, t.second); } finally { hooks.beforeUnits = null; }
    assert.equal(partial.status, 'partial');
    assert.deepEqual([partial.imported_properties, partial.failed_properties, partial.can_retry], [1, 1, true]);
    assert.equal(await Property.countDocuments({ user: u.second._id, 'importSource.key': 'RT-02' }), 0);
    assert.equal(await PropertyUnit.countDocuments({ importBatch: batch.id }), 0);

    const done = await confirm(batch.id, t.second);
    assert.equal(done.status, 'completed', JSON.stringify(done.results));
    assert.deepEqual([done.imported_properties, done.imported_units, done.failed_properties], [2, 4, 0]);
    assert.equal(await Property.countDocuments({ user: u.second._id, 'importSource.batch': batch.id }), 2);
    const again = await api('POST', `/property-imports/${batch.id}/confirm`, { token: t.second, body: { confirm: true, declared: true } });
    assert.equal(again.status, 409);
  });

  test('a group interrupted by a crash is rebuilt, not duplicated', async () => {
    const batch = await analyse(sky('CR-01', 'Crash Recovery Court'), t.second);
    await confirm(batch.id, t.second);
    const parent = await Property.findOne({ 'importSource.batch': batch.id }).lean();
    // as if the process had died between the parent and its units
    const payloadSource = await analyse(sky('CR-02', 'Interrupted Block Two'), t.second);
    const { openText } = require('../src/utils/fileCrypto');
    const [group] = JSON.parse(openText((await PropertyImport.findById(payloadSource.id).lean()).payload));
    await h.makeProperty(u.second, { title: 'Interrupted Block Two', status: 'pending', submissionKey: group.fingerprint, importSource: { batch: payloadSource.id, key: 'CR-02', complete: false } });
    await PropertyImport.updateOne({ _id: payloadSource.id }, { status: 'processing', heartbeatAt: new Date(Date.now() - 10 * 60 * 1000), toProcess: 1 });
    const stuck = await api('GET', `/property-imports/${payloadSource.id}`, { token: t.second });
    assert.equal(stuck.json.data.can_retry, true);
    const done = await confirm(payloadSource.id, t.second);
    assert.equal(done.status, 'completed', JSON.stringify(done.results));
    const rebuilt = await Property.find({ submissionKey: group.fingerprint }).lean();
    assert.equal(rebuilt.length, 1);
    assert.equal(await PropertyUnit.countDocuments({ property: rebuilt[0]._id }), 4);
    assert.equal(await PropertyUnit.countDocuments({ property: parent._id }), 4);
  });

  test('an admin import is under verification too', async () => {
    const done = await importAll({ properties: [home('ADM-1')] }, t.admin);
    assert.equal((await propertyOf(done, 'ADM-1')).status, 'pending');
  });
});

describe('permissions, privacy and verification', () => {
  let done;
  let parent;

  before(async () => {
    done = await importAll({
      properties: [building('PRIV-1', { title: 'Private Pending Residency', door_number: SECRET.door, survey_number: SECRET.survey, owner_min_price: SECRET.min, price: 8000000, built_up_area: 1400, owner_name: SECRET.owner, authorization_ref: 'AUTH-1' })],
      units: [flat('PRIV-1', 'P-1'), flat('PRIV-1', 'P-2', 4, 1800, { floor_no: 2 })],
      media: [
        { parent: 'PRIV-1', media_type: 'Parent Image', file_name: 'front.png', caption: 'Front' },
        { parent: 'PRIV-1', media_type: 'Unit Image', unit_number: 'p1', file_name: 'p1.png' },
        { parent: 'PRIV-1', media_type: 'Video', url: 'https://www.youtube.com/watch?v=abc12345678' },
      ],
      documents: [
        { parent: 'PRIV-1', document_type: 'Sale Deed', reference: 'SD-1', file_name: 'deed.pdf' },
        { parent: 'PRIV-1', document_type: 'Authorization Letter', reference: 'AUTH-1', file_name: 'auth.pdf' },
      ],
    });
    parent = await propertyOf(done, 'PRIV-1');
  });

  test('16. only listers import, and a batch is visible to its own account only', async () => {
    for (const [token, status] of [[null, 401], [t.buyer, 403], [t.emp, 403], [t.newbie, 403]]) {
      const r = await api('POST', '/property-imports/analyze', { token, body: h.fileForm('file', workbook({ properties: [home('X-1')] }), 'x', 'x.xlsx') });
      assert.equal(r.status, status, r.text);
    }
    for (const token of [t.other, t.admin]) {
      for (const url of [`/property-imports/${done.id}`, `/property-imports/${done.id}/errors`]) assert.equal((await api('GET', url, { token })).status, 404);
      assert.equal((await api('POST', `/property-imports/${done.id}/confirm`, { token, body: { confirm: true, declared: true } })).status, 404);
    }
    assert.equal((await api('GET', '/property-imports', { token: t.other })).json.data.length, 0);
    assert.ok((await api('GET', '/property-imports', { token: t.owner })).json.data.some((b) => b.id === done.id && b.reference.startsWith('IMP-')));
  });

  test('files named in the workbook are attached by upload: pictures public, documents private', async () => {
    assert.equal(done.files.length, 4);
    const file = (name) => done.files.find((f) => f.file_name === name);
    const put = (name, bytes, mime, token = t.owner) => api('POST', `/property-imports/${done.id}/files/${file(name).id}`, { token, body: h.fileForm('file', bytes, mime, name) });
    assert.equal((await put('front.png', h.PNG, 'image/png', t.other)).status, 404);
    assert.equal((await put('front.png', Buffer.from('<html>no</html>'), 'image/png')).status, 400);
    assert.equal((await put('front.png', h.PNG, 'image/png')).status, 201);
    assert.equal((await put('front.png', h.PNG, 'image/png')).status, 409);
    assert.equal((await put('p1.png', h.PNG, 'image/png')).status, 201);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 32)]);
    assert.equal((await put('deed.pdf', pdf, 'application/pdf')).status, 201);

    const fresh = await Property.findById(parent._id).lean();
    assert.match(fresh.coverImage, /\/uploads\/[\w.-]+\.png$/);
    assert.equal(await PropertyImage.countDocuments({ property: parent._id }), 1);
    assert.equal((await PropertyUnit.findOne({ property: parent._id, unitKey: 'P1' }).lean()).images.length, 1);
    const doc = await PropertyDocument.findOne({ property: parent._id }).lean();
    assert.deepEqual([doc.type, doc.status], ['sale_deed', 'uploaded']);
    assert.equal((await api('GET', `/properties/${parent._id}/documents/${doc._id}/file`, { token: t.other })).status, 404);
    assert.equal((await api('GET', `/properties/${parent._id}/documents/${doc._id}/file`)).status, 401);
    const after = await api('GET', `/property-imports/${done.id}`, { token: t.owner });
    assert.equal(after.json.data.files_awaiting, 1);
    assert.ok(!after.text.includes(doc.fileKey));
  });

  test('18, 19. pending imports are private; the owner can still edit and design the microsite', async () => {
    for (const token of [undefined, t.other, t.buyer]) {
      assert.equal((await api('GET', `/properties/${parent._id}`, { token })).status, 404);
      assert.equal((await api('GET', `/properties/${parent._id}/manage`, { token: token || undefined })).status, token ? 404 : 401);
    }
    const search = await api('GET', '/properties?city=Chennai&limit=60');
    assert.ok(!search.text.includes('Private Pending Residency'));
    const manage = await api('GET', `/properties/${parent._id}/manage`, { token: t.owner });
    assert.equal(manage.json.data.location.door_number, SECRET.door);
    assert.equal((await api('PUT', `/properties/${parent._id}`, { token: t.owner, body: { description: 'Updated while pending' } })).status, 200);
    const site = await api('POST', '/microsites', { token: t.owner, body: { property_id: String(parent._id), template_id: 'custom', sections: [{ sectionType: 'hero', sectionData: { title: 'Mine' } }] } });
    assert.equal(site.status, 201, site.text);
    const publish = await api('POST', `/microsites/${site.json.data.id || site.json.data._id}/publish`, { token: t.owner, body: {} });
    assert.ok(publish.status >= 400, 'a pending listing cannot publish its microsite');
    assert.equal((await api('GET', `/properties/${parent._id}/units`)).status, 401);
    for (const token of [t.other, t.buyer, t.outsider]) assert.equal((await api('GET', `/properties/${parent._id}/units`, { token })).status, 404);
  });

  test('17. only the review approves; approval keeps private values private', async () => {
    const self = await api('PUT', `/properties/${parent._id}`, { token: t.owner, body: { status: 'active', is_verified: true, availability: 'available' } });
    assert.equal(self.status, 200);
    assert.equal((await Property.findById(parent._id).lean()).status, 'pending');
    const approve = await api('PUT', `/admin/properties/${parent._id}/review`, { token: t.admin, body: { decision: 'approved', override_reason: 'Checked offline for this test' } });
    assert.equal(approve.status, 200, approve.text);
    assert.equal((await api('GET', `/properties/${parent._id}`)).status, 404, 'approval does not publish');
    assert.equal((await api('POST', `/properties/${parent._id}/publish`, { token: t.owner })).status, 200);
    const open = await api('GET', `/properties/${parent._id}`);
    assert.equal(open.status, 200);
    assert.deepEqual(leaks(open.text), []);
    assert.ok(!open.text.includes('maps.app') && !open.text.includes('import_source') && !open.text.includes('importSource'));
  });
});

describe('unit management', () => {
  let id;
  const url = (tail = '') => `/properties/${id}/units${tail}`;

  before(async () => {
    const done = await importAll({ properties: [building('UM-1', { title: 'Unit Management Towers' })], units: [flat('UM-1', 'M-101', 3, 1450, { floor_no: 1 }), flat('UM-1', 'M-201', 4, 1900, { floor_no: 2 })] });
    id = done.results[0].property;
  });

  test('list, totals and filters', async () => {
    const all = await api('GET', url(), { token: t.owner });
    assert.deepEqual([all.json.summary.total, all.json.summary.available, all.json.can_edit], [2, 2, true]);
    for (const [query, expected] of [['bhk=4', ['M-201']], ['floor=1', ['M-101']], ['min_area=1500', ['M-201']], [`max_price=${1450 * 6000}`, ['M-101']], ['availability=sold', []]]) {
      const r = await api('GET', url(`?${query}`), { token: t.owner });
      assert.deepEqual(r.json.data.map((x) => x.unit_number), expected, query);
    }
    const staff = await api('GET', url(), { token: t.emp });
    assert.deepEqual([staff.status, staff.json.can_edit], [200, false]);
  });

  test('add, edit, duplicate numbers, bulk changes and delete', async () => {
    const add = await api('POST', url(), { token: t.owner, body: { unit_number: 'M-301', bhk: 3, built_up_area: 1500, price: 9000000, property: 'x', createdBy: u.other._id } });
    assert.equal(add.status, 201, add.text);
    assert.equal(String((await PropertyUnit.findById(add.json.data.id).lean()).createdBy), String(u.owner._id));
    assert.equal((await api('POST', url(), { token: t.owner, body: { unit_number: 'm 301', bhk: 2, built_up_area: 900, price: 5 } })).status, 409);
    assert.equal((await api('POST', url(), { token: t.owner, body: { unit_number: 'M-302', bhk: 2, built_up_area: 900 } })).status, 422);
    assert.equal((await api('PUT', url(`/${add.json.data.id}`), { token: t.owner, body: { unit_number: 'M-101' } })).status, 409);
    const edit = await api('PUT', url(`/${add.json.data.id}`), { token: t.owner, body: { availability: 'booked', facing: 'East' } });
    assert.deepEqual([edit.json.data.availability, edit.json.data.facing], ['booked', 'East']);
    assert.equal((await api('PUT', url(`/${add.json.data.id}`), { token: t.owner, body: { price: '' } })).status, 422);

    const ids = (await PropertyUnit.find({ property: id }).lean()).map((x) => String(x._id));
    const bulk = await api('POST', url('/bulk'), { token: t.owner, body: { ids, availability: 'reserved', price: 7777000 } });
    assert.equal(bulk.json.updated, 3);
    assert.equal(await PropertyUnit.countDocuments({ property: id, availability: 'reserved', price: 7777000 }), 3);
    const foreign = await PropertyUnit.findOne({ property: { $ne: id } }).lean();
    assert.equal((await api('POST', url('/bulk'), { token: t.owner, body: { ids: [ids[0], String(foreign._id)], availability: 'sold' } })).status, 404);

    for (const [token, status] of [[t.other, 404], [t.emp, 403]]) {
      assert.equal((await api('DELETE', url(`/${ids[0]}`), { token })).status, status);
      assert.equal((await api('POST', url(), { token, body: { unit_number: 'Z', bhk: 1, built_up_area: 1, price: 1 } })).status, status);
    }
    assert.equal((await api('DELETE', url(`/${ids[0]}`), { token: t.owner })).status, 200);
    assert.equal(await PropertyUnit.countDocuments({ property: id }), 2);
  });

  test('units are only for apartments, and go when the listing is deleted', async () => {
    const villa = await h.makeProperty(u.owner, { propertyType: 'villa' });
    assert.equal((await api('POST', `/properties/${villa._id}/units`, { token: t.owner, body: { unit_number: '1', bhk: 1, built_up_area: 100, price: 1 } })).status, 409);
    assert.equal((await api('DELETE', `/properties/${id}`, { token: t.owner })).status, 200);
    assert.equal(await PropertyUnit.countDocuments({ property: id }), 0);
  });

  test('20. posting a property by hand works as before', async () => {
    const r = await api('POST', '/properties', { token: t.owner, body: { title: 'Hand posted regression home', purpose: 'sale', property_type: 'villa', price: 4000000, locality: 'Adyar', city: 'Chennai', built_up_area: 900 } });
    assert.equal(r.status, 201, r.text);
    const saved = await Property.findById(r.json.data.id).lean();
    assert.deepEqual([saved.status, saved.importSource], ['pending', undefined]);
  });
});
