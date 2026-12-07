// Property submission, verification, privacy, private documents, the microsite
// while a listing is pending, and public search.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const Property = require('../src/models/Property');
const PropertyImage = require('../src/models/PropertyImage');
const PropertyDocument = require('../src/models/PropertyDocument');
const Microsite = require('../src/models/Microsite');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');

const { api } = h;
const u = {};
const t = {};
let seq = 0;

before(async () => {
  await h.start();
  await Promise.all([Property.init(), Microsite.init()]);
  const make = async (key, role, extra) => { u[key] = await h.makeUser(role, { name: `Person ${key}`, ...extra }); };
  await make('admin', 'admin');
  await make('owner', 'owner');
  await make('other', 'owner');
  await make('buyer', 'buyer');
  await make('emp', 'employee', { managedPortals: ['owner'] });
  await make('outsider', 'employee', { managedPortals: ['builder'] });
  await make('newbie', 'owner', { approvalStatus: 'pending' });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

// values that must never reach the public; each is searched for in raw responses
const SECRET = {
  address: 'HIDDEN-ADDRESS 14 Third Cross', door: 'HIDDEN-DOOR-77', survey: 'HIDDEN-SURVEY-412/3B', minPrice: 7123456,
  lat: 13.098765, lng: 80.287654, ownerName: 'Hidden Owner Person', mobile: '9000012345', email: 'hidden.owner@private.test',
  home: 'HIDDEN-HOME 9 Lake Road', joint: 'HIDDEN-JOINT partner', note: 'HIDDEN-NOTE internal remark',
};
const leaks = (text) => Object.values(SECRET).filter((v) => text.includes(String(v)));

function body(extra = {}) {
  seq += 1;
  return {
    title: `Submitted apartment number ${seq}`, purpose: 'sale', property_type: 'apartment', description: 'A bright home',
    bhk: 3, built_up_area: 1500, area_unit: 'sqft', price: 7500000, locality: 'Adyar', city: 'Chennai',
    address: SECRET.address, latitude: SECRET.lat, longitude: SECRET.lng,
    location: { district: 'Chennai', street: 'Beach Road', show_street: false, door_number: SECRET.door, survey_number: SECRET.survey, approx_latitude: 13.1, approx_longitude: 80.29 },
    pricing: { owner_min_price: SECRET.minPrice, payment_terms: 'Bank loan accepted' },
    owner_info: { name: SECRET.ownerName, mobile: SECRET.mobile, email: SECRET.email, address: SECRET.home, ownership_type: 'joint', joint_owners: SECRET.joint, declared: true },
    images: [{ url: 'https://img.example/1.jpg', category: 'exterior', caption: 'Front' }, 'https://img.example/2.jpg'],
    ...extra,
  };
}
async function submit(extra, token = t.owner) {
  const r = await api('POST', '/properties', { token, body: body(extra) });
  assert.equal(r.status, 201, r.text);
  return r.json.data;
}
const admin = (method, path, bodyData, token = t.emp) => api(method, `/admin/properties/${path}`, { token, body: bodyData });
const upload = (id, type, token = t.owner, bytes = h.PNG) => api('POST', `/properties/${id}/documents`, { token, body: h.fileForm('file', bytes, 'image/png', 'deed.png', { type }) });
async function passChecks(id) {
  for (const type of ['sale_deed', 'parent_document', 'encumbrance_certificate']) {
    const d = await upload(id, type);
    assert.equal(d.status, 201, d.text);
    assert.equal((await admin('PUT', `${id}/documents/${d.json.data.id}`, { status: 'verified' })).status, 200);
  }
  assert.equal((await admin('PUT', `${id}/checks`, { location_status: 'verified', legal_status: 'verified', ownership_status: 'verified' })).status, 200);
}
async function publish(id, token = t.owner) {
  const r = await api('POST', `/properties/${id}/publish`, { token });
  assert.equal(r.status, 200, r.text);
}
async function approved(extra) {
  const p = await submit(extra);
  await passChecks(p.id);
  const r = await admin('PUT', `${p.id}/review`, { decision: 'approved' });
  assert.equal(r.status, 200, r.text);
  await publish(p.id);
  return p;
}
const microsite = (p, token = t.owner) => api('POST', '/microsites', {
  token, body: { entity_type: 'property', entity_id: p.id, template_id: 'custom', sections: [{ sectionType: 'hero', sectionData: { title: 'Mine' } }, { sectionType: 'location' }] },
});

describe('submission', () => {
  test('a listing is saved pending, keeps its details and tells the reviewers', async () => {
    const p = await submit({ status: 'active', is_verified: true, is_featured: true, verification: { status: 'approved' } });
    assert.equal(p.status, 'pending');
    assert.equal(p.lifecycle.verification, 'pending');
    assert.equal(p.lifecycle.publishing, 'unpublished');
    assert.equal(p.is_verified, false);
    assert.equal(p.is_featured, false);
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.location.doorNumber, SECRET.door);
    assert.equal(stored.verification.checklist, true);
    assert.ok(!JSON.stringify(stored.ownerInfo).includes(SECRET.home), 'home address is encrypted');
    const images = await PropertyImage.find({ property: p.id }).sort({ sortOrder: 1 }).lean();
    assert.deepEqual(images.map((i) => [i.url, i.category || null]), [['https://img.example/1.jpg', 'exterior'], ['https://img.example/2.jpg', null]]);
    assert.ok(await Notification.exists({ user: u.emp._id, link: `/dashboard/admin/properties/${p.id}` }));
    const mine = await api('GET', `/properties/${p.id}/manage`, { token: t.owner });
    assert.equal(mine.json.data.owner_info.address, SECRET.home);
    assert.equal(mine.json.data.pricing.owner_min_price, SECRET.minPrice);
  });

  test('invalid data is refused and nothing is stored', async () => {
    const before = await Property.countDocuments();
    for (const bad of [
      { price: 0 }, { title: 'short' }, { built_up_area: undefined }, { property_type: 'castle' },
      { location: { approx_latitude: 13 } }, { video_url: 'javascript:alert(1)' }, { owner_info: { mobile: '12' } },
    ]) {
      assert.equal((await api('POST', '/properties', { token: t.owner, body: body(bad) })).status, 422, JSON.stringify(bad));
    }
    assert.equal((await api('POST', '/properties', { token: t.newbie, body: body() })).status, 403);
    assert.equal(await Property.countDocuments(), before);
  });

  test('the same submission sent twice, even at once, makes one listing', async () => {
    const send = body({ submission_key: 'form-key-123456' });
    const results = await Promise.all([1, 2, 3].map(() => api('POST', '/properties', { token: t.owner, body: send })));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 200, 201]);
    assert.equal(new Set(results.map((r) => r.json.data.id)).size, 1);
    assert.equal(await Property.countDocuments({ submissionKey: 'form-key-123456' }), 1);
  });

  test('a failure while saving photos leaves no half-saved listing', async () => {
    const before = await Property.countDocuments();
    const real = PropertyImage.insertMany;
    PropertyImage.insertMany = async () => { throw new Error('simulated'); };
    try { assert.equal((await api('POST', '/properties', { token: t.owner, body: body() })).status, 500); } finally { PropertyImage.insertMany = real; }
    assert.equal(await Property.countDocuments(), before);
  });

  test('a plot is described by its area and drops fields that do not apply', async () => {
    const p = await submit({ property_type: 'plot', built_up_area: undefined, bhk: 4, specs: { plot_area: 2400 }, land: { length: 60, width: 40, corner_plot: true }, residential: { lift: true }, pricing: { area_basis: 'plot' } });
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.bhk, undefined);
    assert.equal(stored.residential, undefined);
    assert.equal(stored.land.cornerPlot, true);
    assert.equal(p.pricing.rate_per_unit, 3125);
  });
});

describe('privacy', () => {
  test('no public response carries a private field', async () => {
    const p = await approved();
    await admin('POST', `${p.id}/notes`, { text: SECRET.note });
    const m = (await microsite(p)).json.data.microsite;
    assert.equal((await api('POST', `/microsites/${m.id}/publish`, { token: t.owner, body: {} })).status, 200);
    await api('POST', `/properties/${p.id}/favorite`, { token: t.buyer });
    const responses = await Promise.all([
      api('GET', '/properties?limit=60'),
      api('GET', `/properties/${p.slug}`),
      api('GET', `/properties/${p.id}`, { token: t.buyer }),
      api('GET', `/properties/${p.id}`, { token: t.owner }),
      api('GET', '/properties/favorites/mine', { token: t.buyer }),
      api('GET', `/properties/share/${p.id}`, { headers: { 'User-Agent': 'WhatsApp/2' } }),
      api('GET', `/properties/${p.id}/summary`),
      api('POST', '/properties/search-assistant', { body: { query: 'apartment in Adyar' } }),
      api('GET', `/microsites/public/${m.slug}`),
      api('GET', `/microsites/for-property/${p.id}`),
      api('GET', `/users/${u.owner._id}`),
      api('GET', `/bots/recommend/property/${p.id}`),
    ]);
    for (const [i, r] of responses.entries()) {
      assert.ok(r.status < 500, `${i}: ${r.status} ${r.text.slice(0, 200)}`);
      // the advertiser's own sign-in phone is a separate thing and follows the contact rule
      assert.deepEqual(leaks(r.text), [], `response ${i}`);
    }
    const detail = responses[1].json.data;
    assert.equal(detail.location.approx_latitude, 13.1);
    assert.equal(detail.location.street, undefined, 'the street is shown only if the lister chooses');
    assert.equal(detail.latitude, undefined);
    assert.equal(detail.review_note, undefined);
    assert.ok(detail.verification_badge.documents_checked.includes('Sale deed'));
    assert.match(detail.verification_badge.note, /not a guarantee/);
    assert.equal(detail.documents, undefined);
  });

  test('the private view is for the lister and the staff in charge of them only', async () => {
    const p = await submit();
    const url = `/properties/${p.id}/manage`;
    assert.equal((await api('GET', url)).status, 401);
    for (const who of ['buyer', 'other', 'outsider']) assert.equal((await api('GET', url, { token: t[who] })).status, 404, who);
    for (const who of ['owner', 'emp', 'admin']) assert.equal((await api('GET', url, { token: t[who] })).status, 200, who);
    assert.ok(!(await api('GET', url, { token: t.owner })).text.includes('internal_notes'));
    assert.equal((await admin('GET', p.id, undefined, t.outsider)).status, 403);
    assert.equal((await admin('GET', p.id, undefined, t.owner)).status, 403);
    assert.equal((await admin('GET', p.id)).status, 200);
    assert.ok(await AuditLog.exists({ action: 'property_private_view', admin: u.emp._id }));
  });
});

describe('legal documents', () => {
  test('only the lister and their staff can add, list or open one, and opening is recorded', async () => {
    const p = await submit();
    const d = await upload(p.id, 'sale_deed');
    assert.equal(d.status, 201, d.text);
    assert.equal(d.json.data.status, 'uploaded');
    const file = `/properties/${p.id}/documents/${d.json.data.id}/file`;
    assert.equal((await api('GET', file)).status, 401);
    for (const who of ['buyer', 'other', 'outsider']) {
      assert.equal((await api('GET', file, { token: t[who] })).status, 404, who);
      assert.equal((await api('GET', `/properties/${p.id}/documents`, { token: t[who] })).status, 404, who);
      assert.equal((await upload(p.id, 'patta', t[who])).status, 404, who);
    }
    const opened = await api('GET', file, { token: t.emp });
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get('cache-control'), 'no-store');
    assert.ok(await AuditLog.exists({ action: 'property_document_view', admin: u.emp._id }));
    const record = await PropertyDocument.findById(d.json.data.id).lean();
    assert.ok(!(await api('GET', `/uploads/${record.fileKey}`)).text.includes('PNG'), 'not served as a public upload');
    assert.ok(!(await api('GET', `/properties/${p.id}/documents`, { token: t.owner })).text.includes(record.fileKey));
  });

  test('wrong content and unknown types are refused; a verified document cannot be removed by its owner', async () => {
    const p = await submit();
    assert.equal((await upload(p.id, 'sale_deed', t.owner, Buffer.from('just some plain text, not a file'))).status, 400);
    assert.equal((await upload(p.id, 'aadhaar')).status, 422);
    assert.equal(await PropertyDocument.countDocuments({ property: p.id }), 0);
    const d = (await upload(p.id, 'patta')).json.data;
    assert.equal((await admin('PUT', `${p.id}/documents/${d.id}`, { status: 'rejected' })).status, 422);
    await admin('PUT', `${p.id}/documents/${d.id}`, { status: 'verified', remarks: SECRET.note });
    const mine = await api('GET', `/properties/${p.id}/documents`, { token: t.owner });
    assert.deepEqual(leaks(mine.text), []);
    assert.equal((await api('DELETE', `/properties/${p.id}/documents/${d.id}`, { token: t.owner })).status, 409);
  });
});

describe('verification', () => {
  test('approval is refused until the checks are done; only an admin may override, with a reason', async () => {
    const p = await submit();
    const early = await admin('PUT', `${p.id}/review`, { decision: 'approved', override_reason: 'Employees cannot override' });
    assert.equal(early.status, 422);
    assert.match(early.json.message, /Sale deed verified/);
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'approved' }, t.admin)).status, 422);
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'approved', override_reason: 'short' }, t.admin)).status, 422);
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'approved' }, t.owner)).status, 403);
    assert.equal((await api('GET', `/properties/${p.slug}`)).status, 404);
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'approved', override_reason: 'Documents seen in person' }, t.admin)).status, 200);
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.status, 'approved');
    assert.equal(stored.isVerified, false, 'an override gives no verified badge');
    assert.ok(await AuditLog.exists({ action: 'property_approval_override' }));
  });

  test('a fully checked listing is approved, recorded, badged and public', async () => {
    const p = await approved();
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.status, 'active');
    assert.equal(stored.isVerified, true);
    assert.equal(String(stored.reviewedBy), String(u.emp._id));
    assert.ok(stored.verification.history.some((e) => e.action === 'approved'));
    assert.equal((await api('GET', `/properties/${p.slug}`)).status, 200);
    assert.ok(await Notification.exists({ user: u.owner._id, link: `/dashboard/property/${p.id}/status` }));
  });

  test('the lister cannot set verification, publishing or featured fields', async () => {
    const p = await submit();
    await api('PUT', `/properties/${p.id}`, { token: t.owner, body: { status: 'active', availability: 'sold', is_verified: true, is_featured: true, verification: { status: 'approved', locationStatus: 'verified' } } });
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.status, 'pending');
    assert.equal(stored.isVerified, false);
    assert.equal(stored.isFeatured, false);
    assert.equal(stored.verification.locationStatus, 'pending');
    assert.notEqual(stored.availability, 'sold');
  });

  test('a material edit unpublishes and needs review; a minor one does not', async () => {
    const p = await approved();
    const put = (b) => api('PUT', `/properties/${p.id}`, { token: t.owner, body: b });
    assert.equal((await put({ amenities: ['Gym'], facing: 'East', pricing: { payment_terms: 'Flexible' } })).json.data.status, 'active');
    const photos = [{ url: 'https://img.example/2.jpg' }, { url: 'https://img.example/1.jpg', caption: 'Moved' }];
    const ids = async () => (await PropertyImage.find({ property: p.id }).lean()).map((i) => String(i._id)).sort();
    const kept = await ids();
    assert.equal((await put({ images: photos, cover_image: 'https://img.example/2.jpg' })).json.data.status, 'active', 'reordering approved photos');
    assert.deepEqual(await ids(), kept, 'photo records are updated, not replaced');
    const changed = await put({ location: { door_number: 'NEW-9' } });
    assert.equal(changed.json.data.status, 'pending');
    assert.equal(changed.json.data.lifecycle.verification, 'reverification_required');
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.isVerified, false);
    assert.equal(stored.verification.locationStatus, 'pending');
    assert.equal(stored.location.surveyNumber, SECRET.survey, 'other details in the group are kept');
    assert.equal((await api('GET', `/properties/${p.slug}`)).status, 404);
  });

  test('a decision on details the reviewer has not seen is refused', async () => {
    const p = await submit();
    const seen = (await admin('GET', p.id)).json.data.property.verification.content_revision;
    await api('PUT', `/properties/${p.id}`, { token: t.owner, body: { price: 8000000 } });
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'rejected', reason: 'No', revision: seen })).status, 409);
  });

  test('rejection keeps it private, shows the reason, keeps files and allows resubmission with history', async () => {
    const p = await submit();
    await upload(p.id, 'sale_deed');
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'rejected' })).status, 422);
    await admin('PUT', `${p.id}/review`, { decision: 'rejected', reason: 'Deed is unreadable' });
    assert.equal((await api('GET', `/properties/${p.slug}`)).status, 404);
    const mine = (await api('GET', `/properties/${p.id}/manage`, { token: t.owner })).json.data;
    assert.equal(mine.review_note, 'Deed is unreadable');
    assert.equal(mine.lifecycle.verification, 'rejected');
    const again = await api('PUT', `/properties/${p.id}`, { token: t.owner, body: { description: 'Clearer scans added' } });
    assert.equal(again.json.data.status, 'pending');
    const stored = await Property.findById(p.id).lean();
    assert.deepEqual(stored.verification.history.map((e) => e.action), ['submitted', 'document_uploaded', 'rejected', 'resubmitted']);
    assert.equal(await PropertyDocument.countDocuments({ property: p.id }), 1);
    assert.equal(await PropertyImage.countDocuments({ property: p.id }), 2);
  });

  test('information requests, reviewer assignment, reopening and queues', async () => {
    const p = await submit();
    await admin('PUT', `${p.id}/request-info`, { message: 'Please add the patta' });
    let mine = (await api('GET', `/properties/${p.id}/manage`, { token: t.owner })).json.data;
    assert.equal(mine.verification.info_request.message, 'Please add the patta');
    await upload(p.id, 'patta');
    mine = (await api('GET', `/properties/${p.id}/manage`, { token: t.owner })).json.data;
    assert.equal(mine.verification.info_request, null);
    assert.equal((await admin('PUT', `${p.id}/assign`, { reviewer_id: String(u.outsider._id) })).status, 422);
    assert.equal((await admin('PUT', `${p.id}/assign`, { reviewer_id: String(u.emp._id) })).status, 200);
    const queue = async (name) => (await api('GET', `/admin/properties?queue=${name}&limit=60`, { token: t.emp })).json.data.map((x) => x.id);
    assert.ok((await queue('in_review')).includes(p.id));
    assert.ok((await queue('missing_documents')).includes(p.id));
    assert.ok((await queue('legal_pending')).includes(p.id));
    assert.ok(!(await queue('approved')).includes(p.id));
    assert.equal((await api('GET', '/admin/properties?queue=nonsense', { token: t.emp })).status, 400);
    const live = await approved();
    assert.equal((await admin('PUT', `${live.id}/reopen`, { reason: 'Complaint received' })).status, 200);
    assert.equal((await api('GET', `/properties/${live.slug}`)).status, 404);
  });
});

describe('publishing after approval', () => {
  test('approval keeps the listing private until its lister publishes it', async () => {
    const p = await submit();
    const publishAs = (token) => api('POST', `/properties/${p.id}/publish`, { token });
    assert.equal((await publishAs(t.owner)).status, 409, 'not before approval');
    await passChecks(p.id);
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'approved' })).status, 200);

    assert.equal((await Property.findById(p.id).lean()).status, 'approved');
    for (const token of [undefined, t.other, t.buyer]) assert.equal((await api('GET', `/properties/${p.slug}`, { token })).status, 404);
    assert.ok(!(await api('GET', '/properties?city=Chennai&limit=60')).text.includes(p.slug));
    const mine = (await api('GET', '/properties/mine/list', { token: t.owner })).json.data.find((x) => x.id === p.id);
    assert.deepEqual([mine.lifecycle.verification, mine.lifecycle.publishing], ['approved', 'unpublished']);

    // no other request publishes it
    await api('PUT', `/properties/${p.id}`, { token: t.owner, body: { status: 'active', availability: 'sold' } });
    assert.equal((await Property.findById(p.id).lean()).status, 'approved');
    assert.equal((await api('PUT', `/admin/properties/${p.id}/status`, { token: t.emp, body: { status: 'active' } })).status, 409);
    assert.equal((await admin('PUT', `${p.id}/review`, { decision: 'approved' })).status, 409, 'already approved');
    for (const [token, status] of [[undefined, 401], [t.other, 404], [t.buyer, 404], [t.emp, 404]]) assert.equal((await publishAs(token)).status, status);

    const done = await Promise.all([publishAs(t.owner), publishAs(t.owner)]);
    assert.deepEqual(done.map((r) => r.status).sort(), [200, 409]);
    const stored = await Property.findById(p.id).lean();
    assert.equal(stored.status, 'active');
    assert.equal(stored.verification.history.filter((e) => e.action === 'published').length, 1);
    assert.equal((await api('GET', `/properties/${p.slug}`)).status, 200);
  });

  test('a material edit before publishing needs a new review; an admin may publish for the lister', async () => {
    const p = await submit();
    await passChecks(p.id);
    await admin('PUT', `${p.id}/review`, { decision: 'approved' });
    const changed = await api('PUT', `/properties/${p.id}`, { token: t.owner, body: { price: 8100000 } });
    assert.equal(changed.json.data.status, 'pending');
    assert.equal((await api('POST', `/properties/${p.id}/publish`, { token: t.owner })).status, 409);
    await passChecks(p.id);
    await admin('PUT', `${p.id}/review`, { decision: 'approved' });
    await publish(p.id, t.admin);
    assert.ok(await AuditLog.exists({ action: 'property_publish', admin: u.admin._id }));
  });
});

describe('microsite while a listing is pending', () => {
  test('it can be designed, saved and previewed by its owner, but not published or seen', async () => {
    const p = await submit();
    const made = await microsite(p);
    assert.equal(made.status, 201, made.text);
    const m = made.json.data.microsite;
    const saved = await api('PUT', `/microsites/${m.id}/draft`, { token: t.owner, body: { revision: 0, theme: { primaryColor: '#123456' } } });
    assert.equal(saved.status, 200);
    const preview = await api('GET', `/microsites/public/${m.slug}?preview=1`, { token: t.owner });
    assert.equal(preview.status, 200);
    assert.deepEqual(leaks(preview.text), []);
    assert.equal((await api('GET', `/microsites/public/${m.slug}?preview=1`, { token: t.other })).status, 404);
    assert.equal((await api('GET', `/microsites/public/${m.slug}`)).status, 404);
    assert.equal((await api('POST', `/microsites/${m.id}/publish`, { token: t.owner, body: {} })).status, 422);
    assert.equal((await api('PUT', `/admin/microsites/${m.id}/status`, { token: t.admin, body: { status: 'published' } })).status, 409);
    const state = async () => (await api('GET', '/properties/mine/list', { token: t.owner })).json.data.find((x) => x.id === p.id).microsite_state;
    assert.equal(await state(), 'draft');

    await passChecks(p.id);
    await admin('PUT', `${p.id}/review`, { decision: 'approved' });
    assert.equal(await state(), 'draft', 'the listing is not published yet');
    assert.equal((await api('POST', `/microsites/${m.id}/publish`, { token: t.owner, body: {} })).status, 422);
    await publish(p.id);
    assert.equal(await state(), 'ready_to_publish');
    assert.equal((await api('GET', `/microsites/public/${m.slug}`)).status, 404, 'approval does not publish it');
    assert.equal((await api('POST', `/microsites/${m.id}/publish`, { token: t.owner, body: {} })).status, 200);
    assert.equal((await api('GET', `/microsites/public/${m.slug}`)).status, 200);

    await api('PUT', `/properties/${p.id}`, { token: t.owner, body: { price: 6900000 } });
    assert.equal((await api('GET', `/microsites/public/${m.slug}`)).status, 404, 'losing approval hides it');
    assert.equal((await api('GET', `/microsites/for-property/${p.id}`)).status, 404);
    assert.equal(await state(), 'unpublished');
  });
});

describe('public search', () => {
  let ids;
  before(async () => {
    const mk = (title, extra) => h.makeProperty(u.owner, { title, city: 'Searchville', locality: 'North', ...extra });
    ids = {
      small: await mk('Small flat near the lake', { price: 2000000, builtUpArea: 600, bhk: 1, facing: 'East' }),
      large: await mk('Large family home', { price: 9000000, builtUpArea: 3000, bhk: 6, facing: 'West', furnishing: 'fully-furnished', amenities: ['Lift', 'Gym'] }),
      land: await mk('Acre of land', { price: 5000000, propertyType: 'plot', builtUpArea: undefined, specs: { plotArea: 1 }, areaUnit: 'acre', bhk: undefined, locality: 'South' }),
      sold: await mk('Sold flat', { status: 'sold' }),
      hidden: await mk('Pending flat', { status: 'pending' }),
    };
  });
  const find = async (query) => {
    const r = await api('GET', `/properties?city=Searchville&${query}`);
    assert.equal(r.status, 200, r.text);
    return r.json.data.map((p) => p.title);
  };

  test('filters combine, areas compare across units, and unapproved listings never match', async () => {
    assert.deepEqual((await find('sort=price-low')), ['Small flat near the lake', 'Acre of land', 'Large family home']);
    assert.deepEqual(await find('minArea=1000&sort=area-high'), ['Acre of land', 'Large family home']);
    assert.deepEqual(await find('maxArea=1000'), ['Small flat near the lake']);
    assert.deepEqual(await find('bhk=5'), ['Large family home']);
    assert.deepEqual(await find('facing=east'), ['Small flat near the lake']);
    assert.deepEqual(await find('furnishing=fully-furnished&amenities=Lift,Gym&maxPrice=9500000'), ['Large family home']);
    assert.deepEqual(await find('availability=sold'), ['Sold flat']);
    assert.deepEqual(await find('q=lake&sort=relevance'), ['Small flat near the lake']);
    assert.deepEqual(await find('status=pending&availability=pending&q=Pending'), []);
    const loc = await api('GET', '/properties/meta/localities?city=Searchville&q=sou');
    assert.deepEqual(loc.json.data, [{ locality: 'South', count: 1 }]);
    const cards = (await api('GET', '/properties?city=Searchville')).json.data;
    assert.ok(cards.every((c) => Array.isArray(c.photos)));
    assert.ok(ids.hidden);
  });
});

describe('similar listings', () => {
  test('come as public cards, with nothing private', async () => {
    const live = await Property.findOne({ status: 'active' }).lean();
    const { _id, ...copy } = live;
    const other = await Property.create({ ...copy, slug: 'similar-card-check', submissionKey: undefined, status: 'active', address: SECRET.address });
    const r = await api('GET', `/bots/recommend/property/${live._id}`);
    assert.equal(r.status, 200);
    const card = r.json.data.find((x) => x.slug === other.slug);
    assert.ok(card, 'the similar listing is offered');
    assert.equal(card.property_type, other.propertyType);
    assert.ok(card.why);
    assert.equal(card.owner_phone, undefined);
    assert.equal(card.owner_email, undefined);
    assert.deepEqual(leaks(r.text), []);
  });
});

describe('buyer enquiry outbox', () => {
  test('show the status, never the notes or scoring of the lister', async () => {
    const live = await Property.findOne({ status: 'active' }).lean();
    await require('../src/models/Lead').create({
      receiver: live.user, sender: u.buyer._id, property: live._id, name: 'Buyer', phone: '7999999901', status: 'contacted',
      score: 90, temperature: 'hot', scoreReasons: ['HIDDEN-NOTE internal remark'], assignReason: 'HIDDEN-NOTE internal remark',
      bookingNotes: 'HIDDEN-NOTE internal remark', notes: [{ text: 'HIDDEN-NOTE internal remark', author: live.user }],
    });
    const r = await api('GET', '/leads', { token: t.buyer });
    assert.equal(r.status, 200);
    assert.equal(r.json.data[0].status, 'contacted');
    assert.ok(r.json.data[0].created_at || r.json.data[0].createdAt);
    assert.equal(r.json.data[0].notes, undefined);
    assert.equal(r.json.data[0].temperature, undefined);
    assert.deepEqual(leaks(r.text), []);
  });

  test('lists each listing once, with a count, and pages the result', async () => {
    const Lead = require('../src/models/Lead');
    const live = await Property.find({ status: 'active' }).limit(3).lean();
    await Lead.deleteMany({ sender: u.buyer._id });
    for (const p of live) {
      for (let i = 0; i < 2; i++) await Lead.create({ receiver: p.user, sender: u.buyer._id, property: p._id, name: 'P', phone: '7999999950', status: 'new' });
    }
    const r = await api('GET', '/leads?limit=2', { token: t.buyer });
    assert.equal(r.json.total, live.length, 'two enquiries about one property are one row');
    assert.equal(r.json.data.length, Math.min(2, live.length));
    assert.ok(r.json.data.every((l) => l.enquiry_count === 2));
    assert.equal(r.json.pages, Math.ceil(live.length / 2));
  });
});
