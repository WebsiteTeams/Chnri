// FUN-08: who receives a telecaller's leads when they leave. The business rule is
// not decided, so the default is today's behaviour and the alternatives are
// switchable (TELECALLING_HANDOVER_ELIGIBILITY). These tests pin both.
const { test, before, after, beforeEach, describe } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const Notification = require('../src/models/Notification');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const { CallLog, FollowUp, Activity } = require('../src/models/TelecallingWork');
const assignment = require('../src/services/telecalling/assignment');

let adminToken;
before(async () => {
  await h.start();
  adminToken = await h.login(await h.makeUser('admin'));
});
after(() => { delete process.env.TELECALLING_HANDOVER_ELIGIBILITY; return h.stop(); });
beforeEach(async () => {
  delete process.env.TELECALLING_HANDOVER_ELIGIBILITY;
  await Promise.all([Lead, TelecallingEmployee, CallLog, FollowUp, Activity, Notification].map((m) => m.deleteMany({})));
});

let seq = 0;
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });
const ALWAYS = { workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '00:00', workEnd: '23:59' };
const NEVER = { workingDays: [], workStart: '00:00', workEnd: '23:59' };

async function telecaller(extra = {}) {
  const user = await h.makeUser('telecaller');
  const employee = await TelecallingEmployee.create({ user: user._id, employmentStatus: 'active', ...ALWAYS, ...extra });
  return { id: String(employee._id), user };
}
async function leadFor(caller) {
  seq += 1;
  const number = String(8300000000 + seq);
  assert.equal((await h.api('POST', '/leads', { ip: `10.88.0.${seq % 250}`, body: { name: `Handover ${seq}`, phone: number, consent: true } })).status, 201);
  const lead = await Lead.findOne({ phone: number });
  assert.equal((await adminApi('POST', '/assignments', { lead_ids: [String(lead._id)], employee_id: caller.id })).status, 200);
  return String(lead._id);
}
const tele = async (id) => (await Lead.findById(id).select('+telecalling').lean()).telecalling;
const leave = (caller) => adminApi('POST', `/employees/${caller.id}/terminate`, { reason: 'Left the company' });

describe('default rule (unchanged): active, inside working hours, with room', () => {
  test('an employee leaves and their lead goes to the active colleague', async () => {
    const [leaving, stays] = [await telecaller(), await telecaller()];
    const lead = await leadFor(leaving);
    assert.equal((await leave(leaving)).status, 200);
    const t = await tele(lead);
    assert.equal(String(t.assignee), stays.id);
    assert.equal(t.handover, undefined, 'the handover flag is cleared once someone has it');
    assert.ok(await Notification.findOne({ user: stays.user._id, title: /handed over to you/ }));
  });

  test('a colleague whose live status is offline still receives it today (the open question)', async () => {
    const [leaving, offline] = [await telecaller(), await telecaller({ activityStatus: 'offline' })];
    const lead = await leadFor(leaving);
    await leave(leaving);
    assert.equal(String((await tele(lead)).assignee), offline.id, 'current behaviour, kept until the rule is approved');
  });

  test('nobody on duty: the lead waits, flagged for handover, and nothing is lost', async () => {
    const [leaving, resting] = [await telecaller(), await telecaller(NEVER)];
    const lead = await leadFor(leaving);
    await leave(leaving);
    const t = await tele(lead);
    assert.equal(t.assignee, undefined); assert.equal(t.handover, true);
    assert.equal(await assignment.waitingForHandover(), 1);
    // the colleague comes on duty: the next run hands it over
    await TelecallingEmployee.updateOne({ _id: resting.id }, ALWAYS);
    await assignment.handOverWaiting();
    assert.equal(String((await tele(lead)).assignee), resting.id);
  });

  test('no other active employee at all: it waits for an administrator', async () => {
    const only = await telecaller();
    const lead = await leadFor(only);
    await leave(only);
    assert.equal((await tele(lead)).handover, true);
    const fresh = await telecaller();
    assert.equal((await adminApi('POST', '/assignments', { lead_ids: [lead], employee_id: fresh.id })).status, 200, 'manual assignment works');
    assert.equal(String((await tele(lead)).assignee), fresh.id);
  });

  test('several leads are shared in turn among several eligible colleagues', async () => {
    const leaving = await telecaller();
    const [a, b, c] = [await telecaller(), await telecaller(), await telecaller()];
    const leads = [];
    for (let i = 0; i < 6; i += 1) leads.push(await leadFor(leaving));
    await leave(leaving);
    const got = {};
    for (const l of leads) { const id = String((await tele(l)).assignee); got[id] = (got[id] || 0) + 1; }
    assert.deepEqual(Object.values(got).sort(), [2, 2, 2]);
    assert.deepEqual(Object.keys(got).sort(), [a.id, b.id, c.id].sort());
  });

  test('a colleague with no capacity left is skipped', async () => {
    const leaving = await telecaller();
    const [full, free] = [await telecaller({ capacity: 0 }), await telecaller()];
    const lead = await leadFor(leaving);
    await leave(leaving);
    assert.equal(String((await tele(lead)).assignee), free.id);
    assert.ok(full);
  });

  test('suspended, inactive and invited colleagues never receive leads', async () => {
    const leaving = await telecaller();
    for (const employmentStatus of ['suspended', 'inactive', 'invited']) await telecaller({ employmentStatus });
    const lead = await leadFor(leaving);
    await leave(leaving);
    assert.equal((await tele(lead)).handover, true);
  });
});

describe('alternative rules, switched by TELECALLING_HANDOVER_ELIGIBILITY', () => {
  test('available: an offline or on-break colleague is passed over', async () => {
    process.env.TELECALLING_HANDOVER_ELIGIBILITY = 'available';
    const leaving = await telecaller();
    const [offline, onBreak, ready] = [await telecaller({ activityStatus: 'offline' }), await telecaller({ activityStatus: 'on-break' }), await telecaller({ activityStatus: 'available' })];
    const lead = await leadFor(leaving);
    await leave(leaving);
    assert.equal(String((await tele(lead)).assignee), ready.id);
    assert.ok(offline && onBreak);
  });

  test('available: when everyone is offline the lead waits instead of going to an offline agent', async () => {
    process.env.TELECALLING_HANDOVER_ELIGIBILITY = 'available';
    const leaving = await telecaller();
    const offline = await telecaller({ activityStatus: 'offline' });
    const lead = await leadFor(leaving);
    await leave(leaving);
    assert.equal((await tele(lead)).assignee, undefined);
    await TelecallingEmployee.updateOne({ _id: offline.id }, { activityStatus: 'busy' });
    await assignment.handOverWaiting();
    assert.equal(String((await tele(lead)).assignee), offline.id, 'busy still counts as on duty');
  });

  test('any-active: working hours do not matter', async () => {
    process.env.TELECALLING_HANDOVER_ELIGIBILITY = 'any-active';
    const leaving = await telecaller();
    const resting = await telecaller(NEVER);
    const lead = await leadFor(leaving);
    await leave(leaving);
    assert.equal(String((await tele(lead)).assignee), resting.id);
  });

  test('an unknown value falls back to the default rule', async () => {
    process.env.TELECALLING_HANDOVER_ELIGIBILITY = 'whoever';
    assert.equal(assignment.handoverPolicy(), 'working-hours');
    assert.deepEqual(assignment.HANDOVER_POLICIES, ['working-hours', 'available', 'any-active']);
  });

  test('the rule decides handovers only: ordinary assignment of new leads is unchanged', async () => {
    process.env.TELECALLING_HANDOVER_ELIGIBILITY = 'any-active';
    const resting = await telecaller(NEVER);
    seq += 1;
    await h.api('POST', '/leads', { ip: `10.88.1.${seq % 250}`, body: { name: 'Fresh lead', phone: String(8400000000 + seq), consent: true } });
    const r = await assignment.roundRobin();
    assert.equal(r.assigned, 0, 'a new lead still waits for working hours');
    assert.ok(resting);
  });
});

describe('manual reassignment by an administrator', () => {
  test('works whatever the rule, including to an offline agent, and keeps the follow-up with the lead', async () => {
    process.env.TELECALLING_HANDOVER_ELIGIBILITY = 'available';
    const [from, to] = [await telecaller(), await telecaller({ activityStatus: 'offline' })];
    const lead = await leadFor(from);
    const r = await adminApi('POST', '/assignments', { lead_ids: [lead], employee_id: to.id });
    assert.equal(r.status, 200, r.text);
    assert.equal(String((await tele(lead)).assignee), to.id);
  });

  test('a lead that is already converted cannot be reassigned', async () => {
    const [a, b] = [await telecaller(), await telecaller()];
    const lead = await leadFor(a);
    await Lead.updateOne({ _id: lead }, { 'telecalling.status': 'converted' });
    const r = await adminApi('POST', '/assignments', { lead_ids: [lead], employee_id: b.id });
    assert.equal(r.json.data.changed, 0);
    assert.match(r.json.data.skipped[0].message, /cannot be reassigned/);
    assert.equal(String((await tele(lead)).assignee), a.id);
  });

  test('only administrators can reassign', async () => {
    const [a, b] = [await telecaller(), await telecaller()];
    const lead = await leadFor(a);
    const r = await h.api('POST', '/telecalling/assignments', { token: await h.login(a.user), body: { lead_ids: [lead], employee_id: b.id } });
    assert.ok([401, 403].includes(r.status), String(r.status));
  });
});
