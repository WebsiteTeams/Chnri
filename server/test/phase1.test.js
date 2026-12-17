// Phase 1: site visits, project re-verification, employee security, contact
// protection and durable file storage.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const bcrypt = require('bcryptjs');
const h = require('./helpers');
const User = require('../src/models/User');
const Property = require('../src/models/Property');
const Project = require('../src/models/Project');
const Lead = require('../src/models/Lead');
const SiteVisit = require('../src/models/SiteVisit');
const VisitFeedback = require('../src/models/VisitFeedback');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');
const Microsite = require('../src/models/Microsite');
const ServiceOffering = require('../src/models/ServiceOffering');
const BuilderDocument = require('../src/models/BuilderDocument');
const PropertyImage = require('../src/models/PropertyImage');
const store = require('../src/utils/fileStore');
const { LEGACY_DIR } = require('../src/utils/fileCrypto');

const { api } = h;
const u = {};
const t = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PDF = Buffer.from('%PDF-1.7\n%plain-marker-for-storage-test\n');
const NOT_AN_ID = '0123456789abcdef01234567';
let seq = 0;

before(async () => {
  await h.start();
  u.admin = await h.makeUser('admin');
  u.owner = await h.makeUser('owner');
  u.owner2 = await h.makeUser('owner');
  u.buyer = await h.makeUser('buyer');
  u.buyer2 = await h.makeUser('buyer');
  u.builder = await h.makeUser('builder', { companyName: 'Original Builders' });
  u.builder2 = await h.makeUser('builder');
  u.empOwners = await h.makeUser('employee', { managedPortals: ['owner'] });
  u.empBuilders = await h.makeUser('employee', { managedPortals: ['builder'] });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

const makeProject = (builder, extra = {}) => {
  seq += 1;
  return Project.create({
    builder: builder._id, name: `Phase One Residency ${seq}`, slug: `phase-one-${seq}-${process.pid}`,
    locality: 'OMR', city: 'Chennai', reraNo: 'TN/29/1/2025', projectType: 'apartment', minPrice: 5000000, maxPrice: 9000000,
    reraPromoterName: 'Original Builders', surveyNumbers: ['45/2'], village: 'Navalur', taluk: 'Thiruporur', district: 'Chengalpattu',
    landOwnershipType: 'owned', possessionOn: new Date('2028-06-30'), verificationStatus: 'verified', ...extra,
  });
};
const state = async (p) => (await Project.findById(p._id).lean()).verificationStatus;

/* =========================================================== site visits */
describe('site visits and feedback', () => {
  let property; let visit; let lead;
  const book = (token, extra = {}) => api('POST', '/bots/visit', {
    token, body: { consent: true, property_id: String(property._id), name: 'Visiting Buyer', phone: '7300000001', visit_on: '2099-03-14', slot: 'morning', ...extra },
  });
  const move = (id, status, token = t.owner) => api('PATCH', `/bots/visits/${id}`, { token, body: { status } });
  const feedback = (id, token, body = { rating: 4, interested: 'no', concerns: 'Parking' }) => api('POST', `/bots/visits/${id}/feedback`, { token, body });

  before(async () => {
    property = await h.makeProperty(u.owner);
    const booked = await book(t.buyer);
    assert.equal(booked.status, 201);
    visit = await SiteVisit.findById(booked.json.data.visit_id).lean();
    lead = await Lead.findById(visit.lead).lean();
  });

  test('the advertiser and the visitor each see the booking with the fields the page needs', async () => {
    for (const [token, role] of [[t.owner, 'host'], [t.buyer, 'visitor']]) {
      const r = await api('GET', '/bots/visits', { token });
      assert.equal(r.status, 200);
      const v = r.json.data.find((x) => x.id === String(visit._id));
      assert.equal(v.role, role);
      assert.equal(v.visit_on, '2099-03-14');
      assert.equal(v.host_id, String(u.owner._id));
      assert.equal(v.property_title, property.title);
      assert.equal(v.property_slug, property.slug);
      assert.equal(v.name, 'Visiting Buyer');
      assert.equal(v.phone, '7300000001');
      assert.equal(v.status, 'requested');
      assert.equal(v.feedback, null);
      assert.equal(v.lead, undefined, 'the advertiser\'s lead record is not handed out');
    }
  });

  test('nobody else sees it, and signing in is required', async () => {
    assert.equal((await api('GET', '/bots/visits', { token: t.buyer2 })).json.data.length, 0);
    assert.equal((await api('GET', '/bots/visits', { token: t.owner2 })).json.data.length, 0);
    assert.equal((await api('GET', '/bots/visits')).status, 401);
  });

  test('a deleted listing does not break the list', async () => {
    const gone = await h.makeProperty(u.owner2);
    await SiteVisit.create({ property: gone._id, host: u.owner2._id, name: 'X', phone: '7300000009', visitOn: new Date('2099-01-01'), slot: 'morning' });
    await Property.findByIdAndDelete(gone._id);
    const r = await api('GET', '/bots/visits', { token: t.owner2 });
    assert.equal(r.status, 200);
    assert.equal(r.json.data[0].property_title, 'Listing no longer available');
    assert.equal(r.json.data[0].property_available, false);
  });

  test('a visit takes a time between 9 AM and 6 PM and keeps it', async () => {
    const ok = await book(t.buyer, { slot: undefined, visit_time: '14:30', visit_on: '2099-05-05', phone: '7300000010' });
    assert.equal(ok.status, 201, ok.text);
    const list = await api('GET', '/bots/visits', { token: t.buyer });
    const mine = list.json.data.find((v) => v.visit_on === '2099-05-05');
    assert.equal(mine.visit_time, '14:30');
    assert.equal(mine.slot, 'afternoon');
    assert.equal((await book(t.buyer, { slot: undefined, visit_time: '08:30', visit_on: '2099-05-06', phone: '7300000011' })).status, 422);
    assert.equal((await book(t.buyer, { slot: undefined, visit_time: '18:30', visit_on: '2099-05-06', phone: '7300000011' })).status, 422);
    assert.equal((await book(t.buyer, { slot: undefined, visit_on: '2099-05-06', phone: '7300000011' })).status, 422, 'a time or a slot is needed');
    const times = await api('GET', '/bots/visit-times?date=2099-05-06');
    assert.equal(times.json.data.times[0], '09:00');
    assert.equal(times.json.data.times.at(-1), '18:00');
  });

  test('bad dates, ids and statuses are refused', async () => {
    assert.equal((await book(t.buyer, { visit_on: '2099-13-45', phone: '7300000002' })).status, 422);
    assert.equal((await book(t.buyer, { visit_on: '2099-02-30', phone: '7300000002' })).status, 422);
    assert.equal((await move('abc', 'confirmed')).status, 404);
    assert.equal((await move(NOT_AN_ID, 'confirmed')).status, 404);
    assert.equal((await move(String(visit._id), 'finished')).status, 422);
    assert.equal((await feedback('abc', t.buyer)).status, 404);
    assert.equal((await feedback(NOT_AN_ID, t.buyer)).status, 404);
  });

  test('only the advertiser moves a visit, and only forwards', async () => {
    assert.equal((await move(String(visit._id), 'confirmed', t.buyer)).status, 403);
    assert.equal((await move(String(visit._id), 'confirmed', t.owner2)).status, 403);
    assert.equal((await move(String(visit._id), 'completed')).status, 409, 'not before it is confirmed');
    assert.equal((await feedback(String(visit._id), t.buyer)).status, 409, 'no feedback before the visit');
    assert.equal((await move(String(visit._id), 'confirmed')).status, 200);
    assert.equal((await move(String(visit._id), 'completed')).status, 200);
    assert.equal((await move(String(visit._id), 'cancelled')).status, 409);
    const note = await Notification.findOne({ user: u.buyer._id, kind: 'feedback' }).lean();
    assert.equal(note.link, '/account/visits', 'a buyer is sent to a page they can open');
  });

  test('only the person who booked can leave feedback', async () => {
    assert.equal((await feedback(String(visit._id))).status, 401);
    for (const who of ['owner', 'buyer2', 'admin', 'owner2']) {
      assert.equal((await feedback(String(visit._id), t[who])).status, 403, who);
    }
    const anonymous = await SiteVisit.create({ property: property._id, host: u.owner._id, name: 'Walk In', phone: '7300000003', visitOn: new Date('2099-01-01'), slot: 'morning', status: 'completed' });
    assert.equal((await feedback(String(anonymous._id), t.buyer)).status, 403, 'a booking with no account takes no feedback');
    assert.equal(await VisitFeedback.countDocuments(), 0);
  });

  test('feedback is validated, saved once even under a race, and changes no lead', async () => {
    assert.equal((await feedback(String(visit._id), t.buyer, { rating: 9, interested: 'no' })).status, 422);
    assert.equal((await feedback(String(visit._id), t.buyer, { rating: 3 })).status, 422);
    assert.equal((await feedback(String(visit._id), t.buyer, { rating: 3, interested: 'no', concerns: 'x'.repeat(401) })).status, 422);
    const before = await Lead.findById(lead._id).lean();
    const results = await Promise.all(Array.from({ length: 6 }, () => feedback(String(visit._id), t.buyer)));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409, 409]);
    assert.equal(await VisitFeedback.countDocuments({ visit: visit._id }), 1);
    const afterwards = await Lead.findById(lead._id).lean();
    assert.equal(afterwards.status, before.status);
    assert.equal(afterwards.score, before.score);
    assert.equal(afterwards.temperature, before.temperature);
    const mine = (await api('GET', '/bots/visits', { token: t.owner })).json.data.find((x) => x.id === String(visit._id));
    assert.equal(mine.rating, 4);
    assert.equal(mine.feedback.concerns, 'Parking');
    assert.equal(mine.can_feedback, false);
  });

  test('cancelling the only open visit takes the lead out of "visit scheduled", and a cancelled visit takes no feedback', async () => {
    const booked = await book(t.buyer2, { phone: '7300000004', visit_on: '2099-04-01' });
    const id = booked.json.data.visit_id;
    const row = await SiteVisit.findById(id).lean();
    assert.equal((await Lead.findById(row.lead).lean()).status, 'visit-scheduled');
    assert.equal((await move(id, 'cancelled')).status, 200);
    assert.equal((await Lead.findById(row.lead).lean()).status, 'contacted');
    assert.equal((await feedback(id, t.buyer2)).status, 409);
    assert.equal((await move(id, 'completed')).status, 409);
  });
});

/* ================================================ project re-verification */
describe('project re-verification', () => {
  const edit = (p, body, token = t.builder) => api('PUT', `/projects/${p._id}`, { token, body });
  const review = (p, body, token = t.admin) => api('PUT', `/admin/projects/${p._id}/verification`, { token, body });
  const isPublic = async (p) => (await api('GET', `/projects/${p._id}`)).status === 200;

  test('minor edits, and re-sending the stored values, keep the approval', async () => {
    const p = await makeProject(u.builder);
    const minor = await edit(p, { tagline: 'New line', description: 'Reworded.', amenities: ['Lift'], status: 'completed' });
    assert.equal(minor.status, 200);
    assert.equal(minor.json.meta.reverification_required, false);
    const same = await edit(p, { name: p.name, city: 'Chennai', locality: 'OMR', rera_no: p.reraNo, min_price: '5000000', possession_on: '2028-06-30', project_type: 'apartment' });
    assert.equal(same.json.meta.reverification_required, false);
    assert.equal(await state(p), 'verified');
    assert.ok(await isPublic(p));
  });

  const MATERIAL = {
    name: 'Totally Different Name', project_type: 'villa', city: 'Salem', locality: 'Fairlands', address: '9 New Road',
    rera_no: 'TN/99/9/2026', configuration: '5 BHK', min_price: 1, max_price: 99000000, min_area: 10, max_area: 20,
    total_units: 5, towers: 9, possession_on: '2031-01-01',
  };
  for (const [field, value] of Object.entries(MATERIAL)) {
    test(`changing ${field} takes a verified project off the public site`, async () => {
      const p = await makeProject(u.builder);
      const r = await edit(p, { [field]: value });
      assert.equal(r.status, 200);
      assert.equal(r.json.meta.reverification_required, true);
      assert.equal(await state(p), 'submitted');
      assert.equal(await isPublic(p), false);
      assert.ok(!(await api('GET', '/projects?limit=60')).json.data.some((x) => x.id === String(p._id)));
    });
  }

  test('the old values are kept, reviewers are told, and the builder cannot restore the badge', async () => {
    const p = await makeProject(u.builder);
    await edit(p, { city: 'Salem' });
    const entry = await AuditLog.findOne({ project: p._id, action: 'project_material_change' }).lean();
    assert.deepEqual(entry.changes, [{ field: 'city', from: 'Chennai', to: 'Salem' }]);
    assert.equal(String(entry.admin), String(u.builder._id));
    assert.ok((await Project.findById(p._id).lean()).materialChangedAt);
    assert.ok(await Notification.exists({ user: u.empBuilders._id, link: `/dashboard/admin/projects/${p._id}/verification` }));
    await edit(p, { verificationStatus: 'verified', verification_status: 'verified', tagline: 'x' });
    assert.equal(await state(p), 'submitted');
    assert.equal((await review(p, { decision: 'verified' }, t.builder)).status, 403);
    const detail = await api('GET', `/admin/projects/${p._id}`, { token: t.empBuilders });
    assert.equal(detail.json.data.history[0].changes[0].from, 'Chennai');
  });

  test('approval must quote the version reviewed; the right one restores public visibility', async () => {
    const p = await makeProject(u.builder);
    await edit(p, { city: 'Salem' });
    const first = (await Project.findById(p._id).lean()).materialChangedAt.toISOString();
    assert.equal((await review(p, { decision: 'verified' })).status, 409, 'no version');
    await sleep(5);
    await edit(p, { city: 'Madurai' });
    assert.equal((await review(p, { decision: 'verified', reviewed_version: first })).status, 409, 'changed since it was read');
    assert.equal(await isPublic(p), false);
    const current = (await Project.findById(p._id).lean()).materialChangedAt.toISOString();
    assert.equal((await review(p, { decision: 'verified', reviewed_version: current }, t.empBuilders)).status, 200);
    assert.ok(await isPublic(p));
  });

  test('a new document or new verification details also need a fresh review', async () => {
    const doc = await makeProject(u.builder);
    const up = await api('POST', `/projects/${doc._id}/documents`, { token: t.builder, body: h.fileForm('file', PDF, 'application/pdf', 'rera-new.pdf', { type: 'rera_certificate' }) });
    assert.equal(up.status, 201);
    assert.equal(await state(doc), 'submitted');

    const details = await makeProject(u.builder);
    const url = `/projects/${details._id}/verification-details`;
    const unchanged = await api('PUT', url, { token: t.builder, body: { village: 'Navalur', survey_numbers: ['45/2'] } });
    assert.equal(unchanged.status, 200);
    assert.equal(await state(details), 'verified');
    for (const body of [{ village: 'Siruseri' }, { taluk: 'Vandalur' }, { district: 'Chennai' }, { survey_numbers: ['99/1'] },
      { rera_promoter_name: 'Someone Else' }, { land_ownership_type: 'jda_poa', landowner_name: 'A Landowner' }]) {
      const r = await api('PUT', url, { token: t.builder, body });
      assert.equal(r.status, 200, JSON.stringify(body));
      assert.equal(await state(details), 'submitted');
    }
    await Project.findByIdAndUpdate(details._id, { verificationStatus: 'under_review' });
    assert.equal((await api('PUT', url, { token: t.builder, body: { village: 'Other' } })).status, 409, 'locked while being reviewed');
  });

  test('renaming the builder sends their reviewed projects back; other builders are unaffected', async () => {
    const mine = await makeProject(u.builder2);
    const theirs = await makeProject(u.builder);
    assert.equal((await api('PUT', '/auth/profile', { token: t.builder2, body: { city: 'Chennai' } })).status, 200);
    assert.equal(await state(mine), 'verified');
    await api('PUT', '/auth/profile', { token: t.builder2, body: { company_name: 'A Different Promoter' } });
    assert.equal(await state(mine), 'submitted');
    assert.equal(await state(theirs), 'verified');
    await api('PUT', '/auth/profile', { token: t.builder2, body: { company_name: '' } });
  });

  test('only the owner or an admin edits; an admin edit keeps the approval; an unapproved builder is not verified', async () => {
    const p = await makeProject(u.builder);
    assert.equal((await edit(p, { city: 'Salem' }, t.builder2)).status, 403);
    assert.equal((await edit(p, { city: 'Salem' }, t.empBuilders)).status, 403);
    assert.equal((await edit(p, { city: 'Salem' }, t.admin)).status, 200);
    assert.equal(await state(p), 'verified');
    const pending = await h.makeUser('builder', { approvalStatus: 'pending' });
    const q = await makeProject(pending, { verificationStatus: 'submitted' });
    assert.equal((await review(q, { decision: 'verified' })).status, 409);
    assert.equal(await state(q), 'submitted');
  });
});

/* ======================================================= employee security */
describe('employee accounts', () => {
  const create = (n) => api('POST', '/admin/employees', {
    token: t.admin, body: { name: `New Staff ${n}`, email: `new.staff.${n}@test.local`, phone: `76000000${String(n).padStart(2, '0')}`, managed_portals: ['owner'] },
  });
  const signIn = (email, password) => api('POST', '/auth/login', { body: { email, password } });
  const STRONG = 'Chosen#Word2026';

  test('each new account gets its own random password, shown once and stored only as a hash', async () => {
    const [a, b] = [await create(1), await create(2)];
    assert.equal(a.status, 201);
    assert.equal(a.headers.get('cache-control'), 'no-store');
    const pa = a.json.meta.temporaryPassword;
    assert.notEqual(pa, b.json.meta.temporaryPassword);
    assert.equal(pa.length, 16);
    const row = await User.findOne({ email: 'new.staff.1@test.local' }).select('+passwordHash').lean();
    assert.ok(await bcrypt.compare(pa, row.passwordHash));
    assert.ok(!JSON.stringify(row).includes(pa));
    assert.equal(row.mustChangePassword, true);
    const list = await api('GET', '/admin/employees', { token: t.admin });
    assert.ok(!list.text.includes(pa));
    assert.ok(!list.text.includes('passwordHash'));
    assert.ok(!JSON.stringify(await AuditLog.find().lean()).includes(pa));
    assert.ok(await AuditLog.exists({ action: 'employee_create', targetUser: row._id, admin: u.admin._id }));
  });

  test('until it is replaced, the server allows nothing but changing it', async () => {
    const made = await create(3);
    const temp = made.json.meta.temporaryPassword;
    const email = 'new.staff.3@test.local';
    const login = await signIn(email, temp);
    assert.equal(login.status, 200);
    const token = login.json.token;
    const hidden = await h.makeProperty(u.owner, { status: 'pending' });
    for (const [method, url, body] of [
      ['GET', '/admin/overview'], ['GET', '/admin/users'], ['GET', '/admin/leads'], ['GET', '/admin/staff-dashboard'],
      ['PUT', `/admin/properties/${hidden._id}/review`, { decision: 'approved' }],
      ['PUT', `/admin/properties/${hidden._id}/status`, { status: 'active' }],
      ['GET', '/bots/visits'], ['GET', '/bots/notifications'], ['PUT', '/auth/profile', { name: 'Renamed' }],
      ['GET', `/plot-maps/property/${hidden._id}`],
    ]) {
      const r = await api(method, url, { token, body });
      assert.equal(r.status, 403, `${method} ${url}`);
      assert.equal(r.json.code, 'PASSWORD_CHANGE_REQUIRED', `${method} ${url}`);
    }
    assert.equal((await api('GET', `/properties/${hidden._id}`, { token })).status, 404, 'no staff preview through optional sign-in');
    assert.equal((await api('GET', '/auth/me', { token })).status, 200);
    assert.equal((await Property.findById(hidden._id).lean()).status, 'pending');

    const change = (next) => api('PUT', '/auth/password', { token, body: { current_password: temp, new_password: next } });
    for (const weak of ['short1!A', 'alllowercase#12', 'NoNumbers#Here', 'NoSymbols12345', 'New.staff.3#A1']) {
      assert.equal((await change(weak)).status, 422, weak);
    }
    assert.equal((await change(temp)).status, 400);
    const done = await change(STRONG);
    assert.equal(done.status, 200);
    assert.equal((await api('GET', '/admin/overview', { token })).status, 401, 'the temporary-password session ends');
    assert.equal((await api('GET', '/admin/overview', { token: done.json.token })).status, 200);
    assert.equal((await signIn(email, temp)).status, 401);
    const row = await User.findOne({ email }).lean();
    assert.equal(row.mustChangePassword, false);
    assert.equal(row.tempPasswordExpiresAt, undefined);
    assert.ok(await AuditLog.exists({ action: 'password_change', targetUser: row._id }));
    assert.ok(await AuditLog.exists({ action: 'access_denied', admin: row._id }));
  });

  test('a reset issues a different password; expired and pre-existing shared ones do not work', async () => {
    const made = await create(4);
    const id = made.json.data.id;
    const reset = await api('PUT', `/admin/employees/${id}`, { token: t.admin, body: { reset_password: true } });
    assert.notEqual(reset.json.meta.temporaryPassword, made.json.meta.temporaryPassword);
    assert.ok(!reset.json.message.includes(reset.json.meta.temporaryPassword));
    assert.ok(await AuditLog.exists({ action: 'employee_password_reset', targetUser: id }));

    const login = await signIn('new.staff.4@test.local', reset.json.meta.temporaryPassword);
    await User.findByIdAndUpdate(id, { tempPasswordExpiresAt: new Date(Date.now() - 1000) });
    assert.equal((await signIn('new.staff.4@test.local', reset.json.meta.temporaryPassword)).status, 403);
    assert.equal((await api('GET', '/auth/me', { token: login.json.token })).status, 401);

    // an account created before this change: flagged, with no expiry recorded
    const legacy = await h.makeUser('employee', { managedPortals: ['owner'], mustChangePassword: true });
    assert.equal((await signIn(legacy.email, h.PASSWORD)).status, 403);
  });

  test('a property cannot be made live without going through review', async () => {
    for (const from of ['pending', 'rejected']) {
      for (const to of ['active', 'sold', 'rented', 'inactive']) {
        const p = await h.makeProperty(u.owner, { status: from });
        for (const token of [t.empOwners, t.admin]) {
          assert.equal((await api('PUT', `/admin/properties/${p._id}/status`, { token, body: { status: to } })).status, 409, `${from} → ${to}`);
        }
        assert.equal((await Property.findById(p._id).lean()).status, from);
      }
    }
    const p = await h.makeProperty(u.owner, { status: 'pending' });
    assert.equal((await api('PUT', `/admin/properties/${p._id}/verify`, { token: t.empOwners, body: { is_verified: true } })).status, 409);
    assert.equal((await api('PUT', `/admin/properties/${p._id}/feature`, { token: t.empOwners, body: { is_featured: true } })).status, 409);
    assert.ok(await AuditLog.exists({ action: 'property_status_refused', admin: u.empOwners._id }));
    // the proper route still works
    assert.equal((await api('PUT', `/admin/properties/${p._id}/review`, { token: t.empOwners, body: { decision: 'approved' } })).status, 200);
    assert.equal((await api('PUT', `/admin/properties/${p._id}/status`, { token: t.empOwners, body: { status: 'sold' } })).status, 409, 'staff cannot publish it by changing the status');
    assert.equal((await api('POST', `/properties/${p._id}/publish`, { token: await h.login(await require('../src/models/User').findById(p.user)) })).status, 200);
    assert.equal((await api('PUT', `/admin/properties/${p._id}/status`, { token: t.empOwners, body: { status: 'sold' } })).status, 200);
    assert.ok(await AuditLog.exists({ action: 'property_status', previousStatus: 'active', newStatus: 'sold' }));
  });

  test('an unapproved account cannot get anything live, by staff or by itself', async () => {
    const owner = await h.makeUser('owner', { approvalStatus: 'rejected' });
    const p = await h.makeProperty(owner, { status: 'inactive' });
    assert.equal((await api('PUT', `/admin/properties/${p._id}/status`, { token: t.empOwners, body: { status: 'active' } })).status, 409);
    assert.equal((await api('PUT', `/properties/${p._id}`, { token: await h.login(owner), body: { status: 'active' } })).status, 403);
    assert.equal((await api('PUT', `/admin/users/${owner._id}/verify`, { token: t.empOwners, body: { is_verified: true } })).status, 409);
    const provider = await h.makeUser('service', { approvalStatus: 'pending' });
    const s = await ServiceOffering.create({ user: provider._id, title: 'Unapproved Service', slug: `unapproved-${process.pid}`, category: 'Interiors', status: 'inactive' });
    assert.equal((await api('PUT', `/admin/services/${s._id}/status`, { token: t.admin, body: { status: 'active' } })).status, 409);
    assert.equal((await api('PUT', `/services/${s._id}`, { token: await h.login(provider), body: { status: 'active' } })).status, 403);
  });

  test('employees stay inside their assignment and away from staff accounts; refusals are logged', async () => {
    const outside = await h.makeProperty(u.builder, { status: 'pending' });
    assert.equal((await api('PUT', `/admin/properties/${outside._id}/review`, { token: t.empOwners, body: { decision: 'approved' } })).status, 403);
    for (const [method, url, body] of [
      ['GET', '/admin/employees'], ['POST', '/admin/employees', {}],
      ['PUT', `/admin/employees/${u.empOwners._id}`, { managed_portals: ['builder'] }],
      ['PUT', `/admin/users/${u.empOwners._id}/approval`, { approval_status: 'approved' }],
      ['PUT', `/admin/users/${u.admin._id}/status`, { status: 'suspended' }],
      ['PUT', `/admin/users/${u.builder._id}/status`, { status: 'suspended' }],
    ]) {
      assert.equal((await api(method, url, { token: t.empOwners, body })).status, 403, `${method} ${url}`);
    }
    await sleep(150);
    assert.ok(await AuditLog.exists({ action: 'access_denied', admin: u.empOwners._id, reason: /admin\/employees/ }));
    const all = await api('GET', '/admin/audit-logs?limit=60', { token: t.admin });
    assert.ok(all.json.data.some((r) => r.action === 'access_denied'));
    const theirs = await api('GET', '/admin/audit-logs?limit=60', { token: t.empOwners });
    assert.ok(!theirs.json.data.some((r) => r.action === 'access_denied'));
  });
});

/* ======================================================= contact details */
describe('advertiser contact details', () => {
  let advertiser; let token;
  const unitPhone = '7555500001';

  before(async () => {
    advertiser = await h.makeUser('owner', { name: 'Contact Advertiser' }); // the default test name contains the phone number
    token = await h.login(advertiser);
  });

  /** a listing with a published microsite and a published plot map */
  async function listing() {
    const p = await h.makeProperty(advertiser, { propertyType: 'plot' });
    const map = await api('PUT', `/plot-maps/property/${p._id}`, { token, body: { layoutImage: 'https://example.com/layout.jpg' } });
    const mapId = map.json.data.project._id;
    const unit = await api('POST', `/plot-maps/${mapId}/units`, { token, body: { propertyNumber: '1', contactPhone: unitPhone, polygon: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] } });
    assert.equal(unit.status, 201);
    assert.equal((await api('POST', `/plot-maps/${mapId}/publish`, { token })).status, 200);
    seq += 1;
    const site = await Microsite.create({ property: p._id, createdBy: advertiser._id, slug: `contact-site-${seq}-${process.pid}`, status: 'published' });
    return { p, site };
  }
  const publicRoutes = ({ p, site }) => [
    `/properties/${p._id}`, `/properties/${p.slug}`, `/properties/share/${p.slug}`, `/bots/contact/property/${p._id}`,
    `/microsites/public/${site.slug}`, `/microsites/for-property/${p.slug}`, `/plot-maps/public/property/${p.slug}`,
  ];
  const fetchPublic = (url, tok) => api('GET', url, { token: tok, headers: { 'User-Agent': 'WhatsApp/2' } });
  const leaks = (text) => [advertiser.phone, advertiser.email, unitPhone].filter((v) => text.includes(v));

  test('a live listing still offers its contact details', async () => {
    const l = await listing();
    const contact = await api('GET', `/bots/contact/property/${l.p._id}`);
    assert.equal(contact.status, 200);
    assert.equal(contact.json.data.phone, advertiser.phone);
    assert.equal((await api('GET', `/properties/${l.p._id}`)).json.data.owner_phone, advertiser.phone);
    assert.equal((await api('GET', `/microsites/public/${l.site.slug}`)).json.data.property.owner_phone, advertiser.phone);
    const map = await api('GET', `/plot-maps/public/property/${l.p.slug}`);
    assert.ok(map.text.includes(unitPhone));
  });

  for (const [status, expected] of [['pending', 404], ['rejected', 404], ['sold', 409], ['rented', 409], ['inactive', 409], ['deleted', 404]]) {
    test(`a ${status} listing gives no contact details to anyone outside it`, async () => {
      const l = await listing();
      if (status === 'deleted') await Property.findByIdAndDelete(l.p._id);
      else await Property.findByIdAndUpdate(l.p._id, { status });
      assert.equal((await api('GET', `/bots/contact/property/${l.p._id}`)).status, expected);
      for (const who of [undefined, t.buyer, t.owner2, t.empBuilders]) {
        for (const url of publicRoutes(l)) {
          const r = await fetchPublic(url, who);
          assert.deepEqual(leaks(r.text), [], `${status} ${url}`);
        }
      }
      if (status !== 'deleted') {
        for (const who of [token, t.admin]) {
          assert.equal((await api('GET', `/properties/${l.p._id}`, { token: who })).json.data.owner_phone, advertiser.phone, 'the advertiser and staff keep access');
        }
      }
    });
  }

  test('a suspended advertiser\'s details are withheld; invalid ids are a plain 404', async () => {
    const owner = await h.makeUser('owner', { status: 'suspended', name: 'Suspended Advertiser' });
    const p = await h.makeProperty(owner);
    assert.equal((await api('GET', `/bots/contact/property/${p._id}`)).status, 409);
    assert.ok(!(await api('GET', `/properties/${p._id}`)).text.includes(owner.phone));
    for (const id of ['abc', NOT_AN_ID, '%24ne']) {
      assert.equal((await api('GET', `/bots/contact/property/${id}`)).status, 404, id);
    }
  });
});

/* ========================================================= durable storage */
describe('file storage', () => {
  const onDisk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).length : 0);

  test('uploaded images live in the database, not on the server disk, and are served from the same address', async () => {
    const owner = await h.login(await h.makeUser('owner'));
    const before = onDisk(h.UPLOAD_DIR);
    const r = await api('POST', '/upload', { token: owner, body: h.fileForm('images', h.PNG, 'image/png', 'a.png') });
    assert.equal(r.status, 201);
    assert.equal(onDisk(h.UPLOAD_DIR), before);
    const url = r.json.urls[0];
    const name = url.split('/').pop();
    assert.ok(await store.find(store.PUBLIC_IMAGES, name));
    const got = await fetch(url);
    assert.equal(got.status, 200);
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), h.PNG);
    assert.equal(got.headers.get('content-type'), 'image/png');
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 200);
    assert.equal((await fetch(url, { headers: { 'If-None-Match': got.headers.get('etag') } })).status, 304);
    assert.equal((await fetch(url.replace(name, 'no-such-file.png'))).status, 404);
  });

  test('images already on disk keep working', async () => {
    const name = `legacy-${process.pid}.png`;
    fs.writeFileSync(path.join(h.UPLOAD_DIR, name), h.PNG);
    const got = await fetch(`${h.baseUrl().replace(/\/api$/, '')}/uploads/${name}`);
    assert.equal(got.status, 200);
    assert.deepEqual(Buffer.from(await got.arrayBuffer()), h.PNG);
  });

  test('documents are stored encrypted, privately, and only the right people can read them', async () => {
    const up = await api('POST', '/builder/documents', { token: t.builder, body: h.fileForm('file', PDF, 'application/pdf', 'பான் card.pdf', { type: 'pan' }) });
    assert.equal(up.status, 201);
    const id = up.json.data.id;
    const row = await BuilderDocument.findById(id).lean();
    const stored = await store.read(store.PRIVATE_DOCUMENTS, row.fileKey);
    assert.ok(stored && !stored.includes('plain-marker'), 'encrypted at rest');
    assert.ok(!fs.existsSync(path.join(LEGACY_DIR, row.fileKey)));
    assert.equal(up.json.data.fileKey, undefined);
    const mine = await api('GET', `/builder/documents/${id}/file`, { token: t.builder });
    assert.equal(mine.status, 200);
    assert.equal(mine.text, PDF.toString());
    assert.equal(mine.headers.get('cache-control'), 'no-store');
    assert.equal((await api('GET', `/builder/documents/${id}/file`, { token: t.builder2 })).status, 403);
    assert.equal((await api('GET', `/builder/documents/${id}/file`)).status, 401);
    assert.equal((await api('GET', `/admin/builder-documents/${id}/file`, { token: t.empBuilders })).status, 200);
    assert.equal((await api('GET', `/admin/builder-documents/${id}/file`, { token: t.empOwners })).status, 403);
    assert.equal((await fetch(`${h.baseUrl().replace(/\/api$/, '')}/uploads/${row.fileKey}`)).status, 404, 'never public');
  });

  test('documents saved on disk before the change are still readable; a lost one says so', async () => {
    const key = Buffer.from(process.env.DOCUMENT_ENCRYPTION_KEY, 'hex');
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(PDF), cipher.final()]);
    const fileKey = `legacy-test-${process.pid}.enc`;
    fs.mkdirSync(LEGACY_DIR, { recursive: true });
    fs.writeFileSync(path.join(LEGACY_DIR, fileKey), enc);
    try {
      const doc = await BuilderDocument.create({ builder: u.builder._id, type: 'other', fileKey, iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex'), mimeType: 'application/pdf' });
      assert.equal((await api('GET', `/builder/documents/${doc._id}/file`, { token: t.builder })).text, PDF.toString());
      fs.rmSync(path.join(LEGACY_DIR, fileKey));
      const lost = await api('GET', `/builder/documents/${doc._id}/file`, { token: t.builder });
      assert.equal(lost.status, 404);
      assert.match(lost.json.message, /upload it again/);
    } finally { fs.rmSync(path.join(LEGACY_DIR, fileKey), { force: true }); }
  });

  test('the migration reports first, copies and verifies on request, and deletes nothing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rni-migrate-'));
    const uploads = path.join(root, 'uploads');
    const documents = path.join(root, 'documents');
    fs.mkdirSync(uploads); fs.mkdirSync(documents);
    fs.writeFileSync(path.join(uploads, 'old-photo.png'), h.PNG);
    fs.writeFileSync(path.join(documents, 'old-doc.enc'), Buffer.from('already encrypted bytes'));
    const p = await h.makeProperty(u.owner);
    await PropertyImage.create({ property: p._id, url: 'https://api.example.com/uploads/vanished.png' });
    const script = path.join(__dirname, '..', 'src', 'db', 'migrate-files.js');
    const run = (...extra) => spawnSync(process.execPath, [script, '--uploads-dir', uploads, '--documents-dir', documents, ...extra], {
      cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 60000, env: { ...process.env, MONGODB_URI: h.MONGO, MONGODB_DB: h.DB_NAME },
    });
    try {
      const dry = run();
      assert.equal(dry.status, 0, dry.stderr);
      assert.match(dry.stdout, /"toCopy":1/);
      assert.match(dry.stdout, /vanished\.png/);
      assert.equal(await store.find(store.PUBLIC_IMAGES, 'old-photo.png'), null);
      const applied = run('--apply');
      assert.equal(applied.status, 0, applied.stderr);
      assert.deepEqual(await store.read(store.PUBLIC_IMAGES, 'old-photo.png'), h.PNG);
      assert.ok(await store.find(store.PRIVATE_DOCUMENTS, 'old-doc.enc'));
      assert.match(run('--apply').stdout, /"alreadyStored":1/);
      assert.ok(fs.existsSync(path.join(uploads, 'old-photo.png')) && fs.existsSync(path.join(documents, 'old-doc.enc')));
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  test('seeding refuses any database that is not on this machine', () => {
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'src', 'db', 'seed.js')], {
      cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 60000,
      env: { ...process.env, MONGODB_URI: 'mongodb://db.invalid:27017', MONGODB_DB: h.DB_NAME },
    });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /Refusing to seed/);
  });
});
