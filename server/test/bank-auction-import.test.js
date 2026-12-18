// Bulk import of bank auction listings from Excel / CSV, end to end on the real
// app and a throwaway database: the file checks, column mapping, row checks,
// duplicates, quota, retry, and that nothing is ever published or approved
// by an import.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const { BankAuctionProperty, AdminVerificationLog } = require('../src/models/BankAuction');
const { BankAuctionImport, BankAuctionImportRow } = require('../src/models/BankAuctionImport');
const { SubscriptionPlan, UserSubscription, QuotaTransaction } = require('../src/models/Subscription');
const { grantPlan } = require('../src/services/subscription');
const { writeWorkbook, readWorkbook } = require('../src/utils/xlsx');
const fields = require('../src/services/bankAuctionImport/fields');
const runner = require('../src/services/bankAuctionImport/run');

const t = {}; const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
let plan;
let seq = 0;

const HEAD = fields.FIELDS.map((d) => d.header);
const rowOf = (over = {}) => {
  seq += 1;
  const base = { ...fields.EXAMPLE_ROW, notice_number: `NOTICE/${seq}/2027`, title: `Flat number ${seq} in Adyar, Chennai`, bank_name: 'Import Test Bank' };
  const merged = { ...base, ...over };
  return fields.FIELDS.map((d) => merged[d.key] ?? '');
};
// written raw on purpose: toCsv would defang a leading = and hide what a hostile file looks like
const rawCsv = (rows) => Buffer.from(`${rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`, 'utf8');
const csv = (rows, head = HEAD) => rawCsv([head, ...rows]);
const xlsx = (rows, head = HEAD) => writeWorkbook([{ name: 'Auctions', rows: [head, ...rows] }]);
// a ZIP holding every picture the rows name in their "Image Files" column
const zipFor = (rows = [], head = HEAD) => {
  const at = head.indexOf('Image Files');
  const names = new Set(at < 0 ? [] : rows.flatMap((r) => String(r[at]).split(';').map((n) => n.trim())));
  return h.zipOf([...names].filter((n) => /^[\w .-]+\.(jpe?g|png|webp)$/i.test(n)).map((n) => [`media/${n}`, h.bytesFor(n)]));
};
const send = (token, bytes, name, mime = 'text/csv', zip = zipFor()) => api('POST', '/bank-auction-imports', { token, body: h.importForm(bytes, mime, name, zip) });
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const upload = async (token, rows, { name = 'auctions.csv', head } = {}) => ok(await send(token, name.endsWith('.xlsx') ? xlsx(rows, head) : csv(rows, head), name, name.endsWith('.xlsx') ? XLSX_MIME : 'text/csv', zipFor(rows, head || HEAD)), 201).data;
const rowsOf = async (token, id, filter = 'all') => ok(await api('GET', `/bank-auction-imports/${id}/rows?filter=${filter}&limit=100`, { token }));
const confirm = (token, id) => api('POST', `/bank-auction-imports/${id}/confirm`, { token, body: { confirm: true, declared: true } });
const finish = async (token, id) => {
  for (let i = 0; i < 150; i += 1) {
    const b = ok(await api('GET', `/bank-auction-imports/${id}`, { token })).data;
    if (!['processing', 'validated'].includes(b.status)) return b;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the import did not finish');
};
const used = async (user) => (await UserSubscription.findOne({ user: user._id }).lean()).bankAuctionUsed;
const sub = async (user, quota) => { const p = await SubscriptionPlan.create({ name: `Plan ${quota}`, slug: `p-${quota}-${Math.random().toString(36).slice(2, 7)}`, features: { bankAuctionListings: true }, bankAuctionQuota: quota }); await grantPlan({ userId: user._id, plan: p }); };

before(async () => {
  await h.start();
  await Promise.all([BankAuctionProperty.init(), BankAuctionImport.init(), BankAuctionImportRow.init(), QuotaTransaction.init(), SubscriptionPlan.init()]);
  u.admin = await h.makeUser('admin');
  u.owner = await h.makeUser('owner');
  u.agent = await h.makeUser('agent');
  u.other = await h.makeUser('owner');
  u.nosub = await h.makeUser('owner');
  u.buyer = await h.makeUser('buyer');
  u.pending = await h.makeUser('owner', { approvalStatus: 'pending' });
  plan = await SubscriptionPlan.create({ name: 'Test plan', slug: 'test-plan', features: { bankAuctionListings: true }, bankAuctionQuota: 800, periodDays: 365 });
  for (const k of ['owner', 'agent', 'other', 'pending']) await grantPlan({ userId: u[k]._id, plan });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(h.stop);

describe('templates and permissions', () => {
  test('both templates download, with every column and an example row', async () => {
    const x = await fetch(`${h.baseUrl()}/bank-auction-imports/template`, { headers: { Authorization: `Bearer ${t.owner}`, 'X-Forwarded-For': '10.0.0.1' } });
    assert.equal(x.status, 200);
    const book = readWorkbook(Buffer.from(await x.arrayBuffer()));
    assert.deepEqual([...book.keys()], ['Instructions', 'Field guide', 'Auctions', 'Media', 'Documents', 'Example']);
    assert.equal(book.get('Auctions')[0].cells.length, fields.FIELDS.length);
    assert.equal(book.get('Example').length, 2);
    const c = await fetch(`${h.baseUrl()}/bank-auction-imports/template?format=csv`, { headers: { Authorization: `Bearer ${t.owner}`, 'X-Forwarded-For': '10.0.0.1' } });
    const text = await c.text();
    assert.match(c.headers.get('content-type'), /text\/csv/);
    assert.ok(text.includes('Bank Name *') && text.includes('EXAMPLE-DELETE-THIS-ROW'));
  });

  test('only accounts that may submit bank auctions can import; a plan is needed', async () => {
    assert.equal((await send(undefined, csv([rowOf()]), 'a.csv')).status, 401);
    for (const who of ['buyer', 'admin']) assert.equal((await send(t[who], csv([rowOf()]), 'a.csv')).status, 403, who);
    assert.equal((await send(t.pending, csv([rowOf()]), 'a.csv')).status, 403, 'an account still under verification');
    const r = await send(t.nosub, csv([rowOf()]), 'a.csv');
    assert.equal(r.status, 403); assert.equal(r.json.code, 'NO_SUBSCRIPTION');
    assert.equal((await api('GET', '/bank-auction-imports', { token: t.buyer })).status, 403);
  });

  test('another account cannot see, change, import or download someone else\'s batch', async () => {
    const b = await upload(t.owner, [rowOf()]);
    for (const [m, p, body] of [['GET', ''], ['GET', '/rows'], ['GET', '/report?type=all'], ['PUT', '/mapping', { mapping: {} }], ['POST', '/confirm', { confirm: true, declared: true }], ['DELETE', '']]) {
      assert.equal((await api(m, `/bank-auction-imports/${b.id}${p}`, { token: t.other, body })).status, 404, `${m} ${p}`);
    }
    assert.equal((await api('GET', '/bank-auction-imports', { token: t.other })).json.data.some((x) => x.id === b.id), false);
  });
});

describe('uploading', () => {
  test('a valid CSV is read, mapped by name and checked', async () => {
    const b = await upload(t.owner, [rowOf(), rowOf()]);
    assert.equal(b.status, 'validated');
    assert.equal(b.totals.rows, 2); assert.equal(b.totals.valid, 2);
    assert.deepEqual(b.missing, []);
    assert.equal(b.quota.willUse, 2); assert.equal(b.quota.enough, true);
  });

  test('a valid XLSX is read the same way', async () => {
    const b = await upload(t.owner, [rowOf(), rowOf(), rowOf()], { name: 'auctions.xlsx' });
    assert.equal(b.fileType, 'xlsx'); assert.equal(b.totals.valid, 3);
  });

  test('files that are not what they claim, or not allowed, are refused', async () => {
    assert.equal((await send(t.owner, Buffer.from('hello'), 'a.txt', 'text/plain')).status, 400);
    assert.equal((await send(t.owner, Buffer.from('not a zip at all'), 'a.xlsx', XLSX_MIME)).status, 400);
    assert.equal((await send(t.owner, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300, 1)]), 'a.csv')).status, 400);
    assert.equal((await send(t.owner, Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]), 'a.csv')).status, 400);
    assert.equal((await send(t.owner, Buffer.alloc(0), 'a.csv')).status, 400);
    assert.equal((await send(t.owner, Buffer.from(`${HEAD.join(',')}\r\n`), 'a.csv')).status, 422, 'headings only');
    assert.equal((await send(t.owner, Buffer.from('Bank Name,"unclosed\n1,2'), 'a.csv')).status, 400);
    assert.equal((await api('POST', '/bank-auction-imports', { token: t.owner, body: new FormData() })).status, 400);
  });

  test('a file over the row limit is refused; 500 rows are accepted', async () => {
    const big = Array.from({ length: 501 }, () => rowOf());
    const r = await send(t.owner, csv(big), 'big.csv');
    assert.equal(r.status, 422); assert.match(r.json.message, /500/);
    const fine = await upload(t.owner, big.slice(0, 500), { name: 'fine.csv' });
    assert.equal(fine.totals.valid, 500);
  });

  test('missing required columns are listed and block the import until mapped', async () => {
    const head = HEAD.map((x) => (x === 'Bank Branch' ? 'Branch of bank??' : x));
    const b = await upload(t.owner, [rowOf()], { head });
    assert.equal(b.status, 'uploaded');
    assert.deepEqual(b.missing.map((m) => m.key), ['bank_branch']);
    assert.equal((await confirm(t.owner, b.id)).status, 409, 'cannot import before the columns match');
    const idx = head.indexOf('Branch of bank??');
    const bad = await api('PUT', `/bank-auction-imports/${b.id}/mapping`, { token: t.owner, body: { mapping: { ...Object.fromEntries(Object.entries(b.mapping)), bank_branch: null } } });
    assert.equal(bad.status, 422); assert.equal(bad.json.missing[0].key, 'bank_branch');
    const good = ok(await api('PUT', `/bank-auction-imports/${b.id}/mapping`, { token: t.owner, body: { mapping: { ...b.mapping, bank_branch: idx } } })).data;
    assert.equal(good.status, 'validated'); assert.equal(good.totals.valid, 1); assert.deepEqual(good.missing, []);
  });

  test('every row is checked on the server, with row-specific messages', async () => {
    const b = await upload(t.owner, [
      rowOf({ reserve_price: 'lots' }), rowOf({ auction_date: '31/02/2027' }), rowOf({ auction_time: '25:99' }), rowOf({ official_url: 'ftp://x.example' }),
      rowOf({ official_url: 'http://localhost/a' }), rowOf({ property_type: 'Spaceship' }), rowOf({ possession: 'Whenever' }), rowOf({ bank_branch: '' }),
      rowOf({ emd_amount: '99999999' }), rowOf({ contact_email: 'nope' }), rowOf({ document_urls: 'javascript:alert(1)' }), rowOf({ pincode: '12' }),
      rowOf({ title: 'x'.repeat(250) }), rowOf({ latitude: '95', longitude: '10' }), rowOf({ notice_number: '' }),
      rowOf(), // the one good row
    ]);
    assert.equal(b.totals.invalid, 15); assert.equal(b.totals.valid, 1);
    const rows = (await rowsOf(t.owner, b.id, 'invalid')).data;
    const msg = (i) => rows[i].errors.map((e) => `${e.field}: ${e.message}`).join(' | ');
    assert.match(msg(0), /reserve_price/); assert.match(msg(1), /auction_date.*real/); assert.match(msg(2), /auction_time/);
    assert.match(msg(3), /official_url/); assert.match(msg(4), /official_url/); assert.match(msg(5), /property_type/);
    assert.match(msg(6), /possession/); assert.match(msg(7), /bank_branch.*required/); assert.match(msg(8), /emd_amount.*reserve/);
    assert.match(msg(9), /contact_email/); assert.match(msg(10), /document_urls/); assert.match(msg(11), /pincode/);
    assert.match(msg(12), /title.*Too long/); assert.match(msg(13), /latitude|longitude/); assert.match(msg(14), /notice_number.*required/);
  });

  test('a cell that could run as a formula is refused, and shows up escaped in a report', async () => {
    const b = await upload(t.owner, [rowOf({ title: '=HYPERLINK("http://evil.example","click")' }), rowOf({ description: '@SUM(1+1)' }), rowOf({ bank_branch: '-2+3' })]);
    assert.equal(b.totals.invalid, 3);
    const r = await fetch(`${h.baseUrl()}/bank-auction-imports/${b.id}/report?type=failed&format=csv`, { headers: { Authorization: `Bearer ${t.owner}`, 'X-Forwarded-For': '10.0.0.1' } });
    const text = await r.text();
    assert.equal(r.status, 200);
    assert.ok(text.includes("'=HYPERLINK"), 'the formula is defanged in the file');
    assert.ok(!/(^|,)"?=HYPERLINK/m.test(text));
  });

  test('the template\'s own example row is refused, not imported', async () => {
    const b = await upload(t.owner, [fields.FIELDS.map((d) => (d.key === 'notice_number' ? fields.EXAMPLE_MARK : fields.EXAMPLE_ROW[d.key]))]);
    assert.equal(b.totals.invalid, 1);
    assert.match((await rowsOf(t.owner, b.id, 'invalid')).data[0].details, /example row/i);
  });

  test('an invalid row can be corrected in the preview, then imports', async () => {
    const b = await upload(t.agent, [rowOf({ reserve_price: 'abc' }), rowOf()]);
    assert.equal(b.totals.invalid, 1);
    const bad = (await rowsOf(t.agent, b.id, 'invalid')).data[0];
    const fix = ok(await api('PUT', `/bank-auction-imports/${b.id}/rows/${bad.row}`, { token: t.agent, body: { values: { reserve_price: '₹55,00,000' } } }));
    assert.equal(fix.data.row.status, 'valid'); assert.equal(fix.data.totals.valid, 2);
    assert.equal((await api('PUT', `/bank-auction-imports/${b.id}/rows/9999`, { token: t.agent, body: { values: {} } })).status, 404);
    assert.equal((await api('PUT', `/bank-auction-imports/${b.id}/rows/${bad.row}`, { token: t.agent, body: { values: { reserve_price: 'zzz' } } })).json.data.row.status, 'invalid');
  });
});

describe('duplicates', () => {
  test('a repeat inside the file is held back; the first stays', async () => {
    const dup = rowOf();
    const same = dup.slice();
    same[HEAD.indexOf('Bank Name')] = '  import TEST bank ';
    same[HEAD.indexOf('Auction Notice Number')] = dup[HEAD.indexOf('Auction Notice Number')].toLowerCase().replace(/\//g, ' - ');
    const b = await upload(t.owner, [dup, same, rowOf()]);
    assert.equal(b.totals.duplicate, 1); assert.equal(b.totals.valid, 2);
    const d = (await rowsOf(t.owner, b.id, 'duplicate')).data[0];
    assert.equal(d.duplicate.kind, 'file'); assert.match(d.details, /row/);
  });

  test('an auction already on RNI is a duplicate and is never overwritten', async () => {
    const first = rowOf();
    const b1 = await upload(t.owner, [first]);
    ok(await confirm(t.owner, b1.id), 202);
    assert.equal((await finish(t.owner, b1.id)).status, 'completed');
    const before = await BankAuctionProperty.findOne({ 'importMeta.batch': b1.id }).lean();
    const again = first.slice(); again[HEAD.indexOf('Reserve Price')] = '9999999'; again[HEAD.indexOf('Property Title')] = 'Changed title that must not overwrite';
    const b2 = await upload(t.other, [again]); // even another account cannot list the same auction twice
    assert.equal(b2.totals.duplicate, 1);
    assert.equal((await rowsOf(t.other, b2.id, 'duplicate')).data[0].duplicate.kind, 'existing');
    assert.equal((await confirm(t.other, b2.id)).status, 409, 'nothing valid to import');
    const after = await BankAuctionProperty.findOne({ _id: before._id }).lean();
    assert.equal(after.property.title, before.property.title); assert.equal(after.financial.reservePrice, before.financial.reservePrice);
    assert.equal(await BankAuctionProperty.countDocuments({ dedupeKey: before.dedupeKey }), 1);
  });
});

describe('importing', () => {
  test('imported listings wait for verification: never published, quota used, history written', async () => {
    const owner = await h.makeUser('owner'); await sub(owner, 10); const tok = await h.login(owner);
    const b = await upload(tok, [rowOf(), rowOf()]);
    const r = ok(await confirm(tok, b.id), 202);
    assert.equal(r.data.status, 'processing');
    const done = await finish(tok, b.id);
    assert.equal(done.status, 'completed'); assert.equal(done.totals.imported, 2);
    const listings = await BankAuctionProperty.find({ submittedBy: owner._id }).lean();
    assert.equal(listings.length, 2);
    for (const l of listings) {
      assert.equal(l.verificationStatus, 'PENDING'); assert.equal(l.publicationStatus, 'UNPUBLISHED'); assert.ok(l.submittedAt);
      assert.equal(l.importMeta.reference, done.reference); assert.equal(l.submitter.type, 'PROPERTY_OWNER');
      assert.equal(l.property.category, 'RESIDENTIAL'); assert.equal(l.legal.possessionStatus, 'SYMBOLIC'); assert.equal(l.auction.time, '11:00');
      assert.equal(l.slug, undefined, 'no public address until approval');
      assert.ok(l.bank.bank, 'the bank master list was used');
      assert.deepEqual(l.importMeta.documentUrls, ['https://bank.example/notice.pdf']);
      assert.equal((await AdminVerificationLog.find({ listing: l._id, action: 'IMPORTED' })).length, 1);
      assert.ok(await QuotaTransaction.findOne({ key: `reserve:${l._id}` }));
    }
    assert.equal(await used(owner), 2);
    const pub = await api('GET', '/public/bank-auctions?limit=100');
    assert.equal(pub.json.data.some((x) => listings.some((l) => String(l._id) === x.id)), false, 'not on the public site');
    // a second confirm of a finished batch does nothing
    assert.equal((await confirm(tok, b.id)).status, 409);
    assert.equal(await used(owner), 2);
  });

  test('a double click imports once', async () => {
    const owner = await h.makeUser('owner'); await sub(owner, 10); const tok = await h.login(owner);
    const b = await upload(tok, [rowOf(), rowOf(), rowOf()]);
    const [x, y] = await Promise.all([confirm(tok, b.id), confirm(tok, b.id)]);
    assert.deepEqual([x.status, y.status].sort(), [202, 409]);
    assert.equal((await finish(tok, b.id)).totals.imported, 3);
    assert.equal(await BankAuctionProperty.countDocuments({ submittedBy: owner._id }), 3);
    assert.equal(await used(owner), 3);
  });

  test('an import larger than the remaining quota is refused outright and creates nothing', async () => {
    const owner = await h.makeUser('owner'); await sub(owner, 2); const tok = await h.login(owner);
    const b = await upload(tok, [rowOf(), rowOf(), rowOf()]);
    assert.equal(b.quota.remaining, 2); assert.equal(b.quota.willUse, 3); assert.equal(b.quota.enough, false);
    const r = await confirm(tok, b.id);
    assert.equal(r.status, 403); assert.equal(r.json.code, 'QUOTA_EXCEEDED'); assert.match(r.json.message, /needs 3.*2 left/);
    assert.equal(await BankAuctionProperty.countDocuments({ submittedBy: owner._id }), 0);
    assert.equal(await used(owner), 0);
    // removing one row makes it fit
    const rows = (await rowsOf(tok, b.id)).data;
    ok(await api('PUT', `/bank-auction-imports/${b.id}/rows/${rows[2].row}`, { token: tok, body: { values: { bank_name: '' } } }));
    ok(await confirm(tok, b.id), 202);
    assert.equal((await finish(tok, b.id)).totals.imported, 2);
    assert.equal(await used(owner), 2);
  });

  test('a partial failure is reported, only failed rows are retried, and nothing is imported twice', async () => {
    const owner = await h.makeUser('owner'); await sub(owner, 5); const tok = await h.login(owner);
    const b = await upload(tok, [rowOf(), rowOf(), rowOf()]);
    // the plan runs short after the preview was checked (someone else used the units meanwhile)
    await UserSubscription.updateOne({ user: owner._id }, { $set: { bankAuctionUsed: 4 } });
    const batch = await BankAuctionImport.findById(b.id);
    const claimed = await runner.claim(batch, 3);
    assert.ok(claimed);
    const out = await runner.run(batch._id, owner);
    assert.equal(out.status, 'partial'); assert.equal(out.totals.imported, 1); assert.equal(out.totals.failed, 2);
    const view = ok(await api('GET', `/bank-auction-imports/${b.id}`, { token: tok })).data;
    assert.equal(view.canRetry, true);
    const failed = (await rowsOf(tok, b.id, 'failed')).data;
    assert.equal(failed.length, 2); assert.match(failed[0].message, /no Bank Auction listings left/);
    assert.equal(await BankAuctionProperty.countDocuments({ submittedBy: owner._id }), 1);
    assert.equal(await used(owner), 5);
    // not enough quota for the retry yet
    assert.equal((await confirm(tok, b.id)).status, 403);
    await UserSubscription.updateOne({ user: owner._id }, { $set: { bankAuctionUsed: 1, bankAuctionQuota: 10 } });
    ok(await confirm(tok, b.id), 202);
    const done = await finish(tok, b.id);
    assert.equal(done.status, 'completed'); assert.equal(done.totals.imported, 3); assert.equal(done.totals.failed, 0);
    assert.equal(await BankAuctionProperty.countDocuments({ submittedBy: owner._id }), 3, 'no duplicate listings from the retry');
    const rows = await BankAuctionImportRow.find({ batch: b.id }).lean();
    assert.equal(new Set(rows.map((r) => String(r.listing))).size, 3);
  });

  test('a crash between saving a listing and noting it is finished, not repeated, by a retry', async () => {
    const owner = await h.makeUser('owner'); await sub(owner, 5); const tok = await h.login(owner);
    const b = await upload(tok, [rowOf()]);
    ok(await confirm(tok, b.id), 202);
    await finish(tok, b.id);
    // pretend the run stopped after saving the listing and before saying so
    await BankAuctionImportRow.updateOne({ batch: b.id }, { $set: { status: 'importing' }, $unset: { listing: 1 } });
    await BankAuctionImport.updateOne({ _id: b.id }, { $set: { status: 'processing', heartbeatAt: new Date(Date.now() - 10 * 60 * 1000) } });
    ok(await confirm(tok, b.id), 202);
    assert.equal((await finish(tok, b.id)).totals.imported, 1);
    assert.equal(await BankAuctionProperty.countDocuments({ submittedBy: owner._id }), 1);
    assert.equal(await used(owner), 1);
  });

  test('a batch can be discarded before it starts, not after', async () => {
    const b = await upload(t.agent, [rowOf()]);
    ok(await api('DELETE', `/bank-auction-imports/${b.id}`, { token: t.agent }));
    assert.equal((await api('GET', `/bank-auction-imports/${b.id}`, { token: t.agent })).status, 404);
    assert.equal(await BankAuctionImportRow.countDocuments({ batch: b.id }), 0);
  });
});

describe('pictures', () => {
  const JPG = h.JPEG; const PNG = h.PNG;
  const photo = (token, id, row, name, bytes = JPG, mime = 'image/jpeg') => api('POST', `/bank-auction-imports/${id}/images`, { token, body: h.fileForm('file', bytes, mime, name, { row: String(row) }) });
  let owner; let tok; let batch; let listings; let fromZip;
  // a listing as an import made it before ZIPs: its pictures still to be uploaded by hand
  const awaitPictures = (l) => BankAuctionProperty.updateOne({ _id: l._id }, {
    $set: { 'property.images': l.property.images.filter((u) => !u.includes('/uploads/')) }, $unset: { 'importMeta.imageFilesDone': 1 },
  });
  before(async () => {
    owner = await h.makeUser('owner'); await sub(owner, 10); tok = await h.login(owner);
    batch = await upload(tok, [
      rowOf({ image_urls: 'https://images.example.org/a.jpg https://images.example.org/b.png', image_files: 'front.jpg; Hall View.PNG' }),
      rowOf({ image_urls: '', image_files: '' }),
      rowOf({ image_urls: 'ftp://x.example/a.jpg' }), rowOf({ image_files: '../../etc/passwd' }), rowOf({ image_files: 'notes.txt' }), rowOf({ image_files: 'a.jpg; A.JPG' }),
    ]);
    ok(await confirm(tok, batch.id), 202);
    await finish(tok, batch.id);
    fromZip = await BankAuctionProperty.find({ submittedBy: owner._id }).sort({ 'importMeta.row': 1 }).lean();
    await awaitPictures(fromZip[0]);
    listings = await BankAuctionProperty.find({ submittedBy: owner._id }).sort({ 'importMeta.row': 1 }).lean();
  });

  test('image links are checked and saved with the listing; bad links and file names are refused row by row', async () => {
    assert.equal(batch.totals.invalid, 4); assert.equal(batch.totals.valid, 2);
    assert.equal(fromZip[0].property.images.length, 4, 'the ZIP pictures and the two links');
    assert.match(fromZip[0].property.images[0], /\/uploads\/\d+-[0-9a-f]{24}\.jpg$/);
    assert.deepEqual(fromZip[0].importMeta.imageFilesDone, ['front.jpg', 'Hall View.PNG']);
    assert.deepEqual(listings[0].property.images, ['https://images.example.org/a.jpg', 'https://images.example.org/b.png']);
    assert.deepEqual(listings[0].importMeta.imageFiles, ['front.jpg', 'Hall View.PNG']);
    assert.equal(listings[1].property.images.length, 0);
    const bad = (await rowsOf(tok, batch.id, 'invalid')).data.map((r) => r.errors.map((e) => e.field).join());
    assert.deepEqual(bad, ['image_urls', 'image_files', 'image_files', 'image_files']);
  });

  test('the sheet\'s file names are listed, and a picture is attached to the right listing by name', async () => {
    const list = ok(await api('GET', `/bank-auction-imports/${batch.id}/images`, { token: tok }));
    assert.equal(list.awaiting, 2); assert.deepEqual(list.data.map((i) => i.fileName), ['front.jpg', 'Hall View.PNG']);
    const row = listings[0].importMeta.row;
    ok(await photo(tok, batch.id, row, 'FRONT.JPG'), 201); // names match regardless of case
    ok(await photo(tok, batch.id, row, 'Hall View.PNG', PNG, 'image/png'), 201);
    const after = await BankAuctionProperty.findById(listings[0]._id).lean();
    assert.equal(after.property.images.length, 4);
    assert.match(after.property.images[2], /\/uploads\/\d+-[0-9a-f]{24}\.jpg$/);
    assert.match(after.property.images[3], /\.png$/, 'stored as what the bytes are');
    assert.equal(ok(await api('GET', `/bank-auction-imports/${batch.id}/images`, { token: tok })).awaiting, 0);
    assert.equal(after.verificationStatus, 'PENDING'); assert.equal(after.publicationStatus, 'UNPUBLISHED');
  });

  test('the same picture is not attached twice; other names, other rows, fake pictures and other accounts are refused', async () => {
    const row = listings[0].importMeta.row;
    assert.equal((await photo(tok, batch.id, row, 'front.jpg')).status, 409);
    assert.equal((await photo(tok, batch.id, row, 'other.jpg')).status, 404, 'not named by the sheet');
    assert.equal((await photo(tok, batch.id, listings[1].importMeta.row, 'front.jpg')).status, 404, 'named for another row');
    assert.equal((await photo(tok, batch.id, 999, 'front.jpg')).status, 404);
    const odd = await h.makeUser('owner'); await sub(odd, 5); const ot = await h.login(odd);
    assert.equal((await photo(ot, batch.id, row, 'front.jpg')).status, 404, 'someone else\'s batch');
    const b2 = await upload(tok, [rowOf({ image_files: 'x.jpg' })]); ok(await confirm(tok, b2.id), 202); await finish(tok, b2.id);
    const made = await BankAuctionProperty.findOne({ 'importMeta.batch': b2.id }).lean();
    const r2 = made.importMeta.row;
    await awaitPictures(made);
    const fake = await photo(tok, b2.id, r2, 'x.jpg', Buffer.from('this is plainly not a picture at all'), 'image/jpeg');
    assert.equal(fake.status, 400); assert.match(fake.json.message, /not a JPG, PNG or WEBP/);
    const l2 = await BankAuctionProperty.findOne({ 'importMeta.batch': b2.id }).lean();
    assert.equal(l2.property.images.length, 1, 'only the sheet\'s own link, nothing from the refused file'); assert.deepEqual(l2.importMeta.imageFilesDone || [], [], 'a refused picture is not marked done');
    ok(await photo(tok, b2.id, r2, 'x.jpg'), 201);
  });

  test('pictures alone do not let a listing be approved; the notice documents are still needed', async () => {
    const CHECKLIST = Object.fromEntries(['submitterIdentity', 'bankDetails', 'bankOfficialAuthorization', 'auctionReference', 'auctionNotice', 'auctionDates', 'reservePrice', 'emdAmount', 'propertyInformation', 'location', 'possession', 'supportingDocuments', 'officialUrl'].map((k) => [k, true]));
    const r = await api('POST', `/admin/bank-auctions/${listings[0]._id}/approve`, { token: t.admin, body: { checklist: CHECKLIST } });
    assert.equal(r.status, 422); assert.match(r.json.message, /notice/i);
    const d = ok(await api('GET', `/admin/bank-auctions/${listings[0]._id}`, { token: t.admin })).data;
    assert.deepEqual(d.imported.imageFilesDone.sort(), ['Hall View.PNG', 'front.jpg'].sort());
  });
});

describe('history, reports and the administrator', () => {
  let batch; let owner; let tok;
  before(async () => {
    owner = await h.makeUser('owner'); await sub(owner, 10); tok = await h.login(owner);
    batch = await upload(tok, [rowOf(), rowOf({ reserve_price: 'oops' }), rowOf()], { name: 'history.xlsx' });
    ok(await confirm(tok, batch.id), 202);
    batch = await finish(tok, batch.id);
  });

  test('the submitter sees the batch in their history with its counts', async () => {
    const list = ok(await api('GET', '/bank-auction-imports', { token: tok })).data;
    const mine = list.find((x) => x.id === batch.id);
    assert.equal(mine.fileName, 'history.xlsx'); assert.equal(mine.totals.imported, 2); assert.equal(mine.totals.invalid, 1);
    assert.match(mine.reference, /^BAI-\d{8}-[0-9A-F]{8}$/);
  });

  test('the failed-rows and duplicate reports download with the reasons', async () => {
    const r = await fetch(`${h.baseUrl()}/bank-auction-imports/${batch.id}/report?type=failed`, { headers: { Authorization: `Bearer ${tok}`, 'X-Forwarded-For': '10.0.0.1' } });
    assert.equal(r.status, 200);
    const book = readWorkbook(Buffer.from(await r.arrayBuffer()));
    const rows = book.get('Report');
    assert.equal(rows.length, 2); assert.equal(rows[1].cells[1], 'Invalid'); assert.match(rows[1].cells[2], /rupees|number/);
    assert.equal((await api('GET', `/bank-auction-imports/${batch.id}/report?type=nonsense`, { token: tok })).status, 400);
  });

  test('administrators see every batch with its rows and the original data, and imported listings are marked', async () => {
    const all = ok(await api('GET', '/admin/bank-auctions/imports', { token: t.admin })).data;
    const found = all.find((x) => x.id === batch.id);
    assert.equal(found.uploadedBy.id, String(owner._id));
    const one = ok(await api('GET', `/admin/bank-auctions/imports/${batch.id}`, { token: t.admin })).data;
    assert.equal(one.verification.PENDING, 2);
    const rows = ok(await api('GET', `/admin/bank-auctions/imports/${batch.id}/rows`, { token: t.admin })).data;
    assert.equal(rows.length, 3);
    assert.equal(rows[0].original['Bank Name'], 'Import Test Bank');
    assert.equal(rows[0].listing.verificationStatus, 'PENDING');
    for (const who of ['owner', 'buyer']) assert.equal((await api('GET', '/admin/bank-auctions/imports', { token: t[who] })).status, 403);
    const list = ok(await api('GET', '/admin/bank-auctions?tab=pending&imported=1', { token: t.admin }));
    assert.ok(list.data.length >= 1 && list.data.every((x) => x.imported));
    const id = rows[0].listing.id;
    const d = ok(await api('GET', `/admin/bank-auctions/${id}`, { token: t.admin })).data;
    assert.equal(d.imported.reference, batch.reference); assert.equal(d.imported.contactPerson, 'Mr Raman');
    assert.equal(d.submittedBy.id, String(owner._id));
  });

  test('an imported listing cannot be approved or published until it is complete; corrections can be requested', async () => {
    const id = (await BankAuctionProperty.findOne({ 'importMeta.batch': batch.id }).lean())._id;
    const CHECKLIST = Object.fromEntries(['submitterIdentity', 'bankDetails', 'bankOfficialAuthorization', 'auctionReference', 'auctionNotice', 'auctionDates', 'reservePrice', 'emdAmount', 'propertyInformation', 'location', 'possession', 'supportingDocuments', 'officialUrl'].map((k) => [k, true]));
    const approve = await api('POST', `/admin/bank-auctions/${id}/approve`, { token: t.admin, body: { checklist: CHECKLIST } });
    assert.equal(approve.status, 422, 'no notice documents or photos yet');
    assert.equal((await BankAuctionProperty.findById(id).lean()).publicationStatus, 'UNPUBLISHED');
    ok(await api('POST', `/admin/bank-auctions/${id}/request-corrections`, { token: t.admin, body: { comments: [{ comment: 'Upload the auction notice and photos' }] } }));
    assert.equal((await BankAuctionProperty.findById(id).lean()).verificationStatus, 'CORRECTION_REQUIRED');
    // the submitter can now complete it through the normal editing flow
    ok(await api('PUT', `/bank-auctions/${id}`, { token: tok, body: { property: { images: ['https://images.example.org/a.jpg'] } } }));
  });
});
