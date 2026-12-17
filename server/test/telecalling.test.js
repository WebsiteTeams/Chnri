const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const User = require('../src/models/User');
const AuditLog = require('../src/models/AuditLog');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');

let admin;
let adminToken;
before(async () => {
  await h.start();
  admin = await h.makeUser('admin');
  adminToken = await h.login(admin);
});
after(() => h.stop());

const NEW_PASSWORD = 'Fresh#Passw0rd9';
let seq = 0;
const details = (extra = {}) => {
  seq += 1;
  return { name: `Caller ${seq}`, email: `caller${seq}@test.local`, phone: String(9000000000 + seq), ...extra };
};
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });

/** Creates a telecaller and takes them through their first sign-in. */
async function joined(extra) {
  const d = details(extra);
  const created = await adminApi('POST', '/employees', d);
  assert.equal(created.status, 201, created.text);
  const first = await h.api('POST', '/auth/login', { body: { email: d.email, password: created.json.meta.temporaryPassword } });
  assert.equal(first.status, 200, first.text);
  const changed = await h.api('PUT', '/auth/password', {
    token: first.json.token, body: { current_password: created.json.meta.temporaryPassword, new_password: NEW_PASSWORD },
  });
  assert.equal(changed.status, 200, changed.text);
  return { id: created.json.data.id, userId: created.json.data.user_id, email: d.email, token: changed.json.token };
}

test('admin creates a telecaller, who is invited until the temporary password is replaced', async () => {
  const d = details({ superfone_phone: '9111111111' });
  const r = await adminApi('POST', '/employees', d);
  assert.equal(r.status, 201, r.text);
  assert.equal(r.json.data.employment_status, 'invited');
  assert.equal(r.json.data.superfone_phone, '9111111111');
  assert.ok(r.json.meta.temporaryPassword);
  assert.ok(!r.text.includes('passwordHash'));
  assert.equal(r.headers.get('cache-control'), 'no-store');

  const login = await h.api('POST', '/auth/login', { body: { email: d.email, password: r.json.meta.temporaryPassword } });
  const blocked = await h.api('GET', '/telecalling/me', { token: login.json.token });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.code, 'PASSWORD_CHANGE_REQUIRED');

  const weak = await h.api('PUT', '/auth/password', {
    token: login.json.token, body: { current_password: r.json.meta.temporaryPassword, new_password: 'abcdef' },
  });
  assert.equal(weak.status, 422, 'staff password rules apply');
});

test('first password change makes the employee active, and they can set their activity', async () => {
  const caller = await joined();
  const me = await h.api('GET', '/telecalling/me', { token: caller.token });
  assert.equal(me.status, 200, me.text);
  assert.equal(me.json.data.employment_status, 'active');
  assert.equal(me.json.data.activity_status, 'offline');

  const set = await h.api('PUT', '/telecalling/me/activity', { token: caller.token, body: { activity_status: 'available' } });
  assert.equal(set.json.data.activity_status, 'available');
  const onCall = await h.api('PUT', '/telecalling/me/activity', { token: caller.token, body: { activity_status: 'on-call' } });
  assert.equal(onCall.status, 422, 'on-call is never chosen by hand');
});

test('a telecaller is refused everywhere outside telecalling', async () => {
  const caller = await joined();
  const refused = [
    ['GET', '/telecalling/employees'], ['POST', '/telecalling/employees'], ['GET', '/admin/overview'], ['GET', '/admin/leads'],
    ['GET', '/leads'], ['GET', '/leads/mine'], ['GET', '/stats/dashboard'], ['GET', '/rentals/context'],
    ['GET', '/microsites/mine'], ['GET', '/properties/mine/list'], ['POST', '/properties'], ['POST', '/upload'],
    ['GET', '/bots/followups'], ['GET', '/bots/visits'], ['GET', '/bots/outbox'],
  ];
  for (const [method, url] of refused) {
    const r = await h.api(method, url, { token: caller.token });
    assert.equal(r.status, 403, `${method} ${url} answered ${r.status} ${r.text}`);
  }
  assert.equal((await h.api('GET', '/bots/notifications', { token: caller.token })).status, 200);
  assert.equal((await h.api('GET', '/auth/me', { token: caller.token })).status, 200);
});

test('other roles cannot reach telecalling, and nobody can register as a telecaller', async () => {
  for (const role of ['owner', 'buyer', 'agent', 'builder', 'service', 'employee']) {
    const token = await h.login(await h.makeUser(role));
    assert.equal((await h.api('GET', '/telecalling/employees', { token })).status, 403, role);
    assert.equal((await h.api('GET', '/telecalling/me', { token })).status, 403, role);
  }
  assert.equal((await h.api('GET', '/telecalling/employees')).status, 401);
  const reg = await h.api('POST', '/auth/register', {
    body: { name: 'Sneaky', email: 'sneaky@test.local', phone: '9222222222', password: 'Secret@123', role: 'telecaller' },
  });
  assert.equal(reg.status, 422);
});

test('duplicate email, mobile or Superfone number is refused', async () => {
  const first = details({ superfone_phone: '9333333333' });
  assert.equal((await adminApi('POST', '/employees', first)).status, 201);
  assert.equal((await adminApi('POST', '/employees', details({ email: first.email }))).status, 409);
  assert.equal((await adminApi('POST', '/employees', details({ phone: first.phone }))).status, 409);
  assert.equal((await adminApi('POST', '/employees', details({ superfone_phone: '9333333333' }))).status, 409);
});

test('suspending cuts access on the next request; activating restores it', async () => {
  const caller = await joined();
  assert.equal((await adminApi('POST', `/employees/${caller.id}/suspend`, {})).status, 422, 'a reason is required');
  const suspended = await adminApi('POST', `/employees/${caller.id}/suspend`, { reason: 'Policy review' });
  assert.equal(suspended.json.data.employment_status, 'suspended');
  assert.equal((await h.api('GET', '/telecalling/me', { token: caller.token })).status, 403);

  const active = await adminApi('POST', `/employees/${caller.id}/activate`, {});
  assert.equal(active.json.data.employment_status, 'active');
  assert.equal(active.json.meta, undefined);
  assert.equal((await h.api('GET', '/telecalling/me', { token: caller.token })).status, 200);
});

test('termination keeps the records, ends the login, and is recoverable', async () => {
  const caller = await joined();
  // token times are whole seconds: leave one between signing in and being terminated
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const r = await adminApi('POST', `/employees/${caller.id}/terminate`, { reason: 'Left the company' });
  assert.equal(r.status, 200, r.text);
  assert.ok(r.json.data.terminated_at);
  assert.equal((await h.api('GET', '/telecalling/me', { token: caller.token })).status, 401);
  assert.equal((await h.api('POST', '/auth/login', { body: { email: caller.email, password: NEW_PASSWORD } })).status, 403);
  assert.ok(await TelecallingEmployee.exists({ _id: caller.id }));
  assert.ok(await User.exists({ _id: caller.userId }));

  // the general user screen cannot be used to bring them back
  const viaUsers = await h.api('PUT', `/admin/users/${caller.userId}/status`, { token: adminToken, body: { status: 'active' } });
  assert.equal(viaUsers.status, 409);

  const back = await adminApi('POST', `/employees/${caller.id}/activate`, {});
  assert.equal(back.json.data.employment_status, 'invited');
  assert.ok(back.json.meta.temporaryPassword);
  assert.equal((await h.api('POST', '/auth/login', { body: { email: caller.email, password: NEW_PASSWORD } })).status, 401);

  assert.equal((await h.api('GET', '/telecalling/me', { token: caller.token })).status, 401, 'a session from before termination stays ended');

  const actions = (await AuditLog.find({ targetUser: caller.userId }).lean()).map((a) => a.action);
  for (const action of ['telecaller_create', 'telecaller_terminate', 'telecaller_activate']) assert.ok(actions.includes(action), action);
});

test('the list is paginated and filterable', async () => {
  const r = await adminApi('GET', '/employees?limit=2&page=1');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.length, 2);
  assert.ok(r.json.meta.total > 2);
  const terminated = await adminApi('GET', '/employees?status=terminated');
  assert.ok(terminated.json.data.every((e) => e.employment_status === 'terminated'));
  assert.equal((await adminApi('GET', '/employees?status=nonsense')).status, 400);
  assert.equal((await adminApi('GET', '/employees/not-an-id')).status, 422);
});
