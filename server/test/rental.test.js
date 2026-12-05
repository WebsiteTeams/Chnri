// Rental management foundation: organizations, team access, properties,
// floors, rooms, beds, and isolation between organizations and properties.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const Property = require('../src/models/Property');
const AuditLog = require('../src/models/AuditLog');
const m = require('../src/models/rental');

const { api } = h;
const u = {};
const t = {};
const s = {}; // shared ids

before(async () => {
  await h.start();
  await Promise.all(Object.values(m).filter((v) => v?.init).map((model) => model.init()));
  const make = async (key, role, extra) => { u[key] = await h.makeUser(role, { name: `Person ${key}`, ...extra }); };
  await make('admin', 'admin');
  await make('owner', 'owner');
  await make('rival', 'owner');
  await make('newbie', 'owner', { approvalStatus: 'pending' });
  await make('emp', 'employee', { managedPortals: ['owner'] });
  for (const k of ['manager', 'warden', 'accountant', 'reception', 'fixer', 'guard', 'stranger']) await make(k, 'buyer');
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);
});
after(() => h.stop());

const ok = (r, status = 200) => { assert.equal(r.status, status, r.text); return r.json; };
const get = (url, who = 'owner') => api('GET', `/rentals${url}`, { token: t[who] });
const post = (url, body = {}, who = 'owner') => api('POST', `/rentals${url}`, { token: t[who], body });
const put = (url, body, who = 'owner') => api('PUT', `/rentals${url}`, { token: t[who], body });
const del = (url, who = 'owner') => api('DELETE', `/rentals${url}`, { token: t[who] });

const house = (name, extra = {}) => ({ name, type: 'pg', address: { locality: 'Adyar', city: 'Chennai', pincode: '600020' }, ...extra });
const board = async (pid, who = 'owner') => ok(await get(`/properties/${pid}/board`, who)).data;
const roomIn = (floors, number) => floors.flatMap((f) => f.rooms).find((r) => r.number === number);

async function join(who, role, extra, orgId = s.org) {
  const invited = ok(await post(`/organizations/${orgId}/members`, { email: u[who].email, role, ...extra }), 201).data;
  ok(await post(`/invitations/${invited.id}/accept`, {}, who));
  return invited.id;
}

describe('organizations', () => {
  test('sign-in is required', async () => {
    assert.equal((await api('GET', '/rentals/me')).status, 401);
  });

  test('only an approved lister account can create one, once, and cannot name the owner', async () => {
    assert.equal((await post('/organizations', { name: 'Buyer homes' }, 'stranger')).status, 403);
    assert.equal((await post('/organizations', { name: 'New homes' }, 'newbie')).status, 403);
    const made = ok(await post('/organizations', { name: 'Adyar Stays', owner: String(u.rival._id), status: 'suspended' }), 201).data;
    assert.equal(made.role, 'owner');
    assert.equal(made.status, 'active');
    s.org = made.id;
    assert.equal(String((await m.Organization.findById(s.org)).owner), String(u.owner._id));
    assert.equal((await post('/organizations', { name: 'Second' })).status, 409);
    s.other = ok(await post('/organizations', { name: 'Rival Rooms' }, 'rival'), 201).data.id;
  });
});

describe('properties', () => {
  test('type-specific details are kept only for the types that use them', async () => {
    const pg = ok(await post(`/organizations/${s.org}/properties`, house('Lotus PG', {
      details: { gender_policy: 'female', food_included: true, gate_closing_time: '22:30', total_units: 9 }, organization: s.other,
    })), 201).data;
    assert.equal(pg.organization_id, s.org);
    assert.equal(pg.details.gender_policy, 'female');
    assert.ok(!('total_units' in pg.details));
    s.pg = pg.id;
    const flat = ok(await post(`/organizations/${s.org}/properties`, house('Palm Flats', { type: 'apartment', details: { total_units: 12, gender_policy: 'male' } })), 201).data;
    assert.equal(flat.details.total_units, 12);
    assert.ok(!('gender_policy' in flat.details));
    s.flat = flat.id;
    const changed = ok(await put(`/properties/${s.flat}`, { type: 'coliving' })).data;
    assert.equal(changed.details.total_units, undefined);
    ok(await put(`/properties/${s.flat}`, { type: 'apartment' }));
    s.rivalProperty = ok(await post(`/organizations/${s.other}/properties`, house('Rival House'), 'rival'), 201).data.id;
  });

  test('validation refuses missing fields and unsafe image addresses', async () => {
    const bad = await post(`/organizations/${s.org}/properties`, { name: 'X', type: 'castle', address: {} });
    assert.equal(bad.status, 422);
    assert.ok(bad.json.fields.type && bad.json.fields['address.city']);
    const image = await post(`/organizations/${s.org}/properties`, house('Bad image', { images: ['javascript:alert(1)'] }));
    assert.equal(image.status, 422);
  });

  test('can be started from the owner’s listing only', async () => {
    const mine = await h.makeProperty(u.owner);
    const theirs = await h.makeProperty(u.rival);
    const listings = ok(await get(`/organizations/${s.org}/listings`)).data;
    assert.deepEqual(listings.map((l) => l.id), [String(mine._id)]);
    assert.equal((await post(`/organizations/${s.org}/properties`, house('Copy', { listing_id: String(theirs._id) }))).status, 422);
    const linked = ok(await post(`/organizations/${s.org}/properties`, house('Linked', { listing_id: String(mine._id) })), 201).data;
    assert.equal(linked.listing_id, String(mine._id));
    assert.equal((await Property.findById(mine._id)).title, mine.title, 'the listing is untouched');
    ok(await post(`/properties/${linked.id}/archive`));
  });

  test('search, filters and pagination', async () => {
    const found = ok(await get(`/organizations/${s.org}/properties?q=lotus`)).data;
    assert.deepEqual(found.map((p) => p.name), ['Lotus PG']);
    assert.equal(ok(await get(`/organizations/${s.org}/properties?type=apartment`)).data.length, 1);
    assert.equal(ok(await get(`/organizations/${s.org}/properties?archived=true`)).data.length, 1);
    const page = ok(await get(`/organizations/${s.org}/properties?limit=1&page=2`));
    assert.equal(page.data.length, 1);
    assert.equal(page.pagination.total, 2);
    assert.equal((await get(`/organizations/${s.org}/properties?q=(.*`)).status, 200);
  });
});

describe('floors, rooms and beds', () => {
  test('bulk add previews without writing, then creates, and never overwrites', async () => {
    const plan = { floor_from: 0, floor_to: 2, rooms_per_floor: 3, sharing: 'double', rent: 6500, deposit: 13000 };
    const preview = ok(await post(`/properties/${s.pg}/bulk`, { ...plan, dry_run: true }));
    assert.deepEqual([preview.summary.floors, preview.summary.rooms, preview.summary.beds], [3, 9, 18]);
    assert.equal(await m.Floor.countDocuments({ property: s.pg }), 0);
    ok(await post(`/properties/${s.pg}/bulk`, plan), 201);
    const floors = await board(s.pg);
    assert.deepEqual(floors.map((f) => f.room_count), [3, 3, 3]);
    assert.deepEqual(roomIn(floors, 'G01').beds.map((b) => b.number), ['A', 'B']);
    assert.equal(roomIn(floors, '101').beds[0].effective_rent, 6500);
    const again = ok(await post(`/properties/${s.pg}/bulk`, { ...plan, rent: 1 }), 201);
    assert.equal(again.summary.rooms, 0);
    assert.equal(again.summary.skipped_rooms.length, 9);
    assert.equal(roomIn(await board(s.pg), '101').rent, 6500);
  });

  test('bulk limits', async () => {
    assert.equal((await post(`/properties/${s.pg}/bulk`, { floor_from: 3, floor_to: 40, rooms_per_floor: 1, sharing: 'single' })).status, 422);
    assert.equal((await post(`/properties/${s.pg}/bulk`, { floor_from: 3, floor_to: 12, rooms_per_floor: 40, sharing: 'triple' })).status, 422);
    assert.equal((await post(`/properties/${s.pg}/bulk`, { floor_from: 3, floor_to: 3, rooms_per_floor: 1, sharing: 'dormitory' })).status, 422);
  });

  test('duplicate floor and room numbers are refused', async () => {
    assert.equal((await post(`/properties/${s.pg}/floors`, { number: 1 })).status, 409);
    const floors = await board(s.pg);
    s.floor1 = floors[1].id;
    const clash = await post(`/properties/${s.pg}/rooms`, { floor_id: s.floor1, number: '1 - 01', sharing: 'single' });
    assert.equal(clash.status, 409, clash.text);
    assert.equal((await board(s.pg))[1].room_count, 3, 'the failed room did not leave a count behind');
  });

  test('a room never holds more beds than its capacity, even with parallel requests', async () => {
    const made = ok(await post(`/properties/${s.pg}/rooms`, { floor_id: s.floor1, number: '150', sharing: 'dormitory', capacity: 6, rent: 4000 }), 201).data;
    s.dorm = made.id;
    const url = `/properties/${s.pg}/rooms/${s.dorm}/beds`;
    const results = await Promise.all([1, 2, 3, 4].map(() => post(url, { count: 2 })));
    const added = results.filter((r) => r.status === 201).length;
    assert.ok(added >= 1 && added <= 3, results.map((r) => r.status).join());
    const room = await m.Room.findById(s.dorm);
    const beds = await m.Bed.countDocuments({ room: s.dorm });
    assert.equal(room.bedCount, beds);
    assert.ok(beds <= 6);
    if (beds < 6) ok(await post(url, { count: 6 - beds }), 201);
    assert.equal((await post(url, { number: 'Z' })).status, 409);
    const last = roomIn(await board(s.pg), '150').beds.at(-1);
    ok(await del(`/properties/${s.pg}/beds/${last.id}`));
    assert.equal((await post(url, { number: 'a' })).status, 409, 'the number is taken');
    assert.equal((await m.Room.findById(s.dorm)).bedCount, 5, 'the refused bed gave its place back');
    ok(await post(url, { count: 1 }), 201);
    assert.equal((await put(`/properties/${s.pg}/rooms/${s.dorm}`, { capacity: 4 })).status, 409);
  });

  test('own rent overrides the room’s; moving a room moves its beds', async () => {
    const bed = roomIn(await board(s.pg), '150').beds[0];
    s.bed = bed.id;
    const priced = ok(await put(`/properties/${s.pg}/beds/${bed.id}`, { rent: 4500 })).data;
    assert.equal(priced.effective_rent, 4500);
    const floors = await board(s.pg);
    ok(await put(`/properties/${s.pg}/rooms/${s.dorm}`, { floor_id: floors[2].id }));
    const after = await board(s.pg);
    assert.deepEqual(after.map((f) => f.room_count), [3, 3, 4]);
    assert.equal(await m.Bed.countDocuments({ room: s.dorm, floor: floors[2].id }), 6);
  });

  test('occupied and reserved cannot be set by hand, and held beds are protected', async () => {
    const url = `/properties/${s.pg}/beds/${s.bed}/status`;
    for (const status of ['occupied', 'reserved']) assert.equal((await post(url, { status })).status, 422);
    const blocked = ok(await post(url, { status: 'blocked', note: 'Held for family', available_from: '2027-01-15' })).data;
    assert.equal(blocked.available_from, '2027-01-15');
    const free = ok(await post(url, { status: 'available' })).data;
    assert.equal(free.available_from, null);
    await m.Bed.updateOne({ _id: s.bed }, { status: 'occupied' }); // as tenant allocation will
    assert.equal((await post(url, { status: 'available' })).status, 409);
    assert.equal((await del(`/properties/${s.pg}/beds/${s.bed}`)).status, 409);
    assert.equal((await del(`/properties/${s.pg}/rooms/${s.dorm}`)).status, 409);
    assert.equal((await post(`/properties/${s.pg}/archive`)).status, 409);
    assert.equal(ok(await get(`/organizations/${s.org}/summary`)).totals.occupied, 1);
    await m.Bed.updateOne({ _id: s.bed }, { status: 'available' });
  });

  test('floors are removed only when empty; removing a room removes its beds', async () => {
    const floors = await board(s.pg);
    assert.equal((await del(`/properties/${s.pg}/floors/${floors[0].id}`)).status, 409);
    for (const room of floors[0].rooms) ok(await del(`/properties/${s.pg}/rooms/${room.id}`));
    ok(await del(`/properties/${s.pg}/floors/${floors[0].id}`));
    assert.equal(await m.Bed.countDocuments({ property: s.pg }), 18);
  });
});

describe('isolation between organizations', () => {
  test('another organization is invisible, by every id', async () => {
    const mine = await board(s.pg);
    const attempts = [
      get(`/organizations/${s.org}/summary`, 'rival'), get(`/organizations/${s.org}/properties`, 'rival'),
      get(`/organizations/${s.org}/members`, 'rival'), get(`/properties/${s.pg}`, 'rival'), get(`/properties/${s.pg}/board`, 'rival'),
      get(`/properties/${s.pg}/activity`, 'rival'), put(`/properties/${s.pg}`, { name: 'Taken' }, 'rival'),
      post(`/properties/${s.pg}/floors`, { number: 9 }, 'rival'), post(`/properties/${s.pg}/beds/${s.bed}/status`, { status: 'blocked' }, 'rival'),
      post(`/organizations/${s.org}/properties`, house('Intruder'), 'rival'),
      // their own property id with our child ids
      put(`/properties/${s.rivalProperty}/rooms/${s.dorm}`, { number: '999' }, 'rival'),
      del(`/properties/${s.rivalProperty}/beds/${s.bed}`, 'rival'),
      post(`/properties/${s.rivalProperty}/rooms/${s.dorm}/beds`, { count: 1 }, 'rival'),
      post(`/properties/${s.rivalProperty}/beds/${s.bed}/status`, { status: 'blocked' }, 'rival'),
    ];
    for (const r of await Promise.all(attempts)) assert.equal(r.status, 404, r.text);
    const foreignFloor = await post(`/properties/${s.rivalProperty}/rooms`, { floor_id: mine[0].id, number: '1', sharing: 'single' }, 'rival');
    assert.equal(foreignFloor.status, 422);
    assert.deepEqual(await board(s.pg), mine);
  });

  test('platform employees have no access to rental data', async () => {
    assert.equal((await get(`/properties/${s.pg}`, 'emp')).status, 404);
    assert.equal((await get('/organizations', 'emp')).status, 403);
  });
});

describe('team roles and property scope', () => {
  test('an invitation does nothing until the invited account accepts it', async () => {
    const invite = ok(await post(`/organizations/${s.org}/members`, { email: u.manager.email, role: 'manager', property_ids: [s.pg] }), 201).data;
    assert.equal((await get(`/properties/${s.pg}`, 'manager')).status, 404);
    assert.equal((await post(`/invitations/${invite.id}/accept`, {}, 'stranger')).status, 404);
    const me = ok(await get('/me', 'manager'));
    assert.equal(me.invitations[0].organization, 'Adyar Stays');
    ok(await post(`/invitations/${invite.id}/accept`, {}, 'manager'));
    ok(await get(`/properties/${s.pg}`, 'manager'));
    s.managerRow = invite.id;
  });

  test('a manager works only on assigned properties and cannot manage the team', async () => {
    assert.equal((await get(`/properties/${s.flat}`, 'manager')).status, 404);
    assert.deepEqual(ok(await get(`/organizations/${s.org}/properties`, 'manager')).data.map((p) => p.id), [s.pg]);
    assert.equal(ok(await get(`/organizations/${s.org}/summary`, 'manager')).totals.properties, 1);
    ok(await put(`/properties/${s.pg}`, { description: 'Near the beach' }, 'manager'));
    ok(await post(`/properties/${s.pg}/floors`, { number: 7 }, 'manager'), 201);
    assert.equal((await post(`/organizations/${s.org}/properties`, house('Nope'), 'manager')).status, 403);
    assert.equal((await post(`/properties/${s.pg}/archive`, {}, 'manager')).status, 403);
    assert.equal((await get(`/organizations/${s.org}/members`, 'manager')).status, 403);
    assert.equal((await post(`/organizations/${s.org}/members`, { email: 'x@test.local', role: 'manager' }, 'manager')).status, 403);
    assert.equal((await put(`/organizations/${s.org}`, { name: 'Mine now' }, 'manager')).status, 403);
  });

  test('each staff role gets only its own actions and sees prices only if allowed', async () => {
    for (const [who, role] of [['warden', 'warden'], ['accountant', 'accountant'], ['reception', 'receptionist'], ['fixer', 'maintenance'], ['guard', 'security']]) {
      await join(who, role, { property_ids: [s.pg] });
    }
    const url = `/properties/${s.pg}/beds/${s.bed}/status`;
    for (const who of ['warden', 'accountant', 'reception', 'fixer', 'guard']) {
      assert.equal((await post(`/properties/${s.pg}/floors`, { number: 20 }, who)).status, 403, who);
      assert.equal((await put(`/properties/${s.pg}`, { name: 'No' }, who)).status, 403, who);
    }
    for (const who of ['accountant', 'reception', 'guard']) assert.equal((await post(url, { status: 'blocked' }, who)).status, 403, who);
    assert.equal((await post(url, { status: 'blocked' }, 'fixer')).status, 403);
    ok(await post(url, { status: 'maintenance' }, 'fixer'));
    ok(await post(url, { status: 'available' }, 'fixer'));
    const blocked = ok(await post(url, { status: 'blocked' }, 'warden')).data;
    assert.ok(!('rent' in blocked) && !('effective_rent' in blocked));
    assert.equal((await post(url, { status: 'available' }, 'fixer')).status, 403);
    ok(await post(url, { status: 'available' }, 'warden'));
    for (const who of ['warden', 'fixer', 'guard']) {
      assert.ok(!/"(effective_)?(rent|deposit)"/.test((await get(`/properties/${s.pg}/board`, who)).text), who);
      assert.equal((await get(`/properties/${s.pg}/activity`, who)).status, 403, who);
    }
    for (const who of ['accountant', 'reception']) assert.ok((await get(`/properties/${s.pg}/board`, who)).text.includes('effective_rent'), who);
  });

  test('assigned properties must belong to the organization', async () => {
    const r = await put(`/organizations/${s.org}/members/${s.managerRow}`, { property_ids: [s.rivalProperty] });
    assert.equal(r.status, 422);
    assert.equal((await put(`/organizations/${s.other}/members/${s.managerRow}`, { role: 'warden' }, 'rival')).status, 404);
  });

  test('changing, disabling and removing a member takes effect at once', async () => {
    ok(await put(`/organizations/${s.org}/members/${s.managerRow}`, { all_properties: true }));
    ok(await get(`/properties/${s.flat}`, 'manager'));
    ok(await put(`/organizations/${s.org}/members/${s.managerRow}`, { disabled: true }));
    assert.equal((await get(`/properties/${s.pg}`, 'manager')).status, 404);
    ok(await put(`/organizations/${s.org}/members/${s.managerRow}`, { disabled: false }));
    ok(await get(`/properties/${s.pg}`, 'manager'));
    ok(await del(`/organizations/${s.org}/members/${s.managerRow}`));
    assert.equal((await get(`/properties/${s.pg}`, 'manager')).status, 404);
  });
});

describe('archive, history and platform administration', () => {
  test('an archived property is read-only until restored', async () => {
    ok(await post(`/properties/${s.flat}/archive`));
    assert.equal((await post(`/properties/${s.flat}/floors`, { number: 1 })).status, 409);
    assert.equal((await put(`/properties/${s.flat}`, { name: 'Edited' })).status, 409);
    ok(await get(`/properties/${s.flat}`));
    assert.equal(ok(await post(`/properties/${s.flat}/restore`)).data.status, 'inactive');
    ok(await put(`/properties/${s.flat}/status`, { status: 'active' }));
  });

  test('history records who changed what', async () => {
    const history = ok(await get(`/properties/${s.pg}/activity?limit=60`));
    const status = history.data.find((a) => a.action === 'bed_status');
    assert.ok(status.actor && status.changes[0].field === 'status');
    assert.ok(history.data.some((a) => a.action === 'bulk_added'));
  });

  test('the platform admin sees all organizations; their changes are audited', async () => {
    assert.equal((await get('/organizations', 'owner')).status, 403);
    assert.equal(ok(await get('/organizations', 'admin')).data.length, 2);
    ok(await put(`/properties/${s.pg}/status`, { status: 'maintenance' }, 'admin'));
    assert.ok(await AuditLog.findOne({ action: 'rental_property_status', targetUser: u.owner._id }));
  });

  test('a suspended organization is closed to its people but not to the admin', async () => {
    assert.equal((await put(`/organizations/${s.org}/status`, { status: 'suspended', reason: 'Checks' })).status, 403);
    ok(await put(`/organizations/${s.org}/status`, { status: 'suspended', reason: 'Checks' }, 'admin'));
    assert.equal((await get(`/properties/${s.pg}`)).status, 403);
    assert.equal((await get(`/properties/${s.pg}`, 'warden')).status, 403);
    ok(await get(`/properties/${s.pg}`, 'admin'));
    ok(await put(`/organizations/${s.org}/status`, { status: 'active', reason: 'Cleared' }, 'admin'));
    ok(await get(`/properties/${s.pg}`));
  });

  test('rental data has no public route', async () => {
    for (const url of [`/rentals/properties/${s.pg}`, `/rentals/properties/${s.pg}/board`]) assert.equal((await api('GET', url)).status, 401);
    assert.ok(!(await api('GET', '/properties')).text.includes('Lotus PG'));
  });
});
