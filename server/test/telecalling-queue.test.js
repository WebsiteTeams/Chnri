const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const Property = require('../src/models/Property');
const Project = require('../src/models/Project');
const Notification = require('../src/models/Notification');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const TelecallingSettings = require('../src/models/TelecallingSettings');
const TelecallingAssignment = require('../src/models/TelecallingAssignment');
const { atWork } = require('../src/services/telecalling/assignment');

let admin;
let adminToken;
let owner;
let ownerToken;
before(async () => {
  await h.start();
  await TelecallingSettings.init();
  admin = await h.makeUser('admin');
  adminToken = await h.login(admin);
  owner = await h.makeUser('owner');
  ownerToken = await h.login(owner);
});
after(() => h.stop());
// every test starts with an empty queue and an empty team
beforeEach(async () => {
  await Promise.all([Lead.deleteMany({}), TelecallingEmployee.deleteMany({}), TelecallingSettings.deleteMany({}), TelecallingAssignment.deleteMany({})]);
});

let seq = 0;
const phone = () => String(8100000000 + (seq += 1));
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });
const enquire = (extra = {}) => h.api('POST', '/leads', { body: { name: 'A Customer', phone: phone(), consent: true, ...extra } });
const queue = async (query = '') => (await adminApi('GET', `/leads${query}`)).json.data;

/** An active telecaller who is at work at any hour. */
async function telecaller(extra = {}) {
  const user = await h.makeUser('telecaller');
  const employee = await TelecallingEmployee.create({
    user: user._id, employmentStatus: 'active', workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '00:00', workEnd: '23:59', ...extra,
  });
  return { user, employee, id: String(employee._id), token: await h.login(user) };
}

test('only consented general enquiries and RNI-managed listings are queued', async () => {
  const plain = await h.makeProperty(owner);
  const managed = await h.makeProperty(owner);
  assert.equal((await adminApi('PUT', `/listings/property/${managed._id}`, { rni_managed: true })).status, 200);

  assert.equal((await enquire({ channel: 'microsite' })).status, 201);
  assert.equal((await enquire({ consent: false })).status, 422, 'an enquiry without consent is refused (Phase 1), so nothing unconsented is ever queued');
  assert.equal((await enquire({ property_id: String(plain._id) })).status, 201);
  assert.equal((await enquire({ property_id: String(managed._id), channel: 'microsite' })).status, 201);

  const rows = await queue();
  assert.deepEqual(rows.map((r) => r.about).sort(), [managed.title, null].sort());
  assert.ok(rows.every((r) => r.status === 'new' && r.assignee === null && r.channel === 'microsite'));
});

test('a repeat enquiry does not queue a second lead, and consent on the repeat counts', async () => {
  const number = phone();
  assert.equal((await enquire({ phone: number, consent: false })).status, 422);
  assert.equal((await queue()).length, 0);
  await enquire({ phone: number });
  await enquire({ phone: number });
  assert.equal((await queue()).length, 1);
  assert.equal(await Lead.countDocuments({ phone: number }), 1);
});

test('chatbot visit and requirement bookings are queued when consented', async () => {
  const managed = await h.makeProperty(owner);
  await Property.updateOne({ _id: managed._id }, { rniManaged: true });
  const visit = await h.api('POST', '/bots/visit', {
    body: { property_id: String(managed._id), name: 'Visitor', phone: phone(), visit_on: '2099-01-01', slot: 'morning', consent: true },
  });
  assert.equal(visit.status, 201, visit.text);
  const need = await h.api('POST', '/bots/qualify', { body: { name: 'Searcher', phone: phone(), consent: true } });
  assert.equal(need.status, 201, need.text);
  const rows = await queue();
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.channel === 'chatbot'));
});

test('listers and buyers never receive telecalling data, and cannot set the switch', async () => {
  const managed = await h.makeProperty(owner);
  await adminApi('PUT', `/listings/property/${managed._id}`, { rni_managed: true });
  const buyer = await h.makeUser('buyer');
  const buyerToken = await h.login(buyer);
  await h.api('POST', '/leads', { token: buyerToken, body: { name: 'Buyer', phone: phone(), consent: true, property_id: String(managed._id) } });
  const lead = await Lead.findOne({ property: managed._id });

  for (const [token, url] of [[ownerToken, '/leads/mine'], [ownerToken, `/leads/${lead._id}`], [buyerToken, '/leads'], [adminToken, '/admin/leads']]) {
    const r = await h.api('GET', url, { token });
    assert.equal(r.status, 200, url);
    assert.ok(!r.text.includes('telecalling'), url);
  }
  for (const url of [`/properties/${managed._id}`, `/properties/${managed._id}/manage`, '/properties']) {
    const r = await h.api('GET', url, { token: ownerToken });
    assert.ok(!/rniManaged|rni_managed/.test(r.text), url);
  }

  const other = await h.makeProperty(owner);
  await h.api('PUT', `/properties/${other._id}`, { token: ownerToken, body: { title: 'Renamed listing here', rniManaged: true, rni_managed: true } });
  assert.equal((await Property.findById(other._id).select('+rniManaged').lean()).rniManaged, false);

  assert.equal((await h.api('PUT', `/telecalling/listings/property/${other._id}`, { token: ownerToken, body: { rni_managed: true } })).status, 403);
  const caller = await telecaller();
  for (const [method, url] of [['GET', '/leads'], ['POST', '/assignments'], ['GET', '/listings'], ['PUT', '/settings']]) {
    assert.equal((await h.api(method, `/telecalling${url}`, { token: caller.token, ...(method === 'GET' ? {} : { body: {} }) })).status, 403, url);
  }
});

test('projects have the switch too, and the listing list can be filtered', async () => {
  const builder = await h.makeUser('builder');
  const project = await Project.create({ builder: builder._id, name: 'Switch Park', slug: `switch-park-${process.pid}`, verificationStatus: 'verified', locality: 'OMR', city: 'Chennai' });
  const r = await adminApi('PUT', `/listings/project/${project._id}`, { rni_managed: true });
  assert.equal(r.json.data.rni_managed, true);
  await enquire({ project_id: String(project._id) });
  assert.equal((await queue())[0].about, 'Switch Park');
  const list = await adminApi('GET', '/listings?type=project&managed=1&q=switch');
  assert.deepEqual(list.json.data.map((x) => x.title), ['Switch Park']);
  assert.equal((await adminApi('GET', '/listings?type=service')).status, 400);
});

test('manual assignment, reassignment, release and history', async () => {
  const [a, b] = [await telecaller(), await telecaller()];
  await enquire();
  const [lead] = await queue();

  const first = await adminApi('POST', '/assignments', { lead_ids: [lead.id], employee_id: a.id });
  assert.equal(first.json.data.changed, 1, first.text);
  assert.equal((await adminApi('POST', '/assignments', { lead_ids: [lead.id], employee_id: a.id })).json.data.changed, 0, 'no duplicate');
  assert.equal((await h.api('GET', '/telecalling/me/leads', { token: a.token })).json.data.length, 1);
  assert.equal((await h.api('GET', '/telecalling/me/leads', { token: b.token })).json.data.length, 0);
  assert.equal(await Notification.countDocuments({ user: a.user._id }), 1);

  await adminApi('POST', '/assignments', { lead_ids: [lead.id], employee_id: b.id, reason: 'Language' });
  assert.equal((await h.api('GET', '/telecalling/me/leads', { token: a.token })).json.data.length, 0);
  assert.equal((await queue())[0].status, 'assigned');
  await adminApi('POST', '/assignments', { lead_ids: [lead.id], employee_id: null });
  assert.equal((await queue('?assignee=unassigned'))[0].status, 'new');

  const history = (await adminApi('GET', `/leads/${lead.id}/history`)).json.data;
  assert.deepEqual(history.map((x) => x.method), ['released', 'manual', 'manual']);
  assert.equal(history[1].reason, 'Language');
});

test('only active telecallers get leads, and finished leads stay put', async () => {
  const suspended = await telecaller();
  await TelecallingEmployee.updateOne({ _id: suspended.id }, { employmentStatus: 'suspended' });
  await enquire();
  const [lead] = await queue();
  assert.equal((await adminApi('POST', '/assignments', { lead_ids: [lead.id], employee_id: suspended.id })).status, 422);

  const active = await telecaller();
  await Lead.updateOne({ _id: lead.id }, { 'telecalling.status': 'converted' });
  const r = await adminApi('POST', '/assignments', { lead_ids: [lead.id], employee_id: active.id });
  assert.equal(r.json.data.changed, 0);
  assert.equal(r.json.data.skipped.length, 1);
});

test('round robin takes turns and respects capacity and working hours', async () => {
  const a = await telecaller();
  const b = await telecaller({ capacity: 1 });
  const off = await telecaller({ workingDays: [] });
  for (let i = 0; i < 5; i += 1) await enquire();

  const r = await adminApi('POST', '/assignments/auto');
  assert.deepEqual([r.json.data.assigned, r.json.data.waiting], [5, 0], r.text);
  const count = (c) => Lead.countDocuments({ 'telecalling.assignee': c.id });
  assert.deepEqual([await count(a), await count(b), await count(off)], [4, 1, 0]);

  await TelecallingEmployee.updateOne({ _id: a.id }, { capacity: 4 });
  await enquire();
  assert.deepEqual((await adminApi('POST', '/assignments/auto')).json.data, { assigned: 0, waiting: 1 });
});

test('runs started together never assign a lead twice or exceed capacity', async () => {
  const a = await telecaller({ capacity: 2 });
  const b = await telecaller({ capacity: 2 });
  for (let i = 0; i < 6; i += 1) await enquire();
  await Promise.all([1, 2, 3].map(() => adminApi('POST', '/assignments/auto')));
  assert.equal(await Lead.countDocuments({ 'telecalling.assignee': a.id }), 2);
  assert.equal(await Lead.countDocuments({ 'telecalling.assignee': b.id }), 2);
  assert.equal(await TelecallingAssignment.countDocuments(), 4);
});

test('automatic assignment is off until switched on, then handles waiting and new leads', async () => {
  const a = await telecaller();
  await enquire();
  assert.equal((await adminApi('GET', '/settings')).json.data.auto_assign, false);
  assert.equal((await queue())[0].assignee, null);

  assert.equal((await adminApi('PUT', '/settings', { auto_assign: true })).status, 200);
  assert.equal((await queue())[0].assignee.id, a.id);
  await enquire();
  assert.equal((await queue('?assignee=unassigned')).length, 0);
});

test('terminating returns open leads to the queue; suspending keeps them', async () => {
  const a = await telecaller();
  await enquire();
  await enquire();
  const [one, two] = await queue();
  await adminApi('POST', '/assignments', { lead_ids: [one.id, two.id], employee_id: a.id });
  await Lead.updateOne({ _id: two.id }, { 'telecalling.status': 'converted' });

  const suspend = await adminApi('POST', `/employees/${a.id}/suspend`, { reason: 'Review' });
  assert.equal(suspend.json.released, 0);
  const end = await adminApi('POST', `/employees/${a.id}/terminate`, { reason: 'Left' });
  assert.equal(end.json.released, 1, end.text);
  assert.equal((await queue('?assignee=unassigned'))[0].id, one.id);
  assert.equal((await queue(`?assignee=${a.id}`))[0].id, two.id, 'a converted lead keeps its history');
});

test('an admin can add a lead, only with the customer\'s agreement', async () => {
  const number = phone();
  assert.equal((await adminApi('POST', '/leads', { name: 'Walk In', phone: number })).status, 422);
  const r = await adminApi('POST', '/leads', { name: 'Walk In', phone: number, consent: true });
  assert.equal(r.status, 201, r.text);
  assert.equal((await queue())[0].channel, 'admin');
  assert.equal((await adminApi('POST', '/leads', { name: 'Walk In', phone: number, consent: true })).status, 409);
});

test('working hours are checked in India time', () => {
  const employee = { workingDays: [1], workStart: '09:00', workEnd: '18:00' };
  const monday = '2099-01-05';
  assert.equal(atWork(employee, { date: monday, minutes: 9 * 60 }), true);
  assert.equal(atWork(employee, { date: monday, minutes: 8 * 60 + 59 }), false);
  assert.equal(atWork(employee, { date: monday, minutes: 18 * 60 + 1 }), false);
  assert.equal(atWork(employee, { date: '2099-01-06', minutes: 12 * 60 }), false);
});
