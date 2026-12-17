// Agent, Builder, Owner and Service admins: each sees their own kind of user,
// their properties and their enquiries, and nobody else's.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Lead = require('../src/models/Lead');

const TYPES = ['agent', 'builder', 'owner', 'service'];
const users = {};
const staff = {};
const tokens = {};
let adminToken;

before(async () => {
  await h.start();
  adminToken = await h.login(await h.makeUser('admin'));
  for (const type of TYPES) {
    users[type] = await h.makeUser(type);
    const property = await h.makeProperty(users[type]);
    await Lead.create({ receiver: users[type]._id, property: property._id, name: `Enquirer of ${type}`, phone: '9876500000' });
  }
  for (const type of TYPES) {
    const made = await h.api('POST', '/admin/employees', {
      token: adminToken,
      body: { name: `${type} admin`, email: `${type}.admin@test.local`, phone: `7600001${TYPES.indexOf(type)}00`, managed_portals: [type] },
    });
    assert.equal(made.status, 201, made.text);
    staff[type] = made.json.data;
    const first = await h.api('POST', '/auth/login', { body: { email: `${type}.admin@test.local`, password: made.json.meta.temporaryPassword } });
    assert.equal(first.status, 200, first.text);
    // the first sign-in only allows choosing a real password
    const changed = await h.api('PUT', '/auth/password', { token: first.json.token, body: { current_password: made.json.meta.temporaryPassword, new_password: 'Fresh#Passw0rd9' } });
    assert.equal(changed.status, 200, changed.text);
    tokens[type] = await h.login({ email: `${type}.admin@test.local` }, 'Fresh#Passw0rd9');
  }
});
after(() => h.stop());

const get = (type, path) => h.api('GET', `/admin${path}`, { token: tokens[type] });

test('each kind of admin sees only their own kind of user', async () => {
  for (const type of TYPES) {
    const list = await get(type, '/users');
    assert.equal(list.status, 200, list.text);
    assert.deepEqual([...new Set(list.json.data.map((u) => u.role))], [type], `${type} admin's user list`);
    for (const other of TYPES.filter((t) => t !== type)) {
      assert.equal((await get(type, `/users/${users[other]._id}`)).status, 403, `${type} admin opening a ${other}`);
    }
    assert.equal((await get(type, `/users/${users[type]._id}`)).status, 200);
  }
});

test('their properties and enquiries are only those of their own users', async () => {
  for (const type of TYPES) {
    const leads = await get(type, '/leads');
    assert.equal(leads.status, 200, leads.text);
    assert.deepEqual(leads.json.data.map((l) => l.name), [`Enquirer of ${type}`], `${type} admin's enquiries`);
    const properties = await get(type, '/properties');
    assert.equal(properties.status, 200, properties.text);
    assert.equal(properties.json.data.length, 1, `${type} admin's properties`);
    const overview = await get(type, '/overview');
    assert.deepEqual([overview.json.data.users, overview.json.data.properties, overview.json.data.leads], [1, 1, 1]);
    assert.deepEqual(overview.json.data.portals, [type]);
  }
});

test('an admin cannot ask for another type, and the super admin sees everyone', async () => {
  for (const type of TYPES) {
    const other = TYPES.find((t) => t !== type);
    assert.equal((await get(type, `/users?portal=${other}`)).status, 403);
    assert.equal((await get(type, '/employees')).status, 403, 'only the super admin manages admins');
  }
  const all = await h.api('GET', '/admin/overview', { token: adminToken });
  assert.equal(all.json.data.leads, 4);
  const board = await get('agent', '/staff-dashboard');
  assert.deepEqual([board.json.data.portals, board.json.data.assignedUsers], [['agent'], 1]);
});
