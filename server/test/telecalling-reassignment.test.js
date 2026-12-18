// The two queue triggers (no follow-up, rejected by a portal user), the shared
// round-robin, and passing a verified lead on.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const User = require('../src/models/User');
const Lead = require('../src/models/Lead');
const Notification = require('../src/models/Notification');
const ServiceOffering = require('../src/models/ServiceOffering');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const TelecallingAssignment = require('../src/models/TelecallingAssignment');
const { FollowUp, Activity, CallLog } = require('../src/models/TelecallingWork');
const intake = require('../src/services/telecalling/intake');

let adminToken;
let admin;
before(async () => {
  await h.start();
  await Promise.all([FollowUp.init(), CallLog.init()]);
  admin = await h.makeUser('admin');
  adminToken = await h.login(admin);
});
after(() => h.stop());
beforeEach(async () => {
  await Promise.all([Lead, TelecallingEmployee, TelecallingAssignment, FollowUp, Activity, Notification, CallLog, ServiceOffering].map((m) => m.deleteMany({})));
  await User.deleteMany({ role: { $nin: ['admin'] } });
});

const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);
const later = (minutes) => new Date(Date.now() + minutes * 60 * 1000).toISOString();
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });
const ALWAYS = { workingDays: [0, 1, 2, 3, 4, 5, 6], workStart: '00:00', workEnd: '23:59' };

async function telecaller(extra = {}) {
  const user = await h.makeUser('telecaller');
  const employee = await TelecallingEmployee.create({ user: user._id, employmentStatus: 'active', ...ALWAYS, ...extra });
  const token = await h.login(user);
  return { user, id: String(employee._id), token, call: (method, url, body) => h.api(method, `/telecalling/me${url}`, { token, body }) };
}

let seq = 0;
/** A lister's lead, written directly so its age can be chosen. */
async function oldLead(receiver, days, extra = {}) {
  seq += 1;
  const lead = await Lead.create({ receiver: receiver._id, name: `Customer ${seq}`, phone: String(8300000000 + seq), consentAt: new Date(), ...extra });
  await Lead.collection.updateOne({ _id: lead._id }, { $set: { createdAt: ago(days) } });
  return String(lead._id);
}
const full = (id) => Lead.findById(id).select('+telecalling +rejections +reassignments').lean();
const rejectAs = async (user, leadId, body = { reason_code: 'outside-area' }) => h.api('POST', `/leads/${leadId}/reject`, { token: await h.login(user), body });

test('only leads with more than 15 days of silence are taken up, once', async () => {
  await telecaller();
  const agent = await h.makeUser('agent');
  const stale = await oldLead(agent, 16);
  const fresh = await oldLead(agent, 14.9);
  const followed = await oldLead(agent, 60, { lastFollowupAt: ago(3) });
  const lapsed = await oldLead(agent, 60, { lastFollowupAt: ago(16) });
  const booked = await oldLead(agent, 60, { status: 'booked' });
  const lost = await oldLead(agent, 60, { status: 'lost' });
  const noConsent = await oldLead(agent, 60, { consentAt: null });

  assert.equal(await intake.sweepStale(), 2);
  assert.equal(await intake.sweepStale(), 0, 'nothing is processed twice');
  for (const id of [stale, lapsed]) {
    const t = (await full(id)).telecalling;
    assert.equal(t.trigger, 'STALE_NO_FOLLOWUP');
    assert.equal(t.status, 'assigned', 'assigned even with automatic assignment off');
    assert.equal(await TelecallingAssignment.countDocuments({ lead: id, trigger: 'STALE_NO_FOLLOWUP', method: 'round-robin' }), 1);
  }
  for (const id of [fresh, followed, booked, lost, noConsent]) assert.equal((await full(id)).telecalling, undefined);
});

test('every kind of portal user can reject, and the history survives', async () => {
  const caller = await telecaller();
  for (const role of ['agent', 'owner', 'builder', 'service']) {
    const user = await h.makeUser(role);
    const lead = await oldLead(user, 1, { assignedTo: user._id });
    assert.equal((await rejectAs(user, lead, {})).status, 422, 'a reason is required');
    assert.equal((await rejectAs(user, lead, { reason_code: 'other' })).status, 422, '"other" needs words');
    const r = await rejectAs(user, lead, { reason_code: 'other', note: `Not for this ${role}` });
    assert.equal(r.status, 200, r.text);

    const saved = await full(lead);
    assert.equal(saved.telecalling.trigger, 'USER_REJECTED');
    assert.equal(String(saved.telecalling.assignee), caller.id, 'in a telecaller\'s hands at once');
    assert.equal(saved.rejections[0].reason, `Other: Not for this ${role}`);
    assert.equal(String(saved.receiver), String(user._id), 'the original lead is kept');
    assert.equal((await rejectAs(user, lead)).status, 409, 'once only');

    const token = await h.login(user);
    assert.equal((await h.api('GET', '/leads/mine', { token })).json.data.length, 0);
    assert.equal((await h.api('GET', `/leads/${lead}`, { token })).status, 403);
    assert.ok(await Notification.exists({ user: caller.user._id }));

    const row = (await caller.call('GET', '/leads?status=assigned&trigger=USER_REJECTED')).json.data.find((l) => l.id === lead);
    assert.equal(row.rejection_reason, `Other: Not for this ${role}`);
    assert.deepEqual(row.original_user, { name: user.name, role });
  }
});

test('a user cannot reject someone else\'s lead, and nothing internal reaches listers', async () => {
  await telecaller();
  const [a, b] = [await h.makeUser('agent'), await h.makeUser('agent')];
  const lead = await oldLead(a, 1);
  assert.equal((await rejectAs(b, lead)).status, 404);
  await rejectAs(a, lead);
  const other = await oldLead(b, 1, { assignedTo: a._id });
  await Lead.updateOne({ _id: other }, { rejections: [{ by: b._id, role: 'agent', reason: 'SECRET' }] });
  const mine = await h.api('GET', '/leads/mine', { token: await h.login(a) });
  assert.ok(!/SECRET|rejections|telecalling/.test(mine.text), mine.text);
});

test('both triggers share one rotation; unavailable telecallers are skipped', async () => {
  const [a, b] = [await telecaller(), await telecaller()];
  await telecaller({ employmentStatus: 'inactive' });
  await telecaller({ activityStatus: 'on-break' });
  const agent = await h.makeUser('agent');
  await oldLead(agent, 20);
  await oldLead(agent, 19);
  await oldLead(agent, 18);
  await intake.sweepStale();
  await rejectAs(agent, await oldLead(agent, 1));

  const rows = await TelecallingAssignment.find().sort({ createdAt: 1, _id: 1 }).lean();
  assert.deepEqual(rows.map((r) => String(r.to)), [a.id, b.id, a.id, b.id]);
  assert.deepEqual(rows.map((r) => r.trigger), ['STALE_NO_FOLLOWUP', 'STALE_NO_FOLLOWUP', 'STALE_NO_FOLLOWUP', 'USER_REJECTED']);
});

test('rejections arriving together are each assigned exactly once', async () => {
  await telecaller();
  await telecaller();
  const agents = [];
  for (let i = 0; i < 6; i += 1) agents.push(await h.makeUser('agent'));
  const leads = [];
  for (const agent of agents) leads.push(await oldLead(agent, 1));
  const tokens = [];
  for (const u of agents) tokens.push(await h.login(u));
  const replies = await Promise.all(leads.map((id, i) => h.api('POST', `/leads/${id}/reject`, { token: tokens[i], body: { reason_code: 'unreachable' } })));
  assert.deepEqual(replies.map((r) => r.status), [200, 200, 200, 200, 200, 200]);
  for (const id of leads) assert.equal(await TelecallingAssignment.countDocuments({ lead: id }), 1);
});

test('an interested customer is passed on, and can come round again', async () => {
  const caller = await telecaller();
  const first = await h.makeUser('agent');
  const next = await h.makeUser('agent');
  const provider = await h.makeUser('service');
  const property = await h.makeProperty(first);
  const lead = await oldLead(first, 1, { property: property._id, source: 'property' });
  await rejectAs(first, lead);

  const detail = (await caller.call('GET', `/leads/${lead}`)).json.data;
  assert.deepEqual(detail.recipient_categories.map((c) => c.key), ['agent', 'owner', 'builder']);
  assert.equal((await caller.call('POST', `/leads/${lead}/followups`, { due_at: later(60), note: 'call back' })).status, 201);
  assert.equal((await full(lead)).telecalling.status, 'follow-up');

  const choose = (user_id, category = 'agent') => caller.call('POST', `/leads/${lead}/reassign`, { category, user_id });
  assert.equal((await choose(String(next._id))).status, 409, 'must be marked ready first');
  assert.equal((await caller.call('POST', `/leads/${lead}/status`, { status: 'ready-for-reassignment' })).status, 200);
  const list = (await caller.call('GET', `/leads/${lead}/recipients?category=agent`)).json.data;
  assert.deepEqual(list.map((u) => u.id), [String(next._id)], 'not the one who turned it down');
  assert.equal((await choose(String(first._id))).status, 422);
  assert.equal((await choose(String(provider._id), 'service')).status, 422, 'wrong kind of recipient');
  const [x, y] = await Promise.all([choose(String(next._id)), choose(String(next._id))]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409], 'passed on once');

  const saved = await full(lead);
  assert.equal(saved.telecalling.status, 'reassigned');
  assert.equal(saved.reassignments.length, 1);
  assert.equal(String(saved.assignedTo), String(next._id));
  assert.equal(await FollowUp.countDocuments({ lead, state: 'scheduled' }), 0);
  assert.equal(await Notification.countDocuments({ user: next._id }), 1);
  assert.equal((await h.api('GET', '/leads/mine', { token: await h.login(next) })).json.data.length, 1);
  const after = (await caller.call('GET', `/leads/${lead}`)).json.data;
  for (const type of ['enquiry', 'rejection', 'assignment', 'followup', 'status']) assert.ok(after.history.some((e) => e.type === type), type);

  assert.equal((await rejectAs(next, lead)).status, 200);
  const again = await full(lead);
  assert.equal(again.telecalling.status, 'assigned');
  assert.equal(again.rejections.length, 2);
  assert.equal(await Lead.countDocuments(), 1, 'never copied');
});

test('not interested needs a reason and is never reassigned', async () => {
  const caller = await telecaller();
  const agent = await h.makeUser('agent');
  const other = await h.makeUser('agent');
  const lead = await oldLead(agent, 20);
  await intake.sweepStale();
  assert.equal((await caller.call('POST', `/leads/${lead}/status`, { status: 'not-interested' })).status, 422);
  assert.equal((await caller.call('POST', `/leads/${lead}/status`, { status: 'not-interested', note: 'Bought elsewhere' })).status, 200);
  assert.equal((await full(lead)).telecalling.verification.result, 'not-interested');
  const body = { category: 'agent', user_id: String(other._id) };
  assert.equal((await caller.call('POST', `/leads/${lead}/reassign`, body)).status, 409);
  assert.equal((await adminApi('POST', `/leads/${lead}/reassign`, body)).status, 409);
});

test('the admin sees the whole workflow, filters it and can step in', async () => {
  const caller = await telecaller();
  const agent = await h.makeUser('agent');
  const other = await h.makeUser('agent');
  const stale = await oldLead(agent, 20);
  await intake.sweepStale();
  const rejected = await oldLead(agent, 1);
  await rejectAs(agent, rejected);
  await rejectAs(agent, await oldLead(agent, 1, { consentAt: null }));

  const { workflow } = (await adminApi('GET', '/overview')).json.data;
  assert.equal(workflow.received, 2);
  assert.equal(workflow.stale, 1);
  assert.equal(workflow.rejected, 1);
  assert.equal(workflow.rejected_not_queued, 1);

  const search = async (query) => (await adminApi('GET', `/leads?${query}`)).json.data.map((l) => l.id);
  assert.deepEqual(await search('trigger=STALE_NO_FOLLOWUP'), [stale]);
  assert.deepEqual(await search(`q=LD-${rejected.slice(-6).toUpperCase()}`), [rejected]);
  assert.equal((await search(`from=2000-01-01&to=2000-01-02`)).length, 0);

  const view = (await adminApi('GET', `/leads/${rejected}/timeline`)).json.data;
  assert.ok(view.history.some((e) => e.type === 'rejection'));
  assert.equal((await adminApi('POST', `/leads/${rejected}/reassign`, { category: 'agent', user_id: String(other._id) })).status, 200);
  assert.equal((await adminApi('GET', '/overview')).json.data.workflow.reassigned, 1);
  assert.equal((await caller.call('GET', '/leads')).status, 200);
  assert.equal((await h.api('GET', `/telecalling/leads/${rejected}/timeline`, { token: caller.token })).status, 403);
});
