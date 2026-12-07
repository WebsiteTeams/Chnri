// Bank auction properties, end to end on the real app and a throwaway database:
// who may submit and how many, what the public can and cannot see, the review
// workflow, the quota rules and the lifecycle of an auction.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { api } = h;
const { BankAuctionProperty, AuctionDocument, AdminVerificationLog } = require('../src/models/BankAuction');
const { SubscriptionPlan, UserSubscription, QuotaTransaction } = require('../src/models/Subscription');
const { grantPlan } = require('../src/services/subscription');
const life = require('../src/services/bankAuction/lifecycle');
const Lead = require('../src/models/Lead');

const t = {}; const u = {};
const ok = (r, status = 200) => { assert.equal(r.status, status, `${r.status} ${r.text}`); return r.json; };
const PDF = Buffer.from('%PDF-1.4\n% a test notice, not a real one\n1 0 obj <<>> endobj\n');
let seq = 0;

const payload = (over = {}) => {
  seq += 1;
  const base = {
    submitter: { type: 'PROPERTY_OWNER', contactName: 'Asha Rao', mobileNumber: '9876500001', email: 'asha@test.local' },
    bank: { name: `Test Bank ${seq}`, branchName: 'Adyar Branch', branchAddress: '1 Bank Street', securedCreditor: 'Test Bank', contactDetails: 'secret-bank-contact@test.local' },
    auction: { referenceNumber: `REF/${seq}/2027`, noticeDate: '2026-12-01', type: 'E_AUCTION', platform: 'Official e-auction portal', url: 'https://auction.example.org/lot/1', startDate: '2027-02-10', time: '11:00', emdDeadline: '2027-02-08', bidDeadline: '2027-02-09', inspectionContact: 'Mr Inspector 9000000000' },
    property: { title: `Residential flat in Adyar ${seq}`, category: 'RESIDENTIAL', type: 'Apartment', description: 'A flat.', state: 'Tamil Nadu', district: 'Chennai', city: 'Chennai', locality: 'Adyar', fullAddress: '12 Main Road, Adyar', pincode: '600020', images: ['https://images.example.org/a.jpg'], bedrooms: 2, bathrooms: 2, builtUpArea: 1100 },
    financial: { reservePrice: 5000000, emdAmount: 500000 },
    legal: { possessionStatus: 'SYMBOLIC', borrowerName: 'Private Borrower', guarantorName: 'Private Guarantor', caseReferenceNumber: 'CASE-123', pendingLitigation: 'UNKNOWN' },
  };
  const out = {};
  for (const k of Object.keys(base)) out[k] = { ...base[k], ...(over[k] || {}) };
  return out;
};
const upload = (token, id, kind, name = `${kind}.pdf`, bytes = PDF, mime = 'application/pdf') =>
  api('POST', `/bank-auctions/${id}/documents`, { token, body: h.fileForm('file', bytes, mime, name, { kind }) });
const allDocs = async (token, id, extra = []) => {
  for (const kind of ['AUCTION_NOTICE', 'SALE_NOTICE', ...extra]) ok(await upload(token, id, kind), 201);
};
const draft = async (token, over) => ok(await api('POST', '/bank-auctions', { token, body: payload(over) }), 201).data;
const ready = async (token, over, extraDocs = []) => { const d = await draft(token, over); await allDocs(token, d.id, extraDocs); return d; };
const submit = (token, id) => api('POST', `/bank-auctions/${id}/submit`, { token });
const adm = (method, path, body, token = t.admin) => api(method, `/admin/bank-auctions${path}`, { token, body });
const CHECKLIST = Object.fromEntries(['submitterIdentity', 'bankDetails', 'bankOfficialAuthorization', 'auctionReference', 'auctionNotice', 'auctionDates', 'reservePrice', 'emdAmount', 'propertyInformation', 'location', 'possession', 'supportingDocuments', 'officialUrl'].map((k) => [k, true]));
const approve = (id, over = {}) => adm('POST', `/${id}/approve`, { checklist: CHECKLIST, ...over });
const used = async (user) => (await UserSubscription.findOne({ user: user._id }).lean()).bankAuctionUsed;
const publicList = (q = '') => api('GET', `/public/bank-auctions${q}`);

let plan;
before(async () => {
  await h.start();
  await Promise.all([BankAuctionProperty.init(), QuotaTransaction.init(), SubscriptionPlan.init(), Lead.init()]);
  u.admin = await h.makeUser('admin');
  u.owner = await h.makeUser('owner');
  u.agent = await h.makeUser('agent');
  u.other = await h.makeUser('owner');
  u.nosub = await h.makeUser('owner');
  u.buyer = await h.makeUser('buyer');
  u.pending = await h.makeUser('owner', { approvalStatus: 'pending' });
  u.staff = await h.makeUser('employee', { managedPortals: ['owner'] });
  plan = await SubscriptionPlan.create({ name: 'Test plan', slug: 'test-plan', features: { bankAuctionListings: true }, bankAuctionQuota: 50, periodDays: 365 });
  for (const k of ['owner', 'agent', 'other']) await grantPlan({ userId: u[k]._id, plan });
  await grantPlan({ userId: u.pending._id, plan });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(h.stop);

describe('who may submit', () => {
  test('a visitor, a buyer, staff and an account without a plan are refused', async () => {
    assert.equal((await api('POST', '/bank-auctions', { body: payload() })).status, 401);
    for (const who of ['buyer', 'staff', 'admin']) assert.equal((await api('POST', '/bank-auctions', { token: t[who], body: payload() })).status, 403, who);
    const r = await api('POST', '/bank-auctions', { token: t.nosub, body: payload() });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, 'NO_SUBSCRIPTION');
    assert.equal((await api('POST', '/bank-auctions', { token: t.pending, body: payload() })).status, 403, 'an account still under verification');
  });

  test('a plan without Bank Auction access, an expired plan and a revoked plan do not count', async () => {
    const noFeature = await SubscriptionPlan.create({ name: 'Other', slug: 'other-plan', features: { bankAuctionListings: false }, bankAuctionQuota: 5 });
    const a = await h.makeUser('owner'); await grantPlan({ userId: a._id, plan: noFeature });
    assert.equal((await api('POST', '/bank-auctions', { token: await h.login(a), body: payload() })).json.code, 'NO_SUBSCRIPTION');
    const b = await h.makeUser('owner'); await grantPlan({ userId: b._id, plan, endsAt: new Date(Date.now() - 1000) });
    assert.equal((await api('POST', '/bank-auctions', { token: await h.login(b), body: payload() })).json.code, 'NO_SUBSCRIPTION');
    const c = await h.makeUser('owner'); const sub = await grantPlan({ userId: c._id, plan });
    const tc = await h.login(c);
    ok(await api('POST', '/bank-auctions', { token: tc, body: payload() }), 201);
    ok(await api('POST', `/admin/subscriptions/${sub._id}/revoke`, { token: t.admin }));
    assert.equal((await api('POST', '/bank-auctions', { token: tc, body: payload() })).json.code, 'NO_SUBSCRIPTION');
  });

  test('a used-up plan stops a new draft', async () => {
    const z = await h.makeUser('owner'); await grantPlan({ userId: z._id, plan: await SubscriptionPlan.create({ name: 'Zero', slug: 'zero', features: { bankAuctionListings: true }, bankAuctionQuota: 0 }) });
    const r = await api('POST', '/bank-auctions', { token: await h.login(z), body: payload() });
    assert.equal(r.status, 403); assert.equal(r.json.code, 'QUOTA_EXHAUSTED');
    assert.equal((await api('GET', '/bank-auctions/entitlement', { token: t.owner })).json.data.eligible, true);
    assert.equal((await api('GET', '/bank-auctions/entitlement', { token: t.nosub })).json.data.eligible, false);
  });
});

describe('drafts', () => {
  test('a draft uses no quota, saves step by step and ignores fields it must not accept', async () => {
    const before = await used(u.owner);
    const d = ok(await api('POST', '/bank-auctions', { token: t.owner, body: { submitter: { type: 'AGENT' }, verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED', submittedBy: String(u.other._id), slug: 'my-own-slug', reviewedBy: String(u.admin._id) } }), 201).data;
    assert.equal(d.verificationStatus, 'PENDING'); assert.equal(d.publicationStatus, 'DRAFT'); assert.equal(d.slug, undefined);
    assert.equal(await used(u.owner), before, 'a draft costs nothing');
    ok(await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { bank: { name: 'Test Bank Z', branchName: 'Adyar' } } }));
    const second = ok(await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { property: { title: 'A flat with a long enough title', category: 'LAND', bedrooms: 3, landArea: 4000 } } })).data;
    assert.equal(second.bank.name, 'Test Bank Z', 'the first step is still there');
    assert.equal(second.submitter.type, 'AGENT');
    assert.equal(second.property.bedrooms, undefined, 'a land listing keeps no bedrooms');
    assert.equal(second.property.landArea, 4000);
    const stored = await BankAuctionProperty.findById(d.id).lean();
    assert.equal(String(stored.submittedBy), String(u.owner._id)); assert.equal(stored.slug, undefined); assert.equal(stored.reviewedBy, undefined);
    ok(await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { property: { landArea: '' } } }));
    assert.equal((await BankAuctionProperty.findById(d.id).lean()).property.landArea, undefined, 'a field can be cleared');
  });

  test('bad values are refused', async () => {
    const d = await draft(t.owner);
    for (const [group, patch] of [['auction', { url: 'javascript:alert(1)' }], ['auction', { url: 'http://localhost:3000/x' }], ['auction', { url: 'https://user:pw@auction.example.org/' }], ['auction', { url: 'http://192.168.1.5/lot' }], ['property', { pincode: '12' }], ['property', { images: ['javascript:1'] }], ['financial', { reservePrice: -5 }], ['submitter', { type: 'ADMIN' }], ['legal', { possessionStatus: 'MINE' }], ['auction', { startDate: '31/12/2027' }]]) {
      assert.equal((await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { [group]: patch } })).status, 422, JSON.stringify(patch));
    }
  });

  test('another person cannot see, change, submit, upload to or delete it', async () => {
    const d = await draft(t.owner);
    for (const [m, p, body] of [['GET', ''], ['PUT', '', { bank: { name: 'X' } }], ['POST', '/submit'], ['DELETE', '']]) {
      assert.equal((await api(m, `/bank-auctions/${d.id}${p}`, { token: t.other, body })).status, 404, `${m} ${p}`);
    }
    assert.equal((await upload(t.other, d.id, 'AUCTION_NOTICE')).status, 404);
    assert.equal((await api('GET', `/bank-auctions/${d.id}`, { token: t.admin })).status, 200, 'an administrator may read');
    assert.equal((await api('PUT', `/bank-auctions/${d.id}`, { token: t.admin, body: { bank: { name: 'X' } } })).status, 403, 'but not change through the submitter routes');
    assert.equal((await api('GET', `/bank-auctions/${d.id}`)).status, 401);
    const mine = ok(await api('GET', '/bank-auctions/my-listings?status=draft', { token: t.other }));
    assert.ok(!JSON.stringify(mine).includes(d.id), 'their list never holds it');
    ok(await api('DELETE', `/bank-auctions/${d.id}`, { token: t.owner }));
  });
});

describe('documents', () => {
  test('type, size and content are checked; a replacement keeps the history; nothing private leaks', async () => {
    const d = await draft(t.owner);
    assert.equal((await upload(t.owner, d.id, 'AUCTION_NOTICE', 'notice.txt', Buffer.from('plain text file'), 'text/plain')).status, 400);
    assert.equal((await upload(t.owner, d.id, 'AUCTION_NOTICE', 'notice.pdf', Buffer.from('this is not a pdf at all, only text'), 'application/pdf')).status, 400, 'a pdf by name only');
    assert.equal((await upload(t.owner, d.id, 'AUCTION_NOTICE', 'notice.png', h.PNG, 'image/png')).status, 422, 'the official notice must be a PDF');
    assert.equal((await upload(t.owner, d.id, 'NOT_A_KIND')).status, 422);
    assert.equal((await upload(t.owner, d.id, 'AUCTION_NOTICE', 'huge.pdf', Buffer.concat([PDF, Buffer.alloc(9 * 1024 * 1024)]))).status, 413);
    const first = ok(await upload(t.owner, d.id, 'AUCTION_NOTICE', 'first.pdf'), 201).data;
    const second = ok(await upload(t.owner, d.id, 'AUCTION_NOTICE', 'second.pdf'), 201).data;
    assert.equal(second.version, 2);
    const docs = await AuctionDocument.find({ listing: d.id, kind: 'AUCTION_NOTICE' }).sort({ version: 1 }).lean();
    assert.deepEqual(docs.map((x) => x.current), [false, true]);
    const shown = JSON.stringify(ok(await api('GET', `/bank-auctions/${d.id}`, { token: t.owner })));
    for (const secret of ['fileKey', 'authTag', '"iv"']) assert.ok(!shown.includes(secret), secret);
    const file = await api('GET', `/bank-auctions/${d.id}/documents/${second.id}/file`, { token: t.owner });
    assert.equal(file.status, 200); assert.ok(file.text.startsWith('%PDF'));
    assert.equal((await api('GET', `/bank-auctions/${d.id}/documents/${second.id}/file`, { token: t.other })).status, 404);
    assert.equal((await api('GET', `/bank-auctions/${d.id}/documents/${first.id}/file`)).status, 401);
  });
});

describe('submitting and the quota', () => {
  test('an incomplete listing says what is missing and uses no quota', async () => {
    const d = await draft(t.agent, { property: { images: [] } });
    const before = await used(u.agent);
    const r = await submit(t.agent, d.id);
    assert.equal(r.status, 422);
    const fields = r.json.missing.map((m) => m.field);
    for (const f of ['property.images', 'documents.AUCTION_NOTICE', 'documents.SALE_NOTICE']) assert.ok(fields.includes(f), f);
    assert.equal(await used(u.agent), before);
  });

  test('submitting uses exactly one unit, once, however many times it is pressed', async () => {
    const d = await ready(t.owner);
    const before = await used(u.owner);
    const [a, b] = await Promise.all([submit(t.owner, d.id), submit(t.owner, d.id)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal(await used(u.owner), before + 1);
    assert.equal(ok(await api('GET', `/bank-auctions/${d.id}`, { token: t.owner })).data.verificationStatus, 'PENDING');
    assert.equal((await submit(t.owner, d.id)).status, 409);
    assert.equal(await used(u.owner), before + 1);
    assert.equal(await QuotaTransaction.countDocuments({ key: `reserve:${d.id}` }), 1);
    assert.equal((await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { bank: { name: 'Sneaky' } } })).status, 409, 'locked while under review');
  });

  test('two listings racing for the last unit: one wins', async () => {
    const racer = await h.makeUser('owner'); await grantPlan({ userId: racer._id, plan: await SubscriptionPlan.create({ name: 'One', slug: 'one-unit', features: { bankAuctionListings: true }, bankAuctionQuota: 1 }) });
    const token = await h.login(racer);
    const [d1, d2] = [await ready(token), await ready(token)];
    const results = await Promise.all([submit(token, d1.id), submit(token, d2.id)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 403]);
    assert.equal(await used(racer), 1);
  });

  test('the same auction twice is caught; an administrator can allow a real repeat', async () => {
    const first = await ready(t.agent);
    ok(await submit(t.agent, first.id));
    const stored = await BankAuctionProperty.findById(first.id).lean();
    const twin = await ready(t.other, { bank: { name: stored.bank.name.toUpperCase() }, auction: { referenceNumber: ` ${stored.auction.referenceNumber.toLowerCase()} ` } });
    const blocked = await submit(t.other, twin.id);
    assert.equal(blocked.status, 409); assert.equal(blocked.json.code, 'DUPLICATE_AUCTION');
    assert.equal(await QuotaTransaction.countDocuments({ key: `reserve:${twin.id}` }), 0, 'a blocked submission costs nothing');
    assert.equal((await api('POST', `/admin/bank-auctions/${twin.id}/allow-duplicate`, { token: t.owner, body: { reason: 'a different lot' } })).status, 403);
    ok(await adm('POST', `/${twin.id}/allow-duplicate`, { reason: 'A different lot of the same auction' }));
    ok(await submit(t.other, twin.id));
  });
});

describe('the review workflow', () => {
  test('only an administrator reviews, and only a complete, checked listing is approved', async () => {
    const d = await ready(t.owner); ok(await submit(t.owner, d.id));
    for (const who of ['owner', 'other', 'staff', 'buyer']) assert.equal((await adm('GET', '', undefined, t[who])).status, 403, who);
    assert.equal((await adm('GET', '', undefined, null)).status, 401);
    assert.equal((await adm('POST', `/${d.id}/approve`, { checklist: CHECKLIST }, t.owner)).status, 403, 'a submitter cannot approve their own listing');
    const noChecks = await adm('POST', `/${d.id}/approve`, { checklist: { bankDetails: true } });
    assert.equal(noChecks.status, 422);
    ok(await adm('POST', `/${d.id}/start-review`));
    assert.equal(ok(await adm('GET', `/${d.id}`)).data.verificationStatus, 'UNDER_REVIEW');
    ok(await approve(d.id));
  });

  test('a listing under review, rejected or suspended is not public; an approved one is', async () => {
    const d = await ready(t.owner); ok(await submit(t.owner, d.id));
    const slugOf = async () => (await BankAuctionProperty.findById(d.id).lean()).slug;
    assert.ok(!JSON.stringify(ok(await publicList('?status=all&limit=60'))).includes(d.id), 'pending is invisible');
    assert.equal((await adm('POST', `/${d.id}/publish`)).status, 409, 'an unapproved listing cannot be published');
    ok(await approve(d.id));
    const slug = await slugOf();
    assert.ok(JSON.stringify(ok(await publicList('?limit=60'))).includes(d.id));
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 200);
    ok(await adm('POST', `/${d.id}/suspend`, { reason: 'The bank asked us to remove it' }));
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 404);
    assert.ok(!JSON.stringify(ok(await publicList('?status=all&limit=60'))).includes(d.id));
    ok(await adm('POST', `/${d.id}/publish`));
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 200);
    ok(await adm('POST', `/${d.id}/unpublish`));
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 404);
  });

  test('the public page shows only what it should', async () => {
    const d = await ready(t.owner, { auction: { inspectionContact: 'Inspector 9000000000' } }); ok(await submit(t.owner, d.id));
    ok(await approve(d.id));
    const { slug } = await BankAuctionProperty.findById(d.id).lean();
    const text = (await api('GET', `/public/bank-auctions/${slug}`)).text;
    for (const secret of ['Private Borrower', 'Private Guarantor', 'CASE-123', 'secret-bank-contact', 'asha@test.local', '9876500001', 'Inspector 9000000000', 'dedupeKey', 'submittedBy', 'quota', 'checklist', 'approvedSnapshot', 'fileKey', 'reviewedBy', '"verificationNotes"']) {
      assert.ok(!text.includes(secret), `public page leaks ${secret}`);
    }
    const body = JSON.parse(text).data;
    assert.equal(body.listedBy, 'PROPERTY_OWNER');
    assert.equal(body.officialAuctionUrl, null, 'a listing from anyone but a bank official offers an enquiry, not the website of the bank');
    assert.ok(!text.includes('auction.example.org'), 'the website address is not in the public response at all');
    assert.equal(body.financial.reservePrice, 5000000);
    assert.equal(body.legal.pendingLitigation, 'UNKNOWN', 'unknown stays unknown');
    assert.deepEqual(body.noticeDocuments, [], 'no document is public unless an administrator chose it');
    const card = JSON.stringify(ok(await publicList('?limit=60')).data.find((c) => c.id === d.id));
    assert.ok(!card.includes('asha@test.local'));
  });

  test('an administrator may show an official notice; no other document can ever be public', async () => {
    const d = await ready(t.owner, {}, ['SUPPORTING']); ok(await submit(t.owner, d.id));
    const docs = ok(await adm('GET', `/${d.id}`)).data.documents;
    const notice = docs.find((x) => x.kind === 'AUCTION_NOTICE'); const supporting = docs.find((x) => x.kind === 'SUPPORTING');
    ok(await approve(d.id, { publicDocumentIds: [notice.id, supporting.id] }));
    const { slug } = await BankAuctionProperty.findById(d.id).lean();
    const detail = ok(await api('GET', `/public/bank-auctions/${slug}`)).data;
    assert.deepEqual(detail.noticeDocuments.map((x) => x.kind), ['AUCTION_NOTICE']);
    const file = await api('GET', `/public/bank-auctions/${slug}/documents/${notice.id}`);
    assert.equal(file.status, 200); assert.ok(file.text.startsWith('%PDF'));
    assert.equal((await api('GET', `/public/bank-auctions/${slug}/documents/${supporting.id}`)).status, 404, 'a supporting document stays private');
    const sale = docs.find((x) => x.kind === 'SALE_NOTICE');
    assert.equal((await api('GET', `/public/bank-auctions/${slug}/documents/${sale.id}`)).status, 404, 'a notice nobody chose stays private');
  });

  test('corrections: the submitter fixes and resubmits without paying again; the history is kept', async () => {
    const d = await ready(t.owner); ok(await submit(t.owner, d.id));
    const spent = await used(u.owner);
    assert.equal((await adm('POST', `/${d.id}/request-corrections`, { comments: [] })).status, 422);
    ok(await adm('POST', `/${d.id}/request-corrections`, { comments: [{ field: 'financial.reservePrice', comment: 'The reserve price does not match the notice' }] }));
    const mine = ok(await api('GET', `/bank-auctions/${d.id}`, { token: t.owner })).data;
    assert.equal(mine.verificationStatus, 'CORRECTION_REQUIRED'); assert.equal(mine.correctionRequests.length, 1);
    assert.match(JSON.stringify(mine.history), /reserve price does not match/);
    ok(await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { financial: { reservePrice: 4800000 } } }));
    ok(await api('POST', `/bank-auctions/${d.id}/resubmit`, { token: t.owner }));
    assert.equal(await used(u.owner), spent, 'no second charge');
    const again = ok(await api('GET', `/bank-auctions/${d.id}`, { token: t.owner })).data;
    assert.equal(again.verificationStatus, 'PENDING'); assert.ok(again.correctionRequests[0].resolvedAt);
    assert.equal((await api('POST', `/bank-auctions/${d.id}/resubmit`, { token: t.owner })).status, 409);
    ok(await approve(d.id));
  });

  test('a rejection needs a reason, gives the unit back once, and ends the listing', async () => {
    const d = await ready(t.owner); ok(await submit(t.owner, d.id));
    const spent = await used(u.owner);
    assert.equal((await adm('POST', `/${d.id}/reject`, {})).status, 422);
    const r = ok(await adm('POST', `/${d.id}/reject`, { reason: 'The notice is not an official bank notice' }));
    assert.equal(r.refunded, true);
    assert.equal(await used(u.owner), spent - 1);
    assert.equal((await adm('POST', `/${d.id}/reject`, { reason: 'again, for the same listing' })).status, 409);
    assert.equal(await used(u.owner), spent - 1, 'refunded once');
    assert.equal(await QuotaTransaction.countDocuments({ key: `refund:${d.id}` }), 1);
    assert.equal((await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { bank: { name: 'Y' } } })).status, 409);
    assert.equal((await api('POST', `/bank-auctions/${d.id}/resubmit`, { token: t.owner })).status, 409);
    assert.match(JSON.stringify(ok(await api('GET', `/bank-auctions/${d.id}`, { token: t.owner })).data), /not an official bank notice/);
  });

  test('changing important details of an approved listing takes it off the site until it is approved again', async () => {
    const d = await ready(t.owner); ok(await submit(t.owner, d.id)); ok(await approve(d.id));
    const { slug } = await BankAuctionProperty.findById(d.id).lean();
    const light = ok(await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { property: { description: 'Nicer words' } } }));
    assert.equal(light.reverification, false);
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 200, 'a small edit leaves it published');
    const heavy = ok(await api('PUT', `/bank-auctions/${d.id}`, { token: t.owner, body: { financial: { reservePrice: 4000000 } } }));
    assert.equal(heavy.reverification, true); assert.deepEqual(heavy.changed, ['financial.reservePrice']);
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 404, 'the new price is never shown before approval');
    const stored = await BankAuctionProperty.findById(d.id).select('+approvedSnapshot').lean();
    assert.equal(stored.verificationStatus, 'PENDING'); assert.equal(stored.publicationStatus, 'UNPUBLISHED');
    assert.equal(stored.approvedSnapshot.financial.reservePrice, 5000000, 'the approved version is kept');
    assert.equal(ok(await adm('GET', `/${d.id}`)).data.approvedSnapshot.financial.reservePrice, 5000000);
    ok(await approve(d.id));
    assert.equal(ok(await api('GET', `/public/bank-auctions/${slug}`)).data.financial.reservePrice, 4000000);
    assert.ok(await AdminVerificationLog.exists({ listing: d.id, action: 'MATERIAL_EDIT' }));
    // a replaced official notice is an important change too
    ok(await upload(t.owner, d.id, 'AUCTION_NOTICE', 'new-notice.pdf'), 201);
    assert.equal((await api('GET', `/public/bank-auctions/${slug}`)).status, 404);
  });

  test('a bank official is not trusted until an administrator verifies them', async () => {
    const d = await ready(t.owner, { submitter: { type: 'BANK_OFFICIAL', designation: 'Branch Manager', officialEmail: 'manager@bank.example', officialMobile: '9876543210' } });
    assert.equal((await submit(t.owner, d.id)).json.missing.some((m) => m.field === 'documents.AUTHORIZATION_LETTER'), true, 'the authorization letter is required');
    ok(await upload(t.owner, d.id, 'AUTHORIZATION_LETTER', 'letter.pdf'), 201);
    ok(await submit(t.owner, d.id));
    const detail = ok(await adm('GET', `/${d.id}`)).data;
    assert.equal(detail.bankOfficial.status, 'PENDING');
    const blocked = await approve(d.id);
    assert.equal(blocked.status, 409); assert.match(blocked.json.message, /Verify the bank official/);
    assert.equal((await adm('POST', `/${d.id}/verify-bank-official`, { decision: 'REJECTED' })).status, 422, 'a refusal needs a reason');
    assert.equal((await adm('POST', `/${d.id}/verify-bank-official`, { decision: 'VERIFIED' }, t.owner)).status, 403);
    ok(await adm('POST', `/${d.id}/verify-bank-official`, { decision: 'VERIFIED', note: 'Called the branch' }));
    ok(await approve(d.id));
    const { slug } = await BankAuctionProperty.findById(d.id).lean();
    const text = (await api('GET', `/public/bank-auctions/${slug}`)).text;
    assert.ok(!text.includes('manager@bank.example') && !text.includes('9876543210') && !/AUTHORIZATION/.test(text));
    const official = JSON.parse(text).data;
    assert.equal(official.listedBy, 'BANK_OFFICIAL');
    assert.equal(official.officialAuctionUrl, 'https://auction.example.org/lot/1', 'a verified bank official listing offers the website of the bank');
    const docs = ok(await adm('GET', `/${d.id}`)).data.documents;
    const letter = docs.find((x) => x.kind === 'AUTHORIZATION_LETTER');
    ok(await adm('POST', '/' + d.id + '/unpublish'));
    assert.equal((await api('GET', `/public/bank-auctions/${slug}/documents/${letter.id}`)).status, 404);
  });

  test('every decision is in the history, and an administrator\'s look at a document is recorded', async () => {
    const d = await ready(t.owner); ok(await submit(t.owner, d.id)); ok(await approve(d.id));
    const docs = ok(await adm('GET', `/${d.id}`)).data.documents;
    assert.equal((await api('GET', `/admin/bank-auctions/${d.id}/documents/${docs[0].id}/file`, { token: t.admin })).status, 200);
    assert.equal((await api('GET', `/admin/bank-auctions/${d.id}/documents/${docs[0].id}/file`, { token: t.owner })).status, 403);
    const actions = ok(await adm('GET', `/${d.id}/history`)).data.map((h2) => h2.action);
    for (const a of ['DRAFT_CREATED', 'DOCUMENT_UPLOADED', 'SUBMITTED', 'DOCUMENT_VIEWED', 'APPROVED']) assert.ok(actions.includes(a), a);
  });
});

describe('the lifecycle of an auction', () => {
  const day = (d) => d.toISOString().slice(0, 10);
  const at = (days) => new Date(Date.now() + days * 86400000);

  test('status follows the dates, on the Indian clock', () => {
    const a = { startDate: new Date('2027-03-10T00:00:00Z'), time: '11:00', endDate: new Date('2027-03-12T00:00:00Z') };
    const instant = (iso) => new Date(iso);
    assert.equal(life.statusByDates(a, instant('2027-03-10T05:00:00Z')), 'UPCOMING', '10:30 IST is before 11:00 IST');
    assert.equal(life.statusByDates(a, instant('2027-03-10T05:31:00Z')), 'LIVE');
    assert.equal(life.statusByDates(a, instant('2027-03-12T18:00:00Z')), 'LIVE', 'the end day runs to its end in India');
    assert.equal(life.statusByDates(a, instant('2027-03-12T19:00:00Z')), 'COMPLETED');
    const noEnd = { startDate: new Date('2027-03-10T00:00:00Z'), time: '11:00' };
    assert.equal(life.statusByDates(noEnd, instant('2027-03-10T12:00:00Z')), 'LIVE');
    assert.equal(life.statusByDates(noEnd, instant('2027-03-10T19:00:00Z')), 'EXPIRED', 'a missing end never makes it complete or live for ever');
    assert.equal(life.statusByDates({}, new Date()), 'UPCOMING');
  });

  test('the refresh moves statuses once, never touches a hand-set status, and is safe to repeat', async () => {
    const d = await ready(t.owner, { auction: { startDate: day(at(30)) } }); ok(await submit(t.owner, d.id)); ok(await approve(d.id));
    assert.equal((await BankAuctionProperty.findById(d.id).lean()).auctionStatus, 'UPCOMING');
    await BankAuctionProperty.updateOne({ _id: d.id }, { $set: { 'auction.startDate': at(-2), 'auction.endDate': at(2) } });
    assert.ok(await life.refreshStatuses() >= 1);
    assert.equal((await BankAuctionProperty.findById(d.id).lean()).auctionStatus, 'LIVE');
    assert.equal(await life.refreshStatuses(), 0, 'a second run changes nothing');
    await BankAuctionProperty.updateOne({ _id: d.id }, { $set: { 'auction.endDate': at(-1) } });
    await life.refreshStatuses();
    assert.equal((await BankAuctionProperty.findById(d.id).lean()).auctionStatus, 'COMPLETED');
    // cancelled by an administrator: the dates can no longer change it
    ok(await adm('POST', `/${d.id}/update-auction-status`, { status: 'CANCELLED', reason: 'The bank withdrew the notice' }));
    await BankAuctionProperty.updateOne({ _id: d.id }, { $set: { 'auction.startDate': at(5), 'auction.endDate': at(6) } });
    await life.refreshStatuses();
    assert.equal((await BankAuctionProperty.findById(d.id).lean()).auctionStatus, 'CANCELLED');
  });

  test('cancelled and over auctions are not offered as opportunities', async () => {
    const live = await ready(t.owner, { auction: { startDate: day(at(-1)), endDate: day(at(3)) } }); ok(await submit(t.owner, live.id)); ok(await approve(live.id));
    const gone = await ready(t.owner, { auction: { startDate: day(at(20)) } }); ok(await submit(t.owner, gone.id)); ok(await approve(gone.id));
    ok(await adm('POST', `/${gone.id}/update-auction-status`, { status: 'CANCELLED', reason: 'Withdrawn' }));
    const active = JSON.stringify(ok(await publicList('?limit=60')));
    assert.ok(active.includes(live.id)); assert.ok(!active.includes(gone.id));
    assert.ok(JSON.stringify(ok(await publicList('?status=cancelled&limit=60'))).includes(gone.id), 'a separate view shows it, marked');
    assert.equal(ok(await api('GET', `/public/bank-auctions/${(await BankAuctionProperty.findById(gone.id).lean()).slug}`)).data.auctionStatus, 'CANCELLED');
    assert.equal((await adm('POST', `/${gone.id}/update-auction-status`, { status: 'CANCELLED' })).status, 422, 'a cancellation needs a reason');
  });

  test('a postponed auction takes new dates, and the change is logged', async () => {
    const d = await ready(t.owner, { auction: { startDate: day(at(10)) } }); ok(await submit(t.owner, d.id)); ok(await approve(d.id));
    ok(await adm('POST', `/${d.id}/update-auction-status`, { startDate: day(at(40)), time: '14:30', reason: 'Postponed by the bank' }));
    const stored = await BankAuctionProperty.findById(d.id).lean();
    assert.equal(day(stored.auction.startDate), day(at(40))); assert.equal(stored.auctionStatus, 'UPCOMING');
    const log = await AdminVerificationLog.findOne({ listing: d.id, action: 'AUCTION_DATES_CHANGED' }).lean();
    assert.ok(log); assert.match(log.note, /Postponed/);
    ok(await adm('POST', `/${d.id}/update-auction-status`, { status: 'AUTO' }));
    assert.equal((await adm('POST', `/${d.id}/update-auction-status`, {})).status, 422);
  });
});

describe('searching the public list', () => {
  const ids = {};
  before(async () => {
    const mk = async (key, over) => { const d = await ready(t.owner, over); ok(await submit(t.owner, d.id)); ok(await approve(d.id)); ids[key] = d.id; };
    await mk('chennai', { bank: { name: 'Alpha Search Bank' }, property: { title: 'Search flat Chennai', state: 'Tamil Nadu', district: 'Chennai', city: 'Chennai', category: 'RESIDENTIAL' }, financial: { reservePrice: 3000000 }, auction: { startDate: '2027-05-01', referenceNumber: 'ALPHA-SEARCH-1' }, legal: { possessionStatus: 'PHYSICAL' } });
    await mk('mumbai', { bank: { name: 'Beta Search Bank' }, property: { title: 'Search shop Mumbai', state: 'Maharashtra', district: 'Mumbai', city: 'Mumbai', category: 'COMMERCIAL', type: 'Shop' }, financial: { reservePrice: 9000000 }, auction: { startDate: '2027-04-01', referenceNumber: 'BETA-SEARCH-2' }, legal: { possessionStatus: 'SYMBOLIC' } });
    await mk('land', { bank: { name: 'Beta Search Bank' }, property: { title: 'Search plot Pune', state: 'Maharashtra', district: 'Pune', city: 'Pune', category: 'LAND', type: 'Plot' }, financial: { reservePrice: 1500000 }, auction: { startDate: '2027-06-01', referenceNumber: 'BETA-SEARCH-3' }, legal: { possessionStatus: 'PHYSICAL' } });
  });
  const found = async (q) => ok(await publicList(`?limit=60&${q}`)).data.map((c) => c.id);

  test('every filter works in the database', async () => {
    const has = (list, key) => list.includes(ids[key]);
    assert.deepEqual([(await found('bank=Beta%20Search%20Bank')).filter((i) => Object.values(ids).includes(i)).length], [2]);
    assert.ok(has(await found('state=maharashtra'), 'mumbai') && !has(await found('state=maharashtra'), 'chennai'));
    assert.ok(has(await found('district=Pune'), 'land') && !has(await found('district=Pune'), 'mumbai'));
    assert.ok(has(await found('city=Chennai'), 'chennai') && !has(await found('city=Chennai'), 'land'));
    assert.ok(has(await found('category=LAND'), 'land') && !has(await found('category=LAND'), 'chennai'));
    assert.ok(has(await found('type=shop'), 'mumbai'));
    const cheap = await found('minPrice=1000000&maxPrice=3500000');
    assert.ok(has(cheap, 'chennai') && has(cheap, 'land') && !has(cheap, 'mumbai'));
    assert.ok(has(await found('possession=PHYSICAL'), 'chennai') && !has(await found('possession=PHYSICAL'), 'mumbai'));
    const dated = await found('from=2027-04-15&to=2027-05-15');
    assert.ok(has(dated, 'chennai') && !has(dated, 'mumbai') && !has(dated, 'land'));
    assert.ok(has(await found('q=ALPHA-SEARCH-1'), 'chennai'), 'by reference number');
    assert.ok(has(await found('q=Search%20plot'), 'land') && !has(await found('q=Search%20plot'), 'chennai'), 'by title');
    assert.ok(has(await found('status=upcoming'), 'chennai'));
  });

  test('sorting, paging and the numbers on the page', async () => {
    const mine = (await found('sort=price-low')).filter((i) => Object.values(ids).includes(i));
    assert.deepEqual(mine, [ids.land, ids.chennai, ids.mumbai]);
    assert.deepEqual((await found('sort=price-high')).filter((i) => Object.values(ids).includes(i)), [ids.mumbai, ids.chennai, ids.land]);
    assert.deepEqual((await found('sort=auction-date')).filter((i) => Object.values(ids).includes(i)), [ids.mumbai, ids.chennai, ids.land]);
    const first = ok(await publicList('?limit=2&page=1&sort=price-low')); const second = ok(await publicList('?limit=2&page=2&sort=price-low'));
    assert.equal(first.data.length, 2); assert.ok(first.pages >= 2);
    assert.ok(!first.data.some((c) => second.data.some((x) => x.id === c.id)));
    const stats = ok(await api('GET', '/public/bank-auctions/statistics')).data;
    const real = await BankAuctionProperty.countDocuments({ verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED' });
    assert.equal(stats.total, real);
    assert.equal(stats.banks, (await BankAuctionProperty.distinct('bank.name', { verificationStatus: 'APPROVED', publicationStatus: 'PUBLISHED' })).length);
    const f = ok(await api('GET', '/public/bank-auctions/filters?state=Maharashtra')).data;
    assert.ok(f.banks.some((b) => b.value === 'Beta Search Bank' && b.count >= 2));
    assert.deepEqual(f.districts.map((d) => d.value).filter((v) => ['Mumbai', 'Pune', 'Chennai'].includes(v)).sort(), ['Mumbai', 'Pune']);
    assert.ok(f.price.max >= 9000000);
  });

  test('odd input is refused or harmless', async () => {
    for (const q of ['status=SOLD', 'category=ANYTHING', 'possession=MINE']) assert.equal((await publicList(`?${q}`)).status, 400, q);
    assert.equal((await publicList('?q=.*&bank[$ne]=x&state[$regex]=.*')).status, 200);
    assert.deepEqual(ok(await publicList('?q=%5B%28%28%28')).data, [], 'a pattern is searched as text');
    assert.equal(ok(await publicList('?minPrice=abc&from=nonsense')).total >= 3, true, 'junk numbers and dates are ignored');
    assert.equal((await api('GET', '/public/bank-auctions/no-such-property')).status, 404);
    assert.equal((await api('GET', '/public/bank-auctions/sitemap.xml')).status, 200);
  });
});

describe('enquiries', () => {
  test('an enquiry reaches the submitter, is never a bid, and is refused for an unpublished or finished auction', async () => {
    const d = await ready(t.owner, { auction: { startDate: '2027-08-01' } }); ok(await submit(t.owner, d.id));
    const visitor = { name: 'Meera K', phone: '9812345678', bank_auction_id: d.id, consent: true };
    assert.equal((await api('POST', '/leads', { body: visitor })).status, 404, 'pending: it does not exist');
    ok(await approve(d.id));
    assert.equal((await api('POST', '/leads', { body: { ...visitor, consent: false } })).status, 422);
    assert.equal((await api('POST', '/leads', { body: visitor })).status, 201);
    const lead = await Lead.findOne({ bankAuction: d.id }).lean();
    assert.equal(lead.source, 'bank-auction'); assert.equal(String(lead.receiver), String(u.owner._id));
    assert.equal((await api('POST', '/leads', { body: visitor })).status, 200, 'the same person again adds to the same enquiry');
    assert.equal(await Lead.countDocuments({ bankAuction: d.id }), 1);
    const mine = ok(await api('GET', '/leads/mine', { token: t.owner })).data.find((l) => l.bank_auction_id === d.id);
    assert.ok(mine); assert.match(mine.bank_auction_title, /Residential flat/);
    assert.equal((await api('GET', `/leads/${mine.id}`, { token: t.other })).status, 403, 'another submitter cannot read it');
    ok(await adm('POST', `/${d.id}/update-auction-status`, { status: 'COMPLETED', reason: 'Sold at the auction' }));
    assert.equal((await api('POST', '/leads', { body: { ...visitor, phone: '9812345679' } })).status, 409, 'a finished auction takes no enquiries');
    ok(await adm('POST', `/${d.id}/suspend`, { reason: 'Removed' }));
    assert.equal((await api('POST', '/leads', { body: { ...visitor, phone: '9812345670' } })).status, 404);
  });
});

describe('plans and subscriptions', () => {
  test('an administrator makes plans and grants them; a plan edit never changes what someone already holds', async () => {
    assert.equal((await api('GET', '/admin/subscriptions/plans', { token: t.owner })).status, 403);
    const p = ok(await api('POST', '/admin/subscriptions/plans', { token: t.admin, body: { name: 'Gold Auction', bankAuctionListings: true, bankAuctionQuota: 3, periodDays: 30, price: 4999 } }), 201).data;
    assert.equal((await api('POST', '/admin/subscriptions/plans', { token: t.admin, body: { name: 'Gold Auction' } })).status, 409);
    const holder = await h.makeUser('agent');
    ok(await api('POST', '/admin/subscriptions', { token: t.admin, body: { userId: String(holder._id), planId: p.id } }), 201);
    ok(await api('PUT', `/admin/subscriptions/plans/${p.id}`, { token: t.admin, body: { bankAuctionQuota: 0 } }));
    const ent = ok(await api('GET', '/bank-auctions/entitlement', { token: await h.login(holder) })).data;
    assert.equal(ent.eligible, true); assert.equal(ent.remaining, 3);
    assert.equal((await api('POST', '/admin/subscriptions', { token: t.admin, body: { userId: String(u.buyer._id), planId: p.id } })).status, 422, 'a buyer cannot hold it');
    ok(await api('PUT', `/admin/subscriptions/plans/${p.id}`, { token: t.admin, body: { active: false } }));
    assert.equal((await api('POST', '/admin/subscriptions', { token: t.admin, body: { userId: String(holder._id), planId: p.id } })).status, 404, 'an inactive plan cannot be granted');
    assert.ok(ok(await api('GET', '/admin/subscriptions', { token: t.admin })).data.length > 0);
  });
});

describe('what was left alone', () => {
  test('normal properties are untouched and the public list never mixes the two', async () => {
    const p = await h.makeProperty(u.owner, { title: 'An ordinary listing here' });
    assert.equal((await api('GET', `/properties/${p._id}`)).status, 200);
    assert.ok(!JSON.stringify(ok(await publicList('?status=all&limit=60'))).includes('An ordinary listing here'));
    assert.ok(!JSON.stringify(ok(await api('GET', '/properties?limit=60'))).includes('Residential flat in Adyar'));
  });
});
