const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const Notification = require('../src/models/Notification');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const { CallLog, FollowUp, Activity } = require('../src/models/TelecallingWork');
const { sendDueReminders } = require('../src/services/telecalling/followups');

let adminToken;
let admin;
before(async () => {
  await h.start();
  await FollowUp.init();
  admin = await h.makeUser('admin');
  adminToken = await h.login(admin);
});
after(() => h.stop());
beforeEach(async () => {
  await Promise.all([Lead, TelecallingEmployee, CallLog, FollowUp, Activity, Notification].map((m) => m.deleteMany({})));
});

let seq = 0;
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });
const later = (minutes) => new Date(Date.now() + minutes * 60 * 1000).toISOString();

const ALWAYS = { workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '00:00', workEnd: '23:59' };
async function telecaller(extra = {}) {
  const user = await h.makeUser('telecaller');
  const employee = await TelecallingEmployee.create({ user: user._id, employmentStatus: 'active', ...extra });
  const token = await h.login(user);
  const call = (method, url, body) => h.api(method, `/telecalling/me${url}`, { token, body });
  return { user, id: String(employee._id), token, call };
}

/** A queued lead handed to `caller`. */
async function leadFor(caller) {
  seq += 1;
  const number = String(8200000000 + seq);
  const r = await h.api('POST', '/leads', { body: { name: `Customer ${seq}`, phone: number, consent: true } });
  assert.equal(r.status, 201, r.text);
  const lead = await Lead.findOne({ phone: number });
  await adminApi('POST', '/assignments', { lead_ids: [String(lead._id)], employee_id: caller.id });
  return String(lead._id);
}
const telecallingOf = async (leadId) => (await Lead.findById(leadId).select('+telecalling').lean()).telecalling;

test('a telecaller can only open and change their own leads', async () => {
  const [a, b] = [await telecaller(), await telecaller()];
  const lead = await leadFor(a);
  assert.equal((await a.call('GET', `/leads/${lead}`)).status, 200);
  for (const [method, url, body] of [
    ['GET', `/leads/${lead}`], ['POST', `/leads/${lead}/status`, { status: 'contacted' }], ['POST', `/leads/${lead}/notes`, { note: 'x' }],
    ['POST', `/leads/${lead}/calls`, { disposition: 'answered' }], ['POST', `/leads/${lead}/followups`, { due_at: later(60) }],
  ]) {
    assert.equal((await b.call(method, url, body)).status, 404, `${method} ${url}`);
  }
  await a.call('POST', `/leads/${lead}/followups`, { due_at: later(60) });
  const followUp = await FollowUp.findOne({ lead });
  assert.equal((await b.call('PATCH', `/followups/${followUp._id}`, { action: 'complete' })).status, 404);
  assert.equal((await h.api('GET', `/telecalling/me/leads/${lead}`, { token: adminToken })).status, 403);
});

test('status, notes and calls are recorded, and the lister never sees them', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  assert.equal((await a.call('POST', `/leads/${lead}/status`, { status: 'assigned' })).status, 422);
  assert.equal((await a.call('POST', `/leads/${lead}/status`, { status: 'lost' })).status, 422, 'a reason is required');
  assert.equal((await a.call('POST', `/leads/${lead}/notes`, { note: 'SECRET-NOTE' })).status, 201);
  assert.equal((await a.call('POST', `/leads/${lead}/calls`, { disposition: 'no-answer' })).status, 201);
  assert.equal((await telecallingOf(lead)).lastContactedAt, undefined, 'an unanswered call is not a contact');
  await a.call('POST', `/leads/${lead}/calls`, { disposition: 'interested', note: 'SECRET-CALL' });
  assert.ok((await telecallingOf(lead)).lastContactedAt);
  assert.equal((await telecallingOf(lead)).status, 'assigned', 'a call outcome does not change the lead status');
  await a.call('POST', `/leads/${lead}/status`, { status: 'interested' });

  const detail = (await a.call('GET', `/leads/${lead}`)).json.data;
  assert.equal(detail.status, 'interested');
  assert.equal(detail.calls.length, 2);
  assert.deepEqual(detail.activity.map((x) => x.type), ['status', 'call', 'call', 'note']);
  const asLister = await h.api('GET', `/leads/${lead}`, { token: adminToken });
  assert.ok(!asLister.text.includes('SECRET'), 'telecalling notes stay out of the lead the lister reads');
  assert.equal((await adminApi('GET', `/leads/${lead}/activity`)).json.data.length, 4);
});

test('one pending follow-up per lead: schedule, reschedule, complete', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  assert.equal((await a.call('POST', `/leads/${lead}/followups`, { due_at: later(-30) })).status, 422);
  const made = await a.call('POST', `/leads/${lead}/followups`, { due_at: later(60), note: 'Send price' });
  assert.equal(made.status, 201, made.text);
  assert.equal((await a.call('POST', `/leads/${lead}/followups`, { due_at: later(90) })).status, 409);
  assert.equal((await telecallingOf(lead)).nextFollowUpAt.toISOString(), made.json.data.due_at);

  const next = later(2 * 24 * 60);
  const moved = await a.call('PATCH', `/followups/${made.json.data.id}`, { action: 'reschedule', due_at: next });
  assert.equal(moved.json.data.due_at, next);
  assert.equal((await a.call('GET', '/followups?view=upcoming')).json.meta.total, 1);

  assert.equal((await a.call('PATCH', `/followups/${made.json.data.id}`, { action: 'complete' })).status, 200);
  assert.equal((await a.call('PATCH', `/followups/${made.json.data.id}`, { action: 'cancel' })).status, 404);
  assert.equal((await telecallingOf(lead)).nextFollowUpAt, undefined);
  assert.equal((await a.call('GET', '/followups?view=done')).json.meta.total, 1);
});

test('a due follow-up is reminded once, even by runs started together', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  await a.call('POST', `/leads/${lead}/followups`, { due_at: later(5) });
  assert.equal(await sendDueReminders(), 0, 'not due yet');
  const afterDue = new Date(Date.now() + 10 * 60 * 1000);
  const sent = await Promise.all([sendDueReminders(afterDue), sendDueReminders(afterDue), sendDueReminders(afterDue)]);
  assert.equal(sent.reduce((x, y) => x + y), 1);
  const notice = await Notification.findOne({ user: a.user._id, kind: 'followup' });
  assert.equal(notice.link, `/dashboard/telecalling/leads/${lead}`);
});

test('a follow-up moves with the lead', async () => {
  // always on duty, so the result does not depend on the time the test runs
  const [a, b] = [await telecaller(ALWAYS), await telecaller(ALWAYS)];
  const lead = await leadFor(a);
  await a.call('POST', `/leads/${lead}/followups`, { due_at: later(60) });
  await adminApi('POST', '/assignments', { lead_ids: [lead], employee_id: b.id });
  assert.equal((await a.call('GET', '/followups?view=today')).json.meta.total + (await a.call('GET', '/followups?view=upcoming')).json.meta.total, 0);
  assert.equal((await b.call('GET', '/dashboard')).json.data.next_followups.length, 1);
  // b leaves: the lead is handed over at once to the other active telecaller, and its follow-up goes with it
  await adminApi('POST', `/employees/${b.id}/terminate`, { reason: 'Left' });
  assert.equal(String((await FollowUp.findOne({ lead }).lean()).employee), a.id);
  assert.equal((await a.call('GET', '/dashboard')).json.data.next_followups.length, 1);
});

test('a follow-up has no owner while its lead waits for someone to take the handover', async () => {
  const b = await telecaller(ALWAYS);
  const lead = await leadFor(b);
  await b.call('POST', `/leads/${lead}/followups`, { due_at: later(60) });
  await adminApi('POST', `/employees/${b.id}/terminate`, { reason: 'Left' });
  assert.equal((await FollowUp.findOne({ lead }).lean()).employee, undefined);
  assert.equal((await telecallingOf(lead)).handover, true);
});

test('converted is final until an admin reopens it', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  await a.call('POST', `/leads/${lead}/followups`, { due_at: later(60) });
  assert.equal((await a.call('POST', `/leads/${lead}/status`, { status: 'converted', note: 'Booked' })).status, 200);
  assert.equal((await FollowUp.findOne({ lead })).state, 'cancelled');
  assert.equal((await a.call('POST', `/leads/${lead}/status`, { status: 'contacted' })).status, 409);
  assert.equal((await a.call('POST', `/leads/${lead}/calls`, { disposition: 'answered' })).status, 409);
  assert.equal((await adminApi('POST', `/leads/${lead}/reopen`, {})).status, 422);
  assert.equal((await adminApi('POST', `/leads/${lead}/reopen`, { reason: 'Set by mistake' })).json.data.status, 'assigned');
});

test('the dashboard counts only this telecaller\'s work', async () => {
  const [a, b] = [await telecaller(), await telecaller()];
  const lead = await leadFor(a);
  await leadFor(a);
  await leadFor(b);
  await a.call('POST', `/leads/${lead}/calls`, { disposition: 'answered' });
  await a.call('POST', `/leads/${lead}/status`, { status: 'interested' });
  await FollowUp.create({ lead, employee: a.id, dueAt: new Date(Date.now() - 60 * 1000) });
  const { counts } = (await a.call('GET', '/dashboard')).json.data;
  assert.deepEqual(counts, { open: 2, untouched: 1, interested: 1, converted: 0, due_today: 0, overdue: 1, calls_today: 1 });
  assert.equal((await a.call('GET', '/calls')).json.meta.total, 1);
  assert.equal((await b.call('GET', '/calls')).json.meta.total, 0);
  assert.equal((await a.call('GET', '/leads?status=interested')).json.meta.total, 1);
});
