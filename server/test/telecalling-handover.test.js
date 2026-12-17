// What happens to a telecaller's work when they are terminated
// (docs/TELECALLING_PHASE1_AUDIT.md, section 15).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const TelecallingAssignment = require('../src/models/TelecallingAssignment');
const TelecallingSettings = require('../src/models/TelecallingSettings');
const { CallLog, FollowUp, Activity } = require('../src/models/TelecallingWork');
const assignment = require('../src/services/telecalling/assignment');

let adminToken;
before(async () => {
  await h.start();
  await TelecallingSettings.init();
  adminToken = await h.login(await h.makeUser('admin'));
});
after(() => h.stop());
beforeEach(() => Promise.all(
  [Lead, TelecallingEmployee, TelecallingAssignment, TelecallingSettings, CallLog, FollowUp, Activity, Notification, AuditLog]
    .map((m) => m.deleteMany({}))
));

let seq = 0;
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });
const ok = (r, status = 200) => { assert.equal(r.status, status, r.text); return r.json; };
const NOBODY_NOW = { workingDays: [] };
const ALWAYS = { workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '00:00', workEnd: '23:59' };

async function telecaller(extra = {}) {
  const user = await h.makeUser('telecaller');
  const employee = await TelecallingEmployee.create({ user: user._id, employmentStatus: 'active', ...ALWAYS, ...extra });
  return { user, id: String(employee._id), token: await h.login(user) };
}

async function leadsFor(caller, n) {
  const ids = [];
  for (let i = 0; i < n; i += 1) {
    seq += 1;
    const phone = String(8200000000 + seq);
    ok(await h.api('POST', '/leads', { body: { name: `Customer ${seq}`, phone, consent: true } }), 201);
    ids.push(String((await Lead.findOne({ phone }))._id));
  }
  ok(await adminApi('POST', '/assignments', { lead_ids: ids, employee_id: caller.id }));
  return ids;
}

const stateOf = async (id) => (await Lead.findById(id).select('+telecalling').lean()).telecalling;
const holder = async (id) => String((await stateOf(id)).assignee || '');
const terminate = async (caller) => ok(await adminApi('POST', `/employees/${caller.id}/terminate`, { reason: 'Left' }));

test('open leads go to others, with follow-ups and history, even with automatic assignment off', async () => {
  const leaving = await telecaller();
  const [open, interested, converted, lost] = await leadsFor(leaving, 4);
  await Lead.updateOne({ _id: interested }, { 'telecalling.status': 'interested' });
  await Lead.updateOne({ _id: converted }, { 'telecalling.status': 'converted' });
  await Lead.updateOne({ _id: lost }, { 'telecalling.status': 'lost' });
  await FollowUp.create({ lead: open, employee: leaving.id, dueAt: new Date(Date.now() - 1000), reminderSentAt: new Date() });
  await CallLog.create({ lead: open, employee: leaving.id, disposition: 'answered' });
  const a = await telecaller();
  const b = await telecaller();
  await Notification.deleteMany({});

  const r = await terminate(leaving);
  assert.equal(r.released, 2);
  assert.deepEqual(r.handover, { assigned: 2, waiting: 0 });

  assert.deepEqual([await holder(open), await holder(interested)].sort(), [a.id, b.id].sort(), 'shared in turn');
  assert.equal((await stateOf(interested)).status, 'interested', 'progress is kept');
  assert.equal((await stateOf(open)).handover, undefined);
  assert.equal(await holder(converted), leaving.id);
  assert.equal(await holder(lost), leaving.id);

  const followUp = await FollowUp.findOne({ lead: open });
  assert.equal(String(followUp.employee), await holder(open));
  assert.equal(followUp.reminderSentAt, undefined, 'the new owner will be reminded');
  assert.equal(String((await CallLog.findOne({ lead: open })).employee), leaving.id, 'calls stay with who made them');

  const history = await TelecallingAssignment.find({ lead: open }).sort({ createdAt: 1, _id: 1 }).lean();
  assert.deepEqual(history.map((x) => x.method), ['manual', 'released', 'round-robin']);
  assert.equal(history.at(-1).reason, 'Handed over after a termination');
  const notices = await Notification.find({ title: 'A lead was handed over to you' }).lean();
  assert.deepEqual(notices.map((n) => String(n.user)).sort(), [String(a.user._id), String(b.user._id)].sort());
  assert.equal(await AuditLog.countDocuments({ action: 'telecaller_handover' }), 1);
  assert.equal((await h.api('GET', '/telecalling/me', { token: leaving.token })).status, 401);
});

test('leads nobody can take wait, and go out as soon as someone can', async () => {
  const leaving = await telecaller();
  const ids = await leadsFor(leaving, 3);
  const full = await telecaller({ capacity: 1 });
  const away = await telecaller(NOBODY_NOW);

  const r = await terminate(leaving);
  assert.deepEqual(r.handover, { assigned: 1, waiting: 2 });
  const list = ok(await adminApi('GET', '/employees'));
  assert.equal(list.meta.waiting_for_handover, 2);
  assert.equal(list.data.find((e) => e.id === full.id).open_leads, 1);
  assert.equal(ok(await adminApi('GET', '/leads')).data.filter((l) => l.awaiting_handover).length, 2);

  assert.deepEqual(await assignment.recover(), { released: 0, assigned: 0 }, 'still nobody');
  await TelecallingEmployee.updateOne({ _id: away.id }, ALWAYS);
  assert.deepEqual(await assignment.recover(), { released: 0, assigned: 2 });
  assert.equal(await assignment.waitingForHandover(), 0);
  assert.equal((await Promise.all(ids.map(holder))).filter((x) => x === away.id).length, 2);
});

test('a termination that was interrupted is finished by the recovery run', async () => {
  const leaving = await telecaller();
  const ids = await leadsFor(leaving, 2);
  const other = await telecaller();
  // the employee was saved as terminated, then the server stopped
  await TelecallingEmployee.updateOne({ _id: leaving.id }, { employmentStatus: 'terminated' });

  assert.deepEqual(await assignment.recover(), { released: 2, assigned: 2 });
  for (const id of ids) assert.equal(await holder(id), other.id);
  assert.deepEqual(await assignment.recover(), { released: 0, assigned: 0 }, 'running it again changes nothing');
  assert.equal(await TelecallingAssignment.countDocuments({ lead: ids[0] }), 3);
});

test('deactivating or suspending is not a termination', async () => {
  const paused = await telecaller();
  const away = await telecaller();
  const [kept] = await leadsFor(paused, 1);
  const [returned] = await leadsFor(away, 1);
  await telecaller();

  ok(await adminApi('POST', `/employees/${paused.id}/suspend`, { reason: 'Review' }));
  const r = ok(await adminApi('POST', `/employees/${away.id}/deactivate`, { reason: 'Long leave' }));
  assert.equal(r.released, 1);
  assert.equal(r.handover, undefined);
  await assignment.recover();
  assert.equal(await holder(kept), paused.id);
  assert.equal(await holder(returned), '', 'waits in the queue like any lead');
  assert.equal((await stateOf(returned)).handover, undefined);
});
