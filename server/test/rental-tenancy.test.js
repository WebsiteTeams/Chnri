// Rental enquiries, visits, tenants, bookings, move-in, transfer and move-out:
// workflows, double allocation, privacy and access.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const AuditLog = require('../src/models/AuditLog');
const m = require('../src/models/rental');
const c = require('../src/models/rentalTenancy');

const { api } = h;
const u = {};
const t = {};
const s = {};

const ymd = (offset = 0) => new Date(Date.now() + 5.5 * 3600 * 1000 + offset * 24 * 3600 * 1000).toISOString().slice(0, 10);
const ahead = (hours) => new Date(Date.now() + hours * 3600 * 1000).toISOString();
const ok = (r, status = 200) => { assert.equal(r.status, status, r.text); return r.json; };
const get = (url, who = 'owner') => api('GET', `/rentals${url}`, { token: t[who] });
const post = (url, body = {}, who = 'owner') => api('POST', `/rentals${url}`, { token: t[who], body });
const put = (url, body, who = 'owner') => api('PUT', `/rentals${url}`, { token: t[who], body });
const del = (url, who = 'owner') => api('DELETE', `/rentals${url}`, { token: t[who] });
const o = (url) => `/organizations/${s.org}${url}`;
const bed = (id) => m.Bed.findById(id).lean();

let seq = 9000000000;
const nextPhone = () => String((seq += 1));
async function tenant(name, property = s.a, who = 'owner') {
  return ok(await post(o('/tenants'), { property_id: property, name, phone: nextPhone() }, who), 201).data;
}

before(async () => {
  await h.start();
  await Promise.all([...Object.values(m), ...Object.values(c)].filter((v) => v?.init).map((model) => model.init()));
  const make = async (key, role, extra) => { u[key] = await h.makeUser(role, { name: `Person ${key}`, ...extra }); };
  await make('admin', 'admin');
  await make('owner', 'owner');
  await make('rival', 'owner');
  await make('emp', 'employee', { managedPortals: ['owner'] });
  for (const k of ['manager', 'warden', 'accountant', 'reception', 'guard']) await make(k, 'buyer');
  for (const k of Object.keys(u)) t[k] = await h.login(u[k]);

  s.org = ok(await post('/organizations', { name: 'Adyar Stays' }), 201).data.id;
  s.rivalOrg = ok(await post('/organizations', { name: 'Rival Rooms' }, 'rival'), 201).data.id;
  s.listing = await h.makeProperty(u.owner);
  const make2 = async (name, extra = {}, orgId = s.org, who = 'owner') => ok(await post(`/organizations/${orgId}/properties`, { name, type: 'pg', address: { locality: 'Adyar', city: 'Chennai' }, ...extra }, who), 201).data.id;
  s.a = await make2('House A', { listing_id: String(s.listing._id) });
  s.b = await make2('House B');
  s.r = await make2('Rival House', {}, s.rivalOrg, 'rival');
  const fill = async (pid, who = 'owner') => {
    ok(await post(`/properties/${pid}/bulk`, { floor_from: 1, floor_to: 1, rooms_per_floor: 4, sharing: 'double', rent: 7000, deposit: 14000 }, who), 201);
    return ok(await get(`/properties/${pid}/board`, who)).data[0].rooms.flatMap((r) => r.beds.map((b) => b.id));
  };
  s.beds = await fill(s.a);
  s.bedsB = await fill(s.b);
  s.rivalBeds = await fill(s.r, 'rival');
  for (const [who, role] of [['manager', 'manager'], ['warden', 'warden'], ['accountant', 'accountant'], ['reception', 'receptionist'], ['guard', 'security']]) {
    const row = ok(await post(o('/members'), { email: u[who].email, role, property_ids: [s.a] }), 201).data;
    ok(await post(`/invitations/${row.id}/accept`, {}, who));
  }
});
after(() => h.stop());

describe('enquiries and visits', () => {
  test('one open enquiry per phone and property; assignee must handle that property', async () => {
    const body = { property_id: s.a, name: 'Meena', phone: '98400 11111', source: 'walk_in', budget: 8000, stage: 'booked', organization: s.rivalOrg };
    const made = ok(await post(o('/leads'), body, 'reception'), 201).data;
    s.lead = made.id;
    assert.equal(made.stage, 'new');
    assert.equal((await post(o('/leads'), { ...body, phone: '+91 9840011111' })).status, 409);
    ok(await post(o('/leads'), { ...body, property_id: s.b }), 201);
    assert.equal((await put(o(`/leads/${s.lead}`), { assigned_to: String(u.warden._id) })).status, 422);
    assert.equal((await put(o(`/leads/${s.lead}`), { assigned_to: String(u.rival._id) })).status, 422);
    const assigned = ok(await put(o(`/leads/${s.lead}`), { assigned_to: String(u.reception._id), follow_up_at: ahead(-2) })).data;
    assert.equal(assigned.assigned_name, 'Person reception');
    assert.equal(assigned.overdue, true);
  });

  test('rental enquiries never reach the marketplace lead lists or platform staff', async () => {
    assert.equal(await Lead.countDocuments({ phone: /9840011111/ }), 0);
    for (const who of ['admin', 'emp', 'owner']) {
      const url = who === 'owner' ? '/leads' : '/admin/leads';
      assert.ok(!(await api('GET', url, { token: t[who] })).text.includes('Meena'), who);
    }
    assert.equal((await get(o('/leads'), 'emp')).status, 404);
  });

  test('stages, notes, overdue filter and agenda', async () => {
    assert.equal((await post(o(`/leads/${s.lead}/stage`), { stage: 'booked' })).status, 422);
    assert.equal((await post(o(`/leads/${s.lead}/stage`), { stage: 'lost' })).status, 422);
    ok(await post(o(`/leads/${s.lead}/stage`), { stage: 'contacted' }, 'reception'));
    ok(await post(o(`/leads/${s.lead}/notes`), { text: 'Prefers a window bed' }, 'reception'), 201);
    assert.deepEqual(ok(await get(o('/leads?due=overdue'))).data.map((l) => l.id), [s.lead]);
    assert.equal(ok(await get(o('/agenda'))).follow_ups.length, 1);
    assert.equal(ok(await get(o('/today'))).data.overdue_follow_ups, 1);
    const board = ok(await get(o('/leads-board'))).data;
    assert.equal(board.find((col) => col.stage === 'contacted').total, 1);
    const detail = ok(await get(o(`/leads/${s.lead}`)));
    assert.equal(detail.notes[0].text, 'Prefers a window bed');
    assert.ok(detail.timeline.some((x) => x.text.includes('contacted')));
  });

  test('a visit moves the stage forward, and back if it falls through', async () => {
    assert.equal((await post(o(`/leads/${s.lead}/visits`), { scheduled_at: ahead(-48) })).status, 422);
    const first = ok(await post(o(`/leads/${s.lead}/visits`), { scheduled_at: ahead(48) }), 201).data;
    const stage = async () => (await c.RentalLead.findById(s.lead)).stage;
    assert.equal(await stage(), 'visit_scheduled');
    assert.equal((await put(o(`/visits/${first.id}`), { status: 'completed' })).status, 422, 'not happened yet');
    ok(await put(o(`/visits/${first.id}`), { status: 'cancelled' }));
    assert.equal(await stage(), 'contacted');
    const second = ok(await post(o(`/leads/${s.lead}/visits`), { scheduled_at: ahead(1) }), 201).data;
    ok(await put(o(`/visits/${second.id}`), { status: 'completed', outcome: 'Liked it' }));
    assert.equal(await stage(), 'visit_completed');
    assert.equal((await put(o(`/visits/${second.id}`), { status: 'cancelled' })).status, 409);
  });

  test('losing and reopening frees and reclaims the phone number', async () => {
    ok(await post(o(`/leads/${s.lead}/stage`), { stage: 'lost', reason: 'Too far' }));
    const again = ok(await post(o('/leads'), { property_id: s.a, name: 'Meena', phone: '9840011111' }), 201).data;
    assert.equal((await post(o(`/leads/${s.lead}/stage`), { stage: 'contacted' })).status, 409);
    ok(await post(o(`/leads/${again.id}/stage`), { stage: 'lost', reason: 'Duplicate' }));
    ok(await post(o(`/leads/${s.lead}/stage`), { stage: 'interested' }));
    assert.equal(ok(await get(o('/lead-insights'))).stages.lost, 1);
  });

  test('enquiries from a linked listing are imported once, only the owner’s', async () => {
    await Lead.create({ receiver: u.owner._id, property: s.listing._id, name: 'From listing', phone: '9840022222', message: 'Is food included?' });
    await Lead.create({ receiver: u.rival._id, property: s.listing._id, name: 'Not ours', phone: '9840033333' });
    const url = o(`/properties/${s.a}/listing-enquiries`);
    const found = ok(await get(url));
    assert.deepEqual(found.data.map((x) => x.name), ['From listing']);
    assert.equal(ok(await post(url, { ids: [found.data[0].id] })).imported, 1);
    assert.equal(ok(await get(url)).data.length, 0);
    assert.equal(ok(await get(o(`/properties/${s.b}/listing-enquiries`))).linked, false);
  });
});

describe('tenants and identity documents', () => {
  test('an enquiry becomes one tenant', async () => {
    const first = ok(await post(o(`/leads/${s.lead}/tenant`)), 201).data;
    s.meena = first.id;
    assert.equal(ok(await post(o(`/leads/${s.lead}/tenant`))).data.id, s.meena);
    assert.equal((await post(o('/tenants'), { property_id: s.a, name: 'Copy', phone: '9840011111' })).status, 409);
  });

  test('the address is encrypted and personal details go only to those who manage tenants', async () => {
    ok(await put(o(`/tenants/${s.meena}`), { permanent_address: 'HIDDEN-ADDRESS 42', guardian: { name: 'HIDDEN-GUARDIAN' }, date_of_birth: '2000-02-29', status: 'active' }));
    const raw = JSON.stringify(await c.RentalTenant.findById(s.meena).lean());
    assert.ok(!raw.includes('HIDDEN-ADDRESS'));
    assert.equal(ok(await get(o(`/tenants/${s.meena}`))).data.profile.permanent_address, 'HIDDEN-ADDRESS 42');
    assert.equal(ok(await get(o(`/tenants/${s.meena}`))).data.status, 'prospective');
    const seen = (await get(o(`/tenants/${s.meena}`), 'accountant')).text;
    assert.ok(!seen.includes('HIDDEN-') && !seen.includes('2000-02-29'));
    assert.equal((await put(o(`/tenants/${s.meena}`), { name: 'X' }, 'accountant')).status, 403);
  });

  test('the history names only the fields that really changed, never their values', async () => {
    const updates = () => m.RentalActivity.find({ tenant: s.meena, action: 'tenant_updated' }).sort({ createdAt: -1, _id: -1 }).lean();
    const before = (await updates()).length;
    // the form re-sends everything, including blanks
    const same = { permanent_address: 'HIDDEN-ADDRESS 42', guardian: { name: 'HIDDEN-GUARDIAN', relation: '', phone: '' }, emergency: { name: '', relation: '', phone: '' }, gender: '', occupation: '' };
    ok(await put(o(`/tenants/${s.meena}`), same));
    assert.equal((await updates()).length, before);
    ok(await put(o(`/tenants/${s.meena}`), { ...same, institution: 'SECRET-COLLEGE' }));
    assert.match((await updates())[0].summary, /: company or college updated$/);
  });

  test('documents are private, checked, recorded when opened, and drive verification', async () => {
    const url = o(`/tenants/${s.meena}/documents`);
    const send = (who, bytes = h.PNG, mime = 'image/png') => api('POST', `/rentals${url}`, { token: t[who], body: h.fileForm('file', bytes, mime, 'id.png', { type: 'id_proof' }) });
    assert.equal((await post(o(`/tenants/${s.meena}/kyc`), { status: 'verified' })).status, 409);
    assert.equal((await send('warden')).status, 403);
    assert.equal((await send('accountant')).status, 403);
    assert.ok((await send('reception', Buffer.from('<html></html>'))).status >= 400);
    const doc = ok(await send('reception'), 201).data;
    assert.equal((await c.RentalTenant.findById(s.meena)).kyc.status, 'submitted');
    assert.equal((await post(o(`/tenants/${s.meena}/kyc`), { status: 'verified' }, 'reception')).status, 403);
    ok(await post(o(`/tenants/${s.meena}/kyc`), { status: 'verified' }, 'manager'));
    const file = await api('GET', `/rentals${url}/${doc.id}/file`, { token: t.manager });
    assert.equal(file.status, 200);
    assert.ok(await m.RentalActivity.findOne({ action: 'tenant_document_viewed', actor: u.manager._id }));
    assert.equal((await api('GET', `/rentals${url}/${doc.id}/file`)).status, 401);
    for (const who of ['rival', 'emp', 'guard', 'warden', 'accountant']) assert.ok([403, 404].includes((await get(`${url}/${doc.id}/file`, who)).status), who);
    assert.equal((await del(`${url}/${doc.id}`, 'reception')).status, 403, 'verified papers need a verifier');
    ok(await del(`${url}/${doc.id}`, 'manager'));
    assert.equal((await c.RentalTenant.findById(s.meena)).kyc.status, 'pending');
  });
});

describe('bookings and move-in', () => {
  test('two people cannot book one bed, even at the same moment', async () => {
    const people = await Promise.all(['One', 'Two', 'Three', 'Four'].map((n) => tenant(n)));
    const results = await Promise.all(people.map((p) => post(o('/bookings'), { tenant_id: p.id, bed_id: s.beds[0], move_in_date: ymd(0) })));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409]);
    assert.equal(await c.Booking.countDocuments({ bed: s.beds[0], status: 'confirmed' }), 1);
    assert.equal((await bed(s.beds[0])).status, 'reserved');
    const won = results.findIndex((r) => r.status === 201);
    s.booking = results[won].json.data.id;
    s.winner = people[won].id;
    s.loser = people[(won + 1) % 4].id;
    assert.equal(results[won].json.data.rent, 7000);
  });

  test('one tenant cannot hold two open bookings, and the failed claim is released', async () => {
    const r = await post(o('/bookings'), { tenant_id: s.winner, bed_id: s.beds[1], move_in_date: ymd(0) });
    assert.equal(r.status, 409, r.text);
    assert.equal((await bed(s.beds[1])).status, 'available');
    assert.equal((await bed(s.beds[1])).booking ?? null, null);
  });

  test('a reserved bed is protected from manual changes and from direct move-in', async () => {
    assert.equal((await post(`/properties/${s.a}/beds/${s.beds[0]}/status`, { status: 'available' })).status, 409);
    assert.equal((await del(`/properties/${s.a}/beds/${s.beds[0]}`)).status, 409);
    assert.equal((await post(o(`/tenants/${s.loser}/move-in`), { bed_id: s.beds[0] })).status, 409);
    assert.equal((await post(o('/bookings'), { tenant_id: s.loser, bed_id: s.beds[1], move_in_date: ymd(-1) })).status, 422);
  });

  test('cancelling frees the bed', async () => {
    assert.equal((await post(o(`/bookings/${s.booking}/cancel`), {})).status, 422);
    ok(await post(o(`/bookings/${s.booking}/cancel`), { reason: 'Changed plans' }));
    assert.equal((await bed(s.beds[0])).status, 'available');
    assert.equal((await c.RentalTenant.findById(s.winner)).status, 'prospective');
    assert.equal((await post(o(`/bookings/${s.booking}/cancel`), { reason: 'Again' })).status, 409);
    assert.equal((await post(o(`/bookings/${s.booking}/check-in`))).status, 409);
  });

  test('a booking from an enquiry marks it booked; check-in occupies the bed once', async () => {
    const made = ok(await post(o('/bookings'), { tenant_id: s.meena, bed_id: s.beds[0], move_in_date: ymd(0), lead_id: s.lead, token_amount: 2000 }, 'reception'), 201).data;
    assert.equal((await c.RentalLead.findById(s.lead)).stage, 'booked');
    assert.equal((await post(o(`/leads/${s.lead}/stage`), { stage: 'lost', reason: 'x' })).status, 409);
    const twice = await Promise.all([1, 2].map(() => post(o(`/bookings/${made.id}/check-in`), { agreement: { reference: 'AG-1', start_date: ymd(0), end_date: ymd(300) } }, 'warden')));
    assert.deepEqual(twice.map((r) => r.status).sort(), [201, 409]);
    s.stay = twice.find((r) => r.status === 201).json.data.id;
    assert.ok(!('rent' in twice.find((r) => r.status === 201).json.data), 'a warden sees no amounts');
    const now = await bed(s.beds[0]);
    assert.equal(now.status, 'occupied');
    assert.equal(now.booking, null);
    assert.equal((await c.RentalTenant.findById(s.meena)).status, 'active');
    assert.equal(ok(await get(o('/summary'))).totals.occupied, 1);
  });

  test('a tenant cannot be in two beds, and a bed cannot hold two tenants', async () => {
    assert.equal((await post(o(`/tenants/${s.meena}/move-in`), { bed_id: s.beds[1] })).status, 409);
    assert.equal((await bed(s.beds[1])).status, 'available');
    const [x, y] = [await tenant('X'), await tenant('Y')];
    const race = await Promise.all([x, y].map((p) => post(o(`/tenants/${p.id}/move-in`), { bed_id: s.beds[2] })));
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
    assert.equal(await c.Stay.countDocuments({ bed: s.beds[2], status: 'active' }), 1);
    assert.equal((await post(o(`/tenants/${s.loser}/move-in`), { bed_id: s.beds[1], date: ymd(3) })).status, 422);
  });

  test('the database itself refuses a second active stay in a bed', async () => {
    const stay = await c.Stay.findById(s.stay).lean();
    await assert.rejects(c.Stay.create({ ...stay, _id: undefined, tenant: s.loser }), { code: 11000 });
  });

  test('a blocked or later-available bed cannot be taken early', async () => {
    ok(await post(`/properties/${s.a}/beds/${s.beds[3]}/status`, { status: 'blocked' }));
    assert.equal((await post(o(`/tenants/${s.loser}/move-in`), { bed_id: s.beds[3] })).status, 409);
    ok(await post(`/properties/${s.a}/beds/${s.beds[3]}/status`, { status: 'available', available_from: ymd(10) }));
    assert.equal((await post(o('/bookings'), { tenant_id: s.loser, bed_id: s.beds[3], move_in_date: ymd(5) })).status, 409);
    assert.equal((await post(o(`/tenants/${s.loser}/move-in`), { bed_id: s.beds[3] })).status, 409);
    const later = ok(await post(o('/bookings'), { tenant_id: s.loser, bed_id: s.beds[3], move_in_date: ymd(10) }), 201).data;
    ok(await post(o(`/bookings/${later.id}/cancel`), { reason: 'test' }));
    ok(await post(`/properties/${s.a}/beds/${s.beds[3]}/status`, { status: 'available' }));
  });
});

describe('notice, advance booking, transfer and move-out', () => {
  test('an occupied bed is booked ahead only after notice', async () => {
    const next = await tenant('Next In');
    s.next = next.id;
    const book = (offset) => post(o('/bookings'), { tenant_id: s.next, bed_id: s.beds[0], move_in_date: ymd(offset) });
    assert.equal((await book(20)).status, 409);
    ok(await post(o(`/stays/${s.stay}/notice`), { expected_move_out: ymd(15) }, 'warden'));
    assert.equal((await book(14)).status, 409);
    const vacancies = ok(await get(o(`/vacancies?property=${s.a}&for=booking&date=${ymd(15)}`))).data;
    assert.equal(vacancies.find((v) => v.id === s.beds[0]).free_from, ymd(15));
    assert.ok(!ok(await get(o(`/vacancies?property=${s.a}&for=move`))).data.some((v) => v.id === s.beds[0]));
    s.advance = ok(await book(15), 201).data.id;
    assert.equal((await bed(s.beds[0])).status, 'occupied');
    assert.equal((await del(o(`/stays/${s.stay}/notice`))).status, 409, 'someone relies on the notice');
    assert.equal((await post(o(`/stays/${s.stay}/notice`), { expected_move_out: ymd(25) })).status, 409);
    assert.equal((await post(o(`/bookings/${s.advance}/check-in`))).status, 409, 'the tenant is still there');
    const beds = ok(await get(`/properties/${s.a}/board`)).data[0].rooms.flatMap((r) => r.beds);
    const both = beds.find((b) => b.id === s.beds[0]);
    assert.equal(both.occupant.name, 'Meena');
    assert.equal(both.reservation.name, 'Next In');
    assert.ok(!(await get(`/properties/${s.a}/board`, 'guard')).text.includes('Meena'));
  });

  test('move-out hands the bed to the booking, then check-in completes it', async () => {
    assert.equal((await post(o(`/stays/${s.stay}/move-out`), { date: ymd(2) })).status, 422);
    assert.equal((await post(o(`/stays/${s.stay}/move-out`), { date: ymd(-30) })).status, 422);
    ok(await post(o(`/stays/${s.stay}/move-out`), { note: 'Keys returned' }, 'warden'));
    assert.equal((await bed(s.beds[0])).status, 'reserved');
    assert.equal((await c.RentalTenant.findById(s.meena)).status, 'moved_out');
    assert.equal((await post(o(`/stays/${s.stay}/move-out`))).status, 409);
    s.stay2 = ok(await post(o(`/bookings/${s.advance}/check-in`)), 201).data.id;
    const history = ok(await get(o(`/beds/${s.beds[0]}/history`))).data;
    assert.deepEqual(history.map((x) => x.tenant_name).sort(), ['Meena', 'Next In']);
  });

  test('a transfer keeps both periods and frees the old bed', async () => {
    assert.equal((await post(o(`/stays/${s.stay2}/transfer`), { bed_id: s.beds[2] })).status, 409, 'occupied target');
    assert.equal((await c.Stay.findById(s.stay2)).status, 'active');
    const moved = ok(await post(o(`/stays/${s.stay2}/transfer`), { bed_id: s.bedsB[0], note: 'Asked to move' }), 200).data;
    assert.equal(moved.property_id, s.b);
    assert.equal((await bed(s.beds[0])).status, 'available');
    assert.equal((await bed(s.bedsB[0])).status, 'occupied');
    const detail = ok(await get(o(`/tenants/${s.next}`)));
    assert.deepEqual(detail.stays.map((x) => x.status), ['active', 'ended']);
    assert.equal(detail.stays[1].end_reason, 'transferred');
    s.stay3 = moved.id;
  });

  test('after moving to another property, staff of the old one no longer see the tenant', async () => {
    assert.equal((await get(o(`/tenants/${s.next}`), 'manager')).status, 404);
    assert.equal((await post(o(`/stays/${s.stay3}/move-out`), {}, 'manager')).status, 404);
    assert.ok(!(await get(o('/tenants'), 'manager')).text.includes('Next In'));
    ok(await post(o(`/stays/${s.stay3}/move-out`)));
    assert.equal((await bed(s.bedsB[0])).status, 'available');
  });
});

describe('closed enquiries, archived properties and dates', () => {
  const lead = async (property, phone, extra = {}) => ok(await post(o('/leads'), { property_id: property, name: 'Visitor', phone, ...extra }), 201).data.id;
  const visit = async (id) => ok(await post(o(`/leads/${id}/visits`), { scheduled_at: ahead(48) }), 201).data;
  const status = async (id) => (await c.RentalVisit.findById(id).lean()).status;
  const today = async () => ok(await get(o('/today'))).data;

  test('a lost or booked enquiry leaves no visit behind', async () => {
    const before = (await today()).upcoming_visits;
    const lost = await lead(s.a, '9840066001');
    const first = await visit(lost);
    ok(await post(o(`/leads/${lost}/stage`), { stage: 'lost', reason: 'Too far' }));
    assert.equal(await status(first.id), 'cancelled');

    const booked = await lead(s.a, '9840066002');
    const second = await visit(booked);
    const person = ok(await post(o(`/leads/${booked}/tenant`)), 201).data;
    const free = ok(await get(o(`/vacancies?property=${s.a}&for=booking`))).data[0];
    const booking = ok(await post(o('/bookings'), { tenant_id: person.id, bed_id: free.id, move_in_date: ymd(1), lead_id: booked }), 201).data;
    assert.equal(await status(second.id), 'cancelled');
    assert.equal((await post(o(`/leads/${booked}/visits`), { scheduled_at: ahead(48) })).status, 409);
    assert.equal((await today()).upcoming_visits, before);
    ok(await post(o(`/bookings/${booking.id}/cancel`), { reason: 'test' }));
  });

  test('a visit cannot be rescheduled into the past', async () => {
    const id = await lead(s.a, '9840066003');
    const made = await visit(id);
    assert.equal((await put(o(`/visits/${made.id}`), { scheduled_at: ahead(-48) })).status, 422);
    ok(await put(o(`/visits/${made.id}`), { scheduled_at: ahead(72) }));
    ok(await put(o(`/visits/${made.id}`), { status: 'cancelled' }));
  });

  test('notice moves with the tenant on transfer', async () => {
    const person = await tenant('Mover');
    const free = ok(await get(o(`/vacancies?property=${s.a}&for=move`))).data;
    const stay = ok(await post(o(`/tenants/${person.id}/move-in`), { bed_id: free[0].id }), 201).data;
    ok(await post(o(`/stays/${stay.id}/notice`), { expected_move_out: ymd(9) }));
    const moved = ok(await post(o(`/stays/${stay.id}/transfer`), { bed_id: free[1].id })).data;
    assert.equal(moved.expected_move_out, ymd(9));
    assert.equal((await bed(free[1].id)).vacatingOn.toISOString().slice(0, 10), ymd(9));
    assert.equal((await bed(free[0].id)).vacatingOn, null);
    ok(await post(o(`/stays/${moved.id}/move-out`), {}));
  });

  test('a move-in cannot be dated decades back', async () => {
    const person = await tenant('Long ago');
    const free = ok(await get(o(`/vacancies?property=${s.a}&for=move`))).data[0];
    assert.equal((await post(o(`/tenants/${person.id}/move-in`), { bed_id: free.id, date: '1990-01-01' })).status, 422);
    assert.equal((await bed(free.id)).status, 'available');
  });

  test('enquiries of an archived property raise no more work but stay on record', async () => {
    const pid = ok(await post(o('/properties'), { name: 'Closing House', type: 'pg', address: { locality: 'Adyar', city: 'Chennai' } }), 201).data.id;
    const before = await today();
    const id = await lead(pid, '9840066004', { follow_up_at: ahead(-2) });
    await visit(id);
    ok(await post(`/properties/${pid}/archive`));
    assert.deepEqual(await today(), before);
    const agenda = ok(await get(o('/agenda')));
    assert.ok(![...agenda.follow_ups.map((l) => l.id), ...agenda.visits.map((v) => v.lead_id)].includes(id));
    assert.ok(!(await get(o('/leads-board'))).text.includes(id));
    assert.ok(!(await get(o('/leads?due=overdue'))).text.includes(id));
    assert.ok((await get(o('/leads'))).text.includes(id));
    ok(await put(o(`/leads/${id}`), { name: 'Visitor renamed' }));
  });
});

describe('access', () => {
  test('staff are limited by role and property', async () => {
    assert.equal((await get(o('/leads'), 'warden')).status, 403);
    assert.equal((await get(o('/tenants'), 'guard')).status, 403);
    assert.equal((await post(o('/bookings'), { tenant_id: s.winner, bed_id: s.beds[1], move_in_date: ymd(1) }, 'accountant')).status, 403);
    assert.equal((await post(o('/leads'), { property_id: s.b, name: 'No', phone: '9840044444' }, 'reception')).status, 422);
    assert.equal((await post(o('/bookings'), { tenant_id: s.winner, bed_id: s.bedsB[1], move_in_date: ymd(1) }, 'reception')).status, 404);
    assert.equal((await post(o(`/tenants/${s.winner}/move-in`), { bed_id: s.beds[1], rent: 1 }, 'warden')).status, 403);
    assert.ok(!(await get(o('/bookings'), 'warden')).text.includes('token_amount'));
    assert.ok(ok(await get(o('/leads'), 'reception')).data.every((l) => l.property_id === s.a));
  });

  test('another organization reaches nothing, by any id', async () => {
    const mine = `/organizations/${s.rivalOrg}`;
    const attempts = [
      get(o('/leads'), 'rival'), get(o('/tenants'), 'rival'), get(o(`/tenants/${s.meena}`), 'rival'),
      get(`${mine}/leads/${s.lead}`, 'rival'), get(`${mine}/tenants/${s.meena}`, 'rival'),
      post(`${mine}/stays/${s.stay}/move-out`, {}, 'rival'), post(`${mine}/bookings/${s.advance}/cancel`, { reason: 'x' }, 'rival'),
      get(`${mine}/beds/${s.beds[0]}/history`, 'rival'),
    ];
    for (const r of await Promise.all(attempts)) assert.equal(r.status, 404, r.text);
    const own = ok(await post(`${mine}/tenants`, { property_id: s.r, name: 'Theirs', phone: '9840011111' }, 'rival'), 201).data;
    assert.equal((await post(`${mine}/tenants/${own.id}/move-in`, { bed_id: s.beds[1] }, 'rival')).status, 404);
    assert.equal((await post(`${mine}/bookings`, { tenant_id: own.id, bed_id: s.beds[1], move_in_date: ymd(1) }, 'rival')).status, 404);
    assert.equal((await post(`${mine}/leads`, { property_id: s.a, name: 'x', phone: '9840055555' }, 'rival')).status, 422);
    assert.equal((await bed(s.beds[1])).status, 'available');
  });

  test('the platform audit copy of an admin’s change names no tenant', async () => {
    ok(await put(o(`/tenants/${s.winner}`), { occupation: 'Engineer' }, 'admin'));
    const row = await AuditLog.findOne({ action: 'rental_tenant_updated' }).lean();
    const person = await c.RentalTenant.findById(s.winner).lean();
    assert.ok(row && !row.reason.includes(`${person.name}:`) && !row.reason.includes('occupation'));
  });
});
