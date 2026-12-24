const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const jwt = require('jsonwebtoken');
const h = require('./helpers');
const User = require('../src/models/User');
const Property = require('../src/models/Property');
const Project = require('../src/models/Project');
const Lead = require('../src/models/Lead');
const AuditLog = require('../src/models/AuditLog');

const { api } = h;
const u = {}; // users
const t = {}; // tokens
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  await h.start();
  u.admin = await h.makeUser('admin');
  u.owner = await h.makeUser('owner');
  u.owner2 = await h.makeUser('owner');
  u.pendingOwner = await h.makeUser('owner', { approvalStatus: 'pending' });
  u.buyer = await h.makeUser('buyer');
  u.builder = await h.makeUser('builder');
  u.builder2 = await h.makeUser('builder');
  u.agent = await h.makeUser('agent');
  u.empOwners = await h.makeUser('employee', { managedPortals: ['owner'] });
  u.empBuilders = await h.makeUser('employee', { managedPortals: ['builder'] });
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

/* ------------------------------------------------------------------ 1 + 2 */
describe('sessions', () => {
  test('a token signed with the old built-in secret is refused', async () => {
    const forged = jwt.sign({ id: String(u.admin._id), role: 'admin', email: u.admin.email }, 'dev-secret-change-me', { expiresIn: '1h' });
    assert.equal((await api('GET', '/admin/employees', { token: forged })).status, 401);
    assert.equal((await api('GET', '/admin/employees', { token: t.admin })).status, 200);
  });

  test('changing the password rejects every token issued before it and returns a working one', async () => {
    const user = await h.makeUser('owner');
    const tokenA = await h.login(user);
    const tokenB = await h.login(user); // a second device
    assert.equal((await api('GET', '/auth/me', { token: tokenA })).status, 200);

    const wrong = await api('PUT', '/auth/password', { token: tokenA, body: { current_password: 'nope', new_password: 'Changed@12345' } });
    assert.equal(wrong.status, 400);
    assert.equal((await api('GET', '/auth/me', { token: tokenA })).status, 200, 'a failed change must not sign anyone out');

    const changed = await api('PUT', '/auth/password', { token: tokenA, body: { current_password: h.PASSWORD, new_password: 'Changed@12345' } });
    assert.equal(changed.status, 200);
    assert.ok(changed.json.token, 'a fresh token is returned');

    assert.equal((await api('GET', '/auth/me', { token: tokenA })).status, 401, 'the token used for the change is revoked');
    assert.equal((await api('GET', '/auth/me', { token: tokenB })).status, 401, 'other devices are signed out');
    assert.equal((await api('GET', '/properties/mine/list', { token: tokenB })).status, 401);
    assert.equal((await api('GET', '/auth/me', { token: changed.json.token })).status, 200, 'the fresh token works at once');

    assert.equal((await api('POST', '/auth/login', { body: { email: user.email, password: h.PASSWORD } })).status, 401);
    const relog = await api('POST', '/auth/login', { body: { email: user.email, password: 'Changed@12345' } });
    assert.equal(relog.status, 200);
    assert.equal((await api('GET', '/auth/me', { token: relog.json.token })).status, 200, 'a login right after the change works');
  });

  test('a revoked token is also ignored on routes where login is optional', async () => {
    const user = await h.makeUser('owner');
    const hidden = await h.makeProperty(user, { status: 'pending' });
    const old = await h.login(user);
    assert.equal((await api('GET', `/properties/${hidden.slug}`, { token: old })).status, 200, 'owner can preview own pending listing');
    await api('PUT', '/auth/password', { token: old, body: { current_password: h.PASSWORD, new_password: 'Changed@12345' } });
    assert.equal((await api('GET', `/properties/${hidden.slug}`, { token: old })).status, 404);
  });

  test('an admin password reset signs the employee out everywhere', async () => {
    const emp = await h.makeUser('employee', { managedPortals: ['owner'] });
    const old = await h.login(emp);
    assert.equal((await api('GET', '/admin/overview', { token: old })).status, 200);
    const reset = await api('PUT', `/admin/employees/${emp._id}`, { token: t.admin, body: { reset_password: true } });
    assert.equal(reset.status, 200);
    assert.equal((await api('GET', '/admin/overview', { token: old })).status, 401);
    const temporary = reset.json.meta.temporaryPassword;
    const relog = await api('POST', '/auth/login', { body: { email: emp.email, password: temporary } });
    assert.equal(relog.status, 200);
    assert.equal((await api('GET', '/admin/overview', { token: relog.json.token })).status, 403, 'nothing but the password change until it is replaced');
    const changed = await api('PUT', '/auth/password', { token: relog.json.token, body: { current_password: temporary, new_password: 'Fresh#Pass2026' } });
    assert.equal(changed.status, 200);
    assert.equal((await api('GET', '/admin/overview', { token: changed.json.token })).status, 200);
  });

  test('accounts that never changed their password keep working (no passwordChangedAt)', async () => {
    assert.equal((await api('GET', '/auth/me', { token: t.owner })).status, 200);
  });
});

/* ----------------------------------------------------------------------- 7 */
describe('login errors', () => {
  test('unknown account and wrong password get the same status and message', async () => {
    const unknown = await api('POST', '/auth/login', { body: { email: 'nobody@test.local', password: 'whatever' } });
    const wrongPw = await api('POST', '/auth/login', { body: { email: u.owner.email, password: 'wrong-password' } });
    const byPhone = await api('POST', '/auth/login', { body: { email: '7999999999', password: 'whatever' } });
    assert.equal(unknown.status, 401);
    assert.equal(wrongPw.status, 401);
    assert.deepEqual(unknown.json, wrongPw.json);
    assert.deepEqual(byPhone.json, wrongPw.json);
    assert.doesNotMatch(unknown.json.message, /no account|not found|registered/i);
  });

  test('a correct login still works, and the wrong-tab hint is only given after the right password', async () => {
    assert.equal((await api('POST', '/auth/login', { body: { email: u.owner.email, password: h.PASSWORD, role: 'owner' } })).status, 200);
    const wrongTab = await api('POST', '/auth/login', { body: { email: u.owner.email, password: h.PASSWORD, role: 'agent' } });
    assert.equal(wrongTab.status, 403);
    const wrongTabWrongPw = await api('POST', '/auth/login', { body: { email: u.owner.email, password: 'bad', role: 'agent' } });
    assert.equal(wrongTabWrongPw.status, 401);
    assert.doesNotMatch(wrongTabWrongPw.json.message, /owner/i);
  });
});

/* ----------------------------------------------------------------------- 6 */
describe('CORS', () => {
  test('a blocked origin gets a plain 403 with no internals', async () => {
    const r = await api('GET', '/properties', { headers: { Origin: 'https://evil.example' } });
    assert.equal(r.status, 403);
    assert.deepEqual(Object.keys(r.json), ['message']);
    assert.doesNotMatch(r.text, /Error:|at \w+ \(|node_modules|stack/);
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    const write = await api('POST', '/leads', { headers: { Origin: 'https://evil.example' }, body: { name: 'Evil', phone: '7111111111' } });
    assert.equal(write.status, 403);
    assert.equal(await Lead.countDocuments({ phone: '7111111111' }), 0, 'a blocked request never reaches the route');
    const pre = await api('OPTIONS', '/leads', { headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.status, 403);
  });

  test('the site itself and non-browser callers are still served', async () => {
    const ok = await api('GET', '/properties', { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    // the old Vercel address is no longer built in: only CLIENT_URL / CORS_ALLOWED_ORIGINS are trusted
    const old = await api('GET', '/properties', { headers: { Origin: 'https://nri-nine.vercel.app' } });
    assert.equal(old.status, 403);
    assert.equal((await api('GET', '/properties')).status, 200);
  });
});

/* ----------------------------------------------------------------------- 3 */
describe('project visibility', () => {
  let project; let legacy;

  before(async () => {
    const created = await api('POST', '/projects', { token: t.builder, body: { name: 'Test Towers Newly Posted', project_type: 'apartment', locality: 'Guindy', city: 'Chennai' } });
    assert.equal(created.status, 201);
    project = created.json.data;
    // a project that existed before the rule: never submitted for verification
    legacy = await Project.create({ builder: u.builder2._id, name: 'Legacy Heights Old Project', slug: `legacy-heights-${process.pid}`, locality: 'OMR', city: 'Chennai', reraNo: 'TN/29/Building/0001/2020' });
  });

  test('a new project starts unverified and is not public anywhere', async () => {
    assert.equal(project.verificationStatus, 'not_submitted');
    const list = await api('GET', '/projects?limit=60');
    assert.ok(!list.json.data.some((p) => p.name === project.name));
    assert.equal((await api('GET', `/projects/${project.slug}`)).status, 404);
    assert.equal((await api('GET', `/projects/${project._id}`)).status, 404);
    assert.equal((await api('GET', `/projects/${project._id}/summary`)).status, 404);
    assert.equal((await api('POST', `/projects/${project._id}/ask`, { body: { question: 'What is the price?' } })).status, 404);
    assert.equal((await api('GET', `/projects?q=${encodeURIComponent('Newly Posted')}`)).json.total, 0);
    assert.equal((await api('GET', `/projects?builder=${u.builder._id}`)).json.total, 0);
    const profile = await api('GET', `/users/${u.builder._id}`);
    assert.equal(profile.json.data.projects.length, 0);
    assert.equal((await api('GET', '/stats/public')).json.data.projects, 0);
  });

  test('an existing never-verified project is hidden too — nothing is approved automatically', async () => {
    assert.equal((await api('GET', `/projects/${legacy.slug}`)).status, 404);
    assert.equal((await Project.findById(legacy._id).lean()).verificationStatus, 'not_submitted');
  });

  test('other signed-in users cannot see it either', async () => {
    for (const who of ['buyer', 'owner', 'builder2', 'empOwners']) {
      assert.equal((await api('GET', `/projects/${project.slug}`, { token: t[who] })).status, 404, who);
    }
  });

  test('its builder, an admin and the employee assigned to builders can open it; that is not counted as a view', async () => {
    for (const who of ['builder', 'admin', 'empBuilders']) {
      const r = await api('GET', `/projects/${project.slug}`, { token: t[who] });
      assert.equal(r.status, 200, who);
    }
    assert.equal((await Project.findById(project._id).lean()).views, 0);
    assert.equal((await api('GET', '/projects/mine/list', { token: t.builder })).json.data.length, 1);
  });

  test('an enquiry on an unverified project is refused', async () => {
    const r = await api('POST', '/leads', { body: { consent: true, name: 'Curious Buyer', phone: '7222222201', project_id: String(project._id) } });
    assert.equal(r.status, 404);
    assert.equal(await Lead.countDocuments({ phone: '7222222201' }), 0);
  });

  test('a customer cannot verify a project; a reviewer can, and then it is public everywhere', async () => {
    for (const who of ['builder', 'buyer', 'owner']) {
      assert.equal((await api('PUT', `/admin/projects/${project._id}/verification`, { token: t[who], body: { decision: 'verified' } })).status, 403, who);
    }
    assert.equal((await api('PUT', `/admin/projects/${project._id}/verification`, { token: t.empOwners, body: { decision: 'verified' } })).status, 403, 'employee without builders');
    assert.equal((await api('GET', `/projects/${project.slug}`)).status, 404);

    const ok = await api('PUT', `/admin/projects/${project._id}/verification`, { token: t.empBuilders, body: { decision: 'verified' } });
    assert.equal(ok.status, 200);
    assert.equal((await api('GET', `/projects/${project.slug}`)).status, 200);
    assert.ok((await api('GET', '/projects?limit=60')).json.data.some((p) => p.name === project.name));
    assert.equal((await api('GET', `/users/${u.builder._id}`)).json.data.projects.length, 1);
    assert.equal((await api('GET', '/stats/public')).json.data.projects, 1);
    assert.equal((await api('POST', '/leads', { body: { consent: true, name: 'Curious Buyer', phone: '7222222202', project_id: String(project._id) } })).status, 201);
    assert.equal((await Project.findById(project._id).lean()).views, 1, 'public views are counted');
  });

  test('rejecting a verified project takes it off the public site again', async () => {
    const other = await Project.create({ builder: u.builder._id, name: 'Soon Rejected Residency', slug: `soon-rejected-${process.pid}`, locality: 'Adyar', city: 'Chennai', verificationStatus: 'verified' });
    assert.equal((await api('GET', `/projects/${other.slug}`)).status, 200);
    await api('PUT', `/admin/projects/${other._id}/verification`, { token: t.admin, body: { decision: 'rejected', reason: 'RERA certificate expired' } });
    assert.equal((await api('GET', `/projects/${other.slug}`)).status, 404);
  });

  describe('existing-project migration script', () => {
    const script = path.join(__dirname, '..', 'src', 'db', 'project-verification.js');
    const run = (...args) => spawnSync(process.execPath, [script, ...args], {
      cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 60000,
      env: { ...process.env, MONGODB_URI: h.MONGO, MONGODB_DB: h.DB_NAME },
    });

    test('the report is read-only', async () => {
      const r = run();
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /Legacy Heights Old Project/);
      assert.match(r.stdout, /still missing for a normal submission/);
      assert.equal((await Project.findById(legacy._id).lean()).verificationStatus, 'not_submitted');
    });

    test('there is no bulk approval', async () => {
      const r = run('--all');
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /one by one/);
      assert.equal((await Project.findById(legacy._id).lean()).verificationStatus, 'not_submitted');
    });

    test('confirming needs a named admin and a reason', async () => {
      assert.notEqual(run('--verify', String(legacy._id)).status, 0);
      assert.notEqual(run('--verify', String(legacy._id), '--by', u.owner.email, '--reason', 'RERA number checked on the TNRERA site').status, 0, 'a non-admin cannot confirm');
      assert.equal((await Project.findById(legacy._id).lean()).verificationStatus, 'not_submitted');
    });

    test('a named project is confirmed by a named admin, with the reason recorded, and only that one', async () => {
      const untouched = await Project.create({ builder: u.builder2._id, name: 'Untouched Legacy Project', slug: `untouched-${process.pid}`, locality: 'OMR', city: 'Chennai' });
      const r = run('--verify', String(legacy._id), '--by', u.admin.email, '--reason', 'RERA number checked on the TNRERA site');
      assert.equal(r.status, 0, r.stderr);
      const now = await Project.findById(legacy._id).lean();
      assert.equal(now.verificationStatus, 'verified');
      assert.equal(String(now.reviewedBy), String(u.admin._id));
      assert.match(now.reviewNote, /TNRERA/);
      assert.equal(await AuditLog.countDocuments({ targetUser: u.builder2._id, action: 'project_verification', newStatus: 'verified' }), 1);
      assert.equal((await Project.findById(untouched._id).lean()).verificationStatus, 'not_submitted');
      assert.equal((await api('GET', `/projects/${legacy.slug}`)).status, 200);
      assert.equal((await api('GET', `/projects/${untouched.slug}`)).status, 404);
    });

    test('a project whose builder account is not approved is not confirmed', async () => {
      const pendingBuilder = await h.makeUser('builder', { approvalStatus: 'pending' });
      const p = await Project.create({ builder: pendingBuilder._id, name: 'Pending Builder Project', slug: `pending-builder-${process.pid}`, locality: 'OMR', city: 'Chennai' });
      run('--verify', String(p._id), '--by', u.admin.email, '--reason', 'RERA number checked on the TNRERA site');
      assert.equal((await Project.findById(p._id).lean()).verificationStatus, 'not_submitted');
    });
  });
});

/* ----------------------------------------------------------------------- 4 */
describe('enquiries follow the listing status', () => {
  test('only a live listing takes enquiries — through the form and through both bot endpoints', async () => {
    const cases = [['active', 201], ['sold', 409], ['rented', 409], ['inactive', 409], ['pending', 404], ['rejected', 404]];
    let n = 0;
    for (const [status, want] of cases) {
      const p = await h.makeProperty(u.owner, { status });
      const id = String(p._id);
      n += 1;
      const form = await api('POST', '/leads', { body: { consent: true, name: 'Status Tester', phone: `73000000${10 + n}`, property_id: id } });
      const qualify = await api('POST', '/bots/qualify', { body: { consent: true, name: 'Status Tester', phone: `73000001${10 + n}`, property_id: id } });
      const visit = await api('POST', '/bots/visit', { body: { consent: true, name: 'Status Tester', phone: `73000002${10 + n}`, property_id: id, visit_on: '2099-01-01', slot: 'morning' } });
      assert.equal(form.status, want, `form on ${status}`);
      assert.equal(qualify.status, want, `qualify on ${status}`);
      assert.equal(visit.status, want, `visit on ${status}`);
      assert.equal(await Lead.countDocuments({ property: p._id }), want === 201 ? 3 : 0, `leads on ${status}`);
    }
  });

  test('marking a listing sold stops new enquiries at once; nothing internal is exposed', async () => {
    const p = await h.makeProperty(u.owner);
    assert.equal((await api('POST', '/leads', { body: { consent: true, name: 'Early Bird', phone: '7300000301', property_id: String(p._id) } })).status, 201);
    assert.equal((await api('PUT', `/properties/${p._id}`, { token: t.owner, body: { status: 'sold' } })).status, 200);
    const late = await api('POST', '/leads', { body: { consent: true, name: 'Late Comer', phone: '7300000302', property_id: String(p._id) } });
    assert.equal(late.status, 409);
    assert.match(late.json.message, /no longer available/);
    assert.equal((await api('GET', `/properties/${p.slug}`)).json.data.status, 'sold', 'the page itself stays reachable');
  });
});

describe('re-review of a published listing', () => {
  let p;
  before(async () => { p = await h.makeProperty(u.owner, { description: 'Original description', furnishing: 'unfurnished' }); });
  const status = async () => (await Property.findById(p._id).lean()).status;

  test('non-material edits and status toggles keep it live', async () => {
    const r = await api('PUT', `/properties/${p._id}`, { token: t.owner, body: { furnishing: 'fully-furnished', amenities: ['Lift'], facing: 'East', price_negotiable: true, maintenance: 2500 } });
    assert.equal(r.status, 200);
    assert.equal(await status(), 'active');
    await api('PUT', `/properties/${p._id}`, { token: t.owner, body: { status: 'inactive' } });
    assert.equal(await status(), 'inactive');
    await api('PUT', `/properties/${p._id}`, { token: t.owner, body: { status: 'active' } });
    assert.equal(await status(), 'active');
  });

  test('re-sending the same values (what the edit form does) is not a change', async () => {
    const r = await api('PUT', `/properties/${p._id}`, { token: t.owner, body: { title: p.title, description: 'Original description', price: '5000000', built_up_area: 1000, locality: 'Adyar', city: 'Chennai', purpose: 'sale', property_type: 'apartment', tour_embed: '', images: [], cover_image: '' } });
    assert.equal(r.status, 200);
    assert.equal(await status(), 'active');
  });

  for (const [what, body] of [
    ['price', { price: 4100000 }], ['title', { title: 'A completely different listing title' }], ['description', { description: 'Now describes something else' }],
    ['locality', { locality: 'Velachery' }], ['size', { built_up_area: 2500 }], ['type', { property_type: 'villa' }], ['photos', { images: ['https://example.com/other-photo.jpg'] }],
  ]) {
    test(`changing the ${what} sends it back to Under Verification and off the public site`, async () => {
      const listing = await h.makeProperty(u.owner);
      const r = await api('PUT', `/properties/${listing._id}`, { token: t.owner, body });
      assert.equal(r.status, 200);
      assert.equal(r.json.data.status, 'pending');
      assert.equal((await api('GET', `/properties/${listing.slug}`)).status, 404);
      assert.equal((await api('GET', `/properties/${listing.slug}`, { token: t.owner })).status, 200, 'the owner still sees it');
      assert.equal((await api('POST', '/leads', { body: { consent: true, name: 'Buyer', phone: '7300000401', property_id: String(listing._id) } })).status, 404);
    });
  }

  test('the reviewers are told, the old review is cleared, and approving makes it live again', async () => {
    const listing = await h.makeProperty(u.owner, { reviewNote: 'old note', reviewedAt: new Date() });
    await api('PUT', `/properties/${listing._id}`, { token: t.owner, body: { price: 3900000 } });
    const doc = await Property.findById(listing._id).lean();
    assert.equal(doc.status, 'pending');
    assert.equal(doc.reviewNote, null);
    assert.match((await api('GET', '/bots/notifications', { token: t.empOwners })).text, /Live property edited/);
    assert.equal((await api('PUT', `/properties/${listing._id}`, { token: t.owner, body: { status: 'active' } })).json.data.status, 'pending', 'the owner cannot put it back live');
    assert.equal((await api('PUT', `/admin/properties/${listing._id}/review`, { token: t.empOwners, body: { decision: 'approved' } })).status, 200);
    assert.equal((await api('GET', `/properties/${listing.slug}`)).status, 404, 'approval does not publish');
    assert.equal((await api('POST', `/properties/${listing._id}/publish`, { token: t.owner })).status, 200);
    assert.equal((await api('GET', `/properties/${listing.slug}`)).status, 200);
    assert.equal((await api('GET', `/properties/${listing.slug}`)).json.data.price, 3900000);
  });

  test('a sold listing that is materially edited also needs a new review; an admin\'s own edit does not', async () => {
    const sold = await h.makeProperty(u.owner, { status: 'sold' });
    await api('PUT', `/properties/${sold._id}`, { token: t.owner, body: { price: 100 } });
    assert.equal((await Property.findById(sold._id).lean()).status, 'pending');
    const byAdmin = await h.makeProperty(u.owner);
    await api('PUT', `/properties/${byAdmin._id}`, { token: t.admin, body: { price: 4200000 } });
    assert.equal((await Property.findById(byAdmin._id).lean()).status, 'active');
  });

  test('the existing draft / rejected workflow is unchanged', async () => {
    const posted = await api('POST', '/properties', { token: t.owner, body: { title: 'A brand new listing here', purpose: 'sale', property_type: 'apartment', built_up_area: 900, price: 4500000, locality: 'Adyar', city: 'Chennai', status: 'active' } });
    assert.equal(posted.json.data.status, 'pending');
    const id = posted.json.data.id;
    assert.equal((await api('PUT', `/properties/${id}`, { token: t.owner, body: { price: 4400000, tour_embed: '' } })).json.data.status, 'pending');
    await api('PUT', `/admin/properties/${id}/review`, { token: t.admin, body: { decision: 'rejected', reason: 'Photos missing' } });
    const again = await api('PUT', `/properties/${id}`, { token: t.owner, body: { description: 'Photos added now' } });
    assert.equal(again.json.data.status, 'pending');
    assert.equal((await Property.findById(id).lean()).reviewNote, null);
    assert.equal((await api('PUT', `/properties/${id}`, { token: t.owner2, body: { price: 1 } })).status, 403);
  });
});

/* ----------------------------------------------------------------------- 5 */
describe('uploads', () => {
  const png = (name = 'photo.png') => h.fileForm('images', h.PNG, 'image/png', name);
  const stored = () => fs.readdirSync(h.UPLOAD_DIR).length;

  test('who may upload: approved listers and staff only', async () => {
    assert.equal((await api('POST', '/upload', { body: png() })).status, 401);
    assert.equal((await api('POST', '/upload', { token: t.buyer, body: png() })).status, 403);
    assert.equal((await api('POST', '/upload', { token: t.pendingOwner, body: png() })).status, 403);
    const rejected = await h.makeUser('agent', { approvalStatus: 'rejected' });
    assert.equal((await api('POST', '/upload', { token: await h.login(rejected), body: png() })).status, 403);
    assert.equal((await api('POST', '/upload', { token: t.agent, body: png() })).status, 201);
    assert.equal((await api('POST', '/upload', { token: t.empOwners, body: png() })).status, 201);
  });

  test('a real image is stored under a random name and served as an image with nosniff', async () => {
    const r = await api('POST', '/upload', { token: t.owner, body: png('../../My Holiday <script>.PNG') });
    assert.equal(r.status, 201);
    const url = r.json.urls[0];
    assert.match(url, /\/uploads\/\d+-[0-9a-f]{24}\.png$/);
    const got = await fetch(url);
    assert.equal(got.status, 200);
    assert.match(got.headers.get('content-type'), /image\/png/);
    assert.equal(got.headers.get('x-content-type-options'), 'nosniff');
  });

  test('wrong type, disguised content and oversize files are refused and nothing is kept', async () => {
    const before = stored();
    const txt = await api('POST', '/upload', { token: t.owner2, body: h.fileForm('images', Buffer.from('hello'), 'text/plain', 'a.txt') });
    assert.equal(txt.status, 400);
    const svg = await api('POST', '/upload', { token: t.owner2, body: h.fileForm('images', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'image/svg+xml', 'a.svg') });
    assert.equal(svg.status, 400);
    // (harmless bytes on purpose: realistic attack payloads get intercepted by desktop antivirus before they reach the server)
    const html = await api('POST', '/upload', { token: t.owner2, body: h.fileForm('images', Buffer.from('<html><body><h1>a web page, not an image</h1></body></html>'), 'image/png', 'page.html') });
    assert.equal(html.status, 400, 'HTML bytes claiming to be a PNG');
    const pdfAsPng = await api('POST', '/upload', { token: t.owner2, body: h.fileForm('images', Buffer.from('%PDF-1.7\n%a document, not a photo\n'), 'image/png', 'scan.png') });
    assert.equal(pdfAsPng.status, 400, 'a real file of a non-image type is still refused');
    // The server answers 413 as soon as the limit is passed, which can be before
    // the client has finished sending — some clients see that as a dropped
    // connection instead of the response. Either way the file must not be kept.
    const big = await api('POST', '/upload', { token: t.owner2, body: h.fileForm('images', Buffer.concat([h.PNG, Buffer.alloc(5 * 1024 * 1024 + 10)]), 'image/png', 'big.png') })
      .catch((e) => ({ status: 'connection closed', error: e }));
    assert.ok(big.status === 413 || big.status === 'connection closed', String(big.status));
    const none = await api('POST', '/upload', { token: t.owner2, body: new FormData() });
    assert.equal(none.status, 400);
    await sleep(150);
    assert.equal(stored(), before, 'no rejected file is left on disk');
  });

  test('a real image with the wrong file extension is accepted and kept under its real type', async () => {
    // Browsers label a file by its name, and images saved from the web or
    // WhatsApp are often JPEG/WebP named ".png". They are real images.
    // (a fresh user: the suite runs with a small per-user upload quota)
    const owner = await h.login(await h.makeUser('owner'));
    const jpegAsPng = await api('POST', '/upload', { token: owner, body: h.fileForm('images', h.JPEG, 'image/png', 'download.png') });
    assert.equal(jpegAsPng.status, 201);
    assert.match(jpegAsPng.json.urls[0], /\.jpg$/, 'renamed to what the bytes really are');
    const served = await fetch(jpegAsPng.json.urls[0]);
    assert.match(served.headers.get('content-type'), /image\/jpeg/);
    const gifAsPng = await api('POST', '/upload', { token: owner, body: h.fileForm('images', Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(40, 1)]), 'image/png', 'x.png') });
    assert.equal(gifAsPng.status, 201);
    assert.match(gifAsPng.json.urls[0], /\.gif$/);
    const avif = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from('ftypavif'), Buffer.alloc(40, 1)]);
    const avifAsPng = await api('POST', '/upload', { token: owner, body: h.fileForm('images', avif, 'image/png', 'photo.png') });
    assert.equal(avifAsPng.status, 201);
    assert.match((await fetch(avifAsPng.json.urls[0])).headers.get('content-type'), /image\/avif/, 'AVIF is served as an image, not a download');
    // the same for verification documents: a JPEG named .png is stored as a JPEG
    const doc = await api('POST', '/builder/documents', { token: t.builder, body: h.fileForm('file', h.JPEG, 'image/png', 'pan.png', { type: 'pan' }) });
    assert.equal(doc.status, 201);
    const file = await api('GET', `/builder/documents/${doc.json.data.id}/file`, { token: t.builder, raw: true });
    assert.match(file.headers.get('content-type'), /image\/jpeg/);
  });

  test('the per-user quota holds, is per user, and is kept in the database', async () => {
    const user = await h.makeUser('owner');
    const token = await h.login(user);
    const two = new FormData();
    two.append('images', new Blob([h.PNG], { type: 'image/png' }), 'a.png');
    two.append('images', new Blob([h.PNG], { type: 'image/png' }), 'b.png');
    assert.equal((await api('POST', '/upload', { token, body: two })).status, 201); // 2 of 3
    const before = stored();
    const over = new FormData();
    over.append('images', new Blob([h.PNG], { type: 'image/png' }), 'c.png');
    over.append('images', new Blob([h.PNG], { type: 'image/png' }), 'd.png');
    assert.equal((await api('POST', '/upload', { token, body: over })).status, 429, 'would exceed the allowance');
    await sleep(150);
    assert.equal(stored(), before, 'files over the quota are not kept');
    assert.equal((await api('POST', '/upload', { token, body: png() })).status, 201); // 3 of 3
    assert.equal((await api('POST', '/upload', { token, body: png() })).status, 429);
    assert.equal((await api('POST', '/upload', { token: t.builder, body: png() })).status, 201, 'another user is unaffected');
    const UploadLog = require('../src/models/UploadLog');
    const rows = await UploadLog.find({ user: user._id }).lean();
    assert.equal(rows.reduce((n, r) => n + r.files, 0), 3);
  });

  test('verification documents must really be an image or PDF', async () => {
    const fake = await api('POST', '/agent/documents', { token: t.agent, body: h.fileForm('file', Buffer.from('<html>not a pdf</html>'), 'application/pdf', 'id.pdf', { type: 'gov_id' }) });
    assert.equal(fake.status, 400);
    const wrongType = await api('POST', '/builder/documents', { token: t.builder, body: h.fileForm('file', Buffer.from('MZ executable'), 'application/x-msdownload', 'a.exe', { type: 'pan' }) });
    assert.equal(wrongType.status, 400);
    const pdf = await api('POST', '/builder/documents', { token: t.builder, body: h.fileForm('file', Buffer.from('%PDF-1.7\n%test document\n'), 'application/pdf', 'pan.pdf', { type: 'pan' }) });
    assert.equal(pdf.status, 201);
    const file = await api('GET', `/builder/documents/${pdf.json.data.id}/file`, { token: t.builder2 });
    assert.equal(file.status, 403, 'another builder cannot read it');
  });

  test('the number typed beside a PAN card must be a real PAN (agent and builder)', async () => {
    const up = (who, path, type, id_number) => api('POST', path, { token: t[who], body: h.fileForm('file', h.PNG, 'image/png', `${type}.png`, { type, ...(id_number === undefined ? {} : { id_number }) }) });
    for (const [who, path] of [['agent', '/agent/documents'], ['builder', '/builder/documents']]) {
      for (const bad of ['ABCDE1234F', 'ABCPE1234', 'ABCPE12345', 'ABCPE1234FG', 'NOTAPAN']) {
        assert.equal((await up(who, path, 'pan', bad)).status, 422, `${who} ${bad}`);
      }
      assert.equal((await up(who, path, 'pan', 'abcpe1234f')).status, 201, `${who} lowercase is normalised`);
      assert.equal((await up(who, path, 'pan')).status, 201, `${who} empty is allowed`);
    }
    // a government ID number is free-form: only the PAN card is checked
    assert.equal((await up('agent', '/agent/documents', 'gov_id', 'X1234567')).status, 201);
  });
});

/* ----------------------------------------------------------------------- 9 */
describe('duplicate enquiries', () => {
  const onListing = (p, phone) => Lead.find({ property: p._id, phone }).select('+dedupeKey').lean();

  test('the database itself refuses a second lead with the same key', async () => {
    const indexes = await Lead.collection.indexes();
    const idx = indexes.find((i) => i.key.dedupeKey === 1);
    assert.ok(idx && idx.unique, 'unique index on dedupeKey');
    const p = await h.makeProperty(u.owner);
    const doc = { receiver: u.owner._id, property: p._id, name: 'Direct', phone: '7400000001', source: 'property', dedupeKey: 'direct-insert-key' };
    await Lead.create(doc);
    await assert.rejects(Lead.create(doc), (e) => e.code === 11000);
    await Lead.create({ ...doc, dedupeKey: undefined, phone: '7400000002' });
    await Lead.create({ ...doc, dedupeKey: undefined, phone: '7400000003' }); // leads without a key never collide
  });

  test('25 simultaneous identical submissions create exactly one lead', async () => {
    const p = await h.makeProperty(u.owner);
    const body = { consent: true, name: 'Double Clicker', phone: '7400000010', property_id: String(p._id), message: 'Is it available?' };
    const results = await Promise.all(Array.from({ length: 25 }, () => api('POST', '/leads', { body })));
    assert.ok(results.every((r) => r.status === 200 || r.status === 201), results.map((r) => r.status).join(','));
    assert.equal(results.filter((r) => r.status === 201).length, 1, 'one "created" answer');
    assert.equal((await onListing(p, '7400000010')).length, 1);
    assert.equal((await api('GET', '/bots/notifications', { token: t.owner })).text.split('Double Clicker').length - 1, 1, 'the owner is notified once');
  });

  test('the same holds when the submissions arrive through different endpoints at once', async () => {
    const p = await h.makeProperty(u.owner);
    const id = String(p._id);
    const calls = [];
    for (let i = 0; i < 6; i++) {
      calls.push(api('POST', '/leads', { body: { consent: true, name: 'Mixed', phone: '7400000020', property_id: id } }));
      calls.push(api('POST', '/bots/qualify', { body: { consent: true, name: 'Mixed', phone: '7400000020', property_id: id, timeline: 'immediate' } }));
    }
    await Promise.all(calls);
    assert.equal((await onListing(p, '7400000020')).length, 1);
  });

  test('a repeat within 24 hours updates the open lead and keeps the message', async () => {
    const p = await h.makeProperty(u.owner);
    const id = String(p._id);
    assert.equal((await api('POST', '/leads', { body: { consent: true, name: 'Returning', phone: '7400000030', property_id: id, message: 'First question' } })).status, 201);
    const again = await api('POST', '/leads', { body: { consent: true, name: 'Returning', phone: '7400000030', property_id: id, message: 'Second question, same day' } });
    assert.equal(again.status, 200);
    assert.match(again.json.message, /Thank you/);
    const leads = await onListing(p, '7400000030');
    assert.equal(leads.length, 1);
    assert.equal(leads[0].message, 'First question');
    assert.ok(leads[0].notes.some((n) => n.text === 'Enquired again: Second question, same day'));
    const visit = await api('POST', '/bots/visit', { body: { consent: true, name: 'Returning', phone: '7400000030', property_id: id, visit_on: '2099-02-02', slot: 'evening' } });
    assert.equal(visit.status, 201);
    const after = await onListing(p, '7400000030');
    assert.equal(after.length, 1, 'booking a visit moves the same lead forward');
    assert.equal(after[0].status, 'visit-scheduled');
  });

  test('a different person, a different listing, a closed lead and a lead older than 24 hours each start a new lead', async () => {
    const p = await h.makeProperty(u.owner); const p2 = await h.makeProperty(u.owner);
    const id = String(p._id);
    const send = (phone, pid = id) => api('POST', '/leads', { body: { consent: true, name: 'Someone', phone, property_id: pid } });
    assert.equal((await send('7400000040')).status, 201);
    assert.equal((await send('7400000041')).status, 201, 'different person');
    assert.equal((await send('7400000040', String(p2._id))).status, 201, 'different listing');
    assert.equal((await send('7400000040')).status, 200, 'same again → merged');

    const [open] = await onListing(p, '7400000040');
    assert.equal((await api('PATCH', `/leads/${open._id}/stage`, { token: t.owner, body: { status: 'lost' } })).status, 200);
    assert.equal((await send('7400000040')).status, 201, 'after the old lead was closed');
    assert.equal((await onListing(p, '7400000040')).length, 2);

    const fresh = (await onListing(p, '7400000040')).find((l) => l.status === 'new');
    await Lead.collection.updateOne({ _id: fresh._id }, { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
    assert.equal((await send('7400000040')).status, 201, 'after 24 hours');
    const all = await onListing(p, '7400000040');
    assert.equal(all.length, 3);
    assert.equal(all.filter((l) => l.dedupeKey).length, 1, 'only the current open lead holds the key');
  });

  test('an open lead created before this rule existed (no key) is reused, not duplicated', async () => {
    const p = await h.makeProperty(u.owner);
    const base = { receiver: u.owner._id, property: p._id, name: 'Earlier Visitor', source: 'property' };
    await Lead.create({ ...base, phone: '7400000060' }); // recent, open, no dedupeKey
    const body = { consent: true, name: 'Earlier Visitor', phone: '7400000060', property_id: String(p._id), message: 'Following up' };
    const rs = await Promise.all(Array.from({ length: 8 }, () => api('POST', '/leads', { body })));
    assert.ok(rs.every((r) => r.status === 200), rs.map((r) => r.status).join(','));
    assert.equal((await onListing(p, '7400000060')).length, 1);

    // …but an old or closed keyless lead is left alone and a new one starts
    const old = await Lead.create({ ...base, phone: '7400000061' });
    await Lead.collection.updateOne({ _id: old._id }, { $set: { createdAt: new Date(Date.now() - 30 * 60 * 60 * 1000) } });
    await Lead.create({ ...base, phone: '7400000062', status: 'lost' });
    assert.equal((await api('POST', '/leads', { body: { consent: true, ...body, phone: '7400000061' } })).status, 201);
    assert.equal((await api('POST', '/leads', { body: { consent: true, ...body, phone: '7400000062' } })).status, 201);
  });

  test('the general contact form is de-duplicated the same way', async () => {
    const body = { consent: true, name: 'General', phone: '7400000050', message: 'Hello' };
    const rs = await Promise.all(Array.from({ length: 8 }, () => api('POST', '/leads', { body })));
    assert.equal(rs.filter((r) => r.status === 201).length, 1);
    assert.equal(await Lead.countDocuments({ phone: '7400000050' }), 1);
  });
});

/* ------------------------------------------------- earlier fixes still hold */
describe('regression: fixes from the first audit round', () => {
  test('public people directory lists approved listers only and hides staff / buyer contact details', async () => {
    for (const role of ['admin', 'employee', 'buyer']) assert.equal((await api('GET', `/users?role=${role}`)).json.total, 0, role);
    const all = (await api('GET', '/users?limit=60')).json.data;
    assert.ok(all.every((x) => ['owner', 'agent', 'builder', 'service'].includes(x.role)));
    assert.ok(!all.some((x) => x.id === String(u.pendingOwner._id)));
    for (const who of ['admin', 'empOwners', 'buyer', 'pendingOwner']) assert.equal((await api('GET', `/users/${u[who]._id}`)).status, 404, who);
    assert.equal((await api('GET', `/users/${u.owner._id}`)).status, 200);
    assert.equal((await api('GET', '/users?role[$ne]=owner')).status, 200);
  });

  test('background jobs are admin only', async () => {
    for (const who of ['buyer', 'owner', 'empOwners']) assert.equal((await api('POST', '/bots/run/followup?dry=1', { token: t[who] })).status, 403, who);
    assert.equal((await api('POST', '/bots/run/followup?dry=1', { token: t.admin })).status, 200);
    assert.equal((await api('POST', '/bots/run/followup?dry=1')).status, 401);
  });

  test('an unlisted property cannot be shortlisted by someone who cannot see it', async () => {
    const hidden = await h.makeProperty(u.owner, { status: 'pending', title: 'Hidden shortlist target' });
    assert.equal((await api('POST', `/properties/${hidden._id}/favorite`, { token: t.buyer })).status, 404);
    assert.doesNotMatch((await api('GET', '/properties/favorites/mine', { token: t.buyer })).text, /Hidden shortlist target/);
  });

  test('malformed ids, regex characters and operator-style queries never produce a 5xx', async () => {
    const probes = [
      ['GET', '/users?q=('], ['GET', '/projects?q=('], ['GET', '/services?q=('], ['GET', '/properties?q=('], ['GET', '/properties?locality[$ne]=x'],
      ['GET', '/properties?minPrice=abc&maxPrice=xyz'], ['GET', '/projects/abc'], ['GET', '/services/abc'], ['GET', '/bots/recommend/property/abc'],
      ['GET', '/leads/abc', t.owner], ['PATCH', '/leads/abc/stage', t.owner, { status: 'lost' }], ['PUT', '/properties/abc', t.owner, { price: 5 }],
      ['POST', '/properties/abc/favorite', t.buyer], ['GET', '/admin/leads/abc', t.admin], ['PUT', '/admin/employees/abc', t.admin, { name: 'xx' }],
      ['PUT', '/admin/projects/abc/verification', t.admin, { decision: 'verified' }], ['GET', '/microsites/abc', t.owner],
    ];
    for (const [m, url, token, body] of probes) {
      const r = await api(m, url, { token, body });
      assert.ok(r.status < 500, `${m} ${url} -> ${r.status}`);
    }
  });

  test('the session check is not rate limited; sign-in attempts are', async () => {
    for (let i = 0; i < 130; i++) assert.equal((await api('GET', '/auth/me', { token: t.owner })).status, 200);
    // sign-in has its own limiter now (test/login-throttle.test.js): 5 failures per address
    let blockedAt = 0;
    for (let i = 1; i <= 20 && !blockedAt; i++) {
      const r = await api('POST', '/auth/login', { ip: '10.0.9.9', body: { email: u.owner.email, password: `guess-${i}` } });
      if (r.status === 429) blockedAt = i;
    }
    assert.equal(blockedAt, 6);
    assert.equal((await api('GET', '/auth/me', { token: t.owner })).status, 200, 'signed-in users are unaffected');
  });
});
