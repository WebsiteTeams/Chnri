// Performance figures and exports (docs/TELECALLING_PHASE1_AUDIT.md, section 14).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const AuditLog = require('../src/models/AuditLog');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const TelecallingAssignment = require('../src/models/TelecallingAssignment');
const { CallLog, FollowUp, Activity, StatusLog } = require('../src/models/TelecallingWork');
const { readWorkbook } = require('../src/utils/xlsx');

let base;
let adminToken;

before(async () => {
  base = await h.start();
  await CallLog.init();
  adminToken = await h.login(await h.makeUser('admin'));
});
after(() => h.stop());
beforeEach(() => Promise.all(
  [Lead, TelecallingEmployee, TelecallingAssignment, CallLog, FollowUp, Activity, StatusLog].map((m) => m.deleteMany({}))
));

let seq = 0;
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });

async function telecaller(extra = {}) {
  seq += 1;
  const user = await h.makeUser('telecaller', extra);
  const employee = await TelecallingEmployee.create({ user: user._id, employmentStatus: 'active' });
  const token = await h.login(user);
  const call = (method, url, body) => h.api(method, `/telecalling/me${url}`, { token, body });
  return { user, id: String(employee._id), token, call };
}

async function leadFor(caller, name) {
  seq += 1;
  const phone = String(8300000000 + seq);
  const r = await h.api('POST', '/leads', { body: { name: name || `Customer ${seq}`, phone, consent: true } });
  assert.equal(r.status, 201, r.text);
  const lead = await Lead.findOne({ phone });
  await adminApi('POST', '/assignments', { lead_ids: [String(lead._id)], employee_id: caller.id });
  return { id: String(lead._id), phone };
}

const ok = (r, status = 200) => { assert.equal(r.status, status, r.text); return r.json; };
const record = async (caller, lead, disposition) => ok(await caller.call('POST', `/leads/${lead.id}/calls`, { disposition }), 201);
const move = async (caller, lead, status) => ok(await caller.call('POST', `/leads/${lead.id}/status`, { status, note: 'because' }));
const performance = async (id, query = '') => ok(await adminApi('GET', `/employees/${id}/performance${query}`)).data;
const rawExport = (query, token = adminToken) => fetch(`${base}/telecalling/export${query}`, { headers: { Authorization: `Bearer ${token}` } });

test('repeated calls add to the call count but not to contacted leads', async () => {
  const caller = await telecaller();
  const [a, b, c] = [await leadFor(caller), await leadFor(caller), await leadFor(caller)];
  await record(caller, a, 'answered');
  await record(caller, a, 'interested');
  await record(caller, a, 'no-answer');
  await record(caller, b, 'busy');
  const p = await performance(caller.id);
  assert.equal(p.assigned, 3);
  assert.equal(p.contacted, 1);
  assert.equal(p.phone_verified, 0);
  assert.equal(p.not_contacted, 2);
  assert.equal(p.contact_rate, 33.3);
  assert.equal(p.calls.total, 4);
  assert.equal(p.calls.answered, 2);
  assert.equal(p.calls.unanswered, 2);
  assert.equal(p.calls.direction_unknown, 4);
  assert.equal(p.calls.outcomes.busy, 1);
  assert.equal(p.calls.average_duration, null, 'nothing timed these calls');
  assert.equal(p.statuses.assigned, 3);
  assert.ok(c.id);
  assert.equal(p.trend.length, 30);
  assert.equal(p.trend.at(-1).calls, 4);
});

test('the phone system decides whether a call it saw was answered', async () => {
  const caller = await telecaller();
  const [a, b] = [await leadFor(caller), await leadFor(caller)];
  const base_ = { employee: caller.id, source: 'superfone', direction: 'outbound' };
  await CallLog.create({ ...base_, lead: a.id, providerKey: 'k1', providerDisposition: 'ANSWER', duration: 60 });
  await CallLog.create({ ...base_, lead: a.id, providerKey: 'k2', providerDisposition: 'ANSWER', duration: 20 });
  // the telecaller says answered, Superfone says nobody picked up
  await CallLog.create({ ...base_, lead: b.id, providerKey: 'k3', providerDisposition: 'NOANSWER', duration: 0, disposition: 'answered' });
  // a click nobody has said anything about
  await CallLog.create({ ...base_, lead: b.id, open: true });
  const p = await performance(caller.id);
  assert.equal(p.contacted, 1);
  assert.equal(p.phone_verified, 1);
  assert.equal(p.calls.total, 3);
  assert.equal(p.calls.outgoing, 3);
  assert.equal(p.calls.answered, 2);
  assert.equal(p.calls.unanswered, 1);
  assert.equal(p.calls.average_duration, 40);
});

test('converted, moved-on leads and the conversion rate', async () => {
  const first = await telecaller();
  const second = await telecaller();
  const [a, b, c] = [await leadFor(first), await leadFor(first), await leadFor(first)];
  await record(first, c, 'answered');
  await move(first, a, 'converted');
  await adminApi('POST', '/assignments', { lead_ids: [c.id], employee_id: second.id });

  const p = await performance(first.id);
  assert.equal(p.assigned, 3);
  assert.equal(p.moved_on, 1);
  assert.equal(p.contacted, 1, 'the call stays credited to who made it');
  assert.equal(p.converted, 1);
  assert.equal(p.conversion_rate, 50, 'one of the two still held');
  assert.equal(p.conversions_in_period, 1);
  assert.equal((await performance(second.id)).contacted, 0);

  const team = ok(await adminApi('GET', '/overview')).data;
  assert.equal(team.in_period.assigned, 3, 'a reassigned lead is one lead');
  assert.equal(team.in_period.converted, 1);
  assert.equal(team.in_period.contacted, 1);
  assert.equal(team.now.active_telecallers, 2);
  assert.ok(b.id);

  // undone by the administrator: it is no longer a conversion
  ok(await adminApi('POST', `/leads/${a.id}/reopen`, { reason: 'marked by mistake' }));
  const after_ = await performance(first.id);
  assert.equal(after_.conversions_in_period, 0);
  assert.equal(after_.converted, 0);
});

test('each figure is filtered by its own date', async () => {
  const caller = await telecaller();
  const lead = await leadFor(caller);
  await record(caller, lead, 'answered');
  const old = new Date('2026-01-10T12:00:00+05:30');
  await TelecallingAssignment.collection.updateMany({}, { $set: { createdAt: old } });

  const recent = await performance(caller.id);
  assert.equal(recent.assigned, 0, 'assigned before the period');
  assert.equal(recent.contact_rate, null, 'no rate without leads');
  assert.equal(recent.calls.total, 1, 'but called inside it');

  const then = await performance(caller.id, '?from=2026-01-10&to=2026-01-10');
  assert.equal(then.assigned, 1);
  assert.equal(then.calls.total, 0);
  assert.equal(then.contacted, 0, 'not contacted by the end of that day');

  for (const bad of ['from=yesterday', 'from=2026-02-30&to=2026-03-01', 'from=2026-03-02&to=2026-03-01', 'from=2024-01-01&to=2026-01-01']) {
    assert.equal((await adminApi('GET', `/overview?${bad}`)).status, 400, bad);
  }
});

test('follow-ups, lead drill-down and history', async () => {
  const caller = await telecaller();
  const [a, b] = [await leadFor(caller, 'Asha'), await leadFor(caller, 'Bala')];
  const due = new Date(Date.now() + 3600000).toISOString();
  const first = ok(await caller.call('POST', `/leads/${a.id}/followups`, { due_at: due }), 201).data;
  ok(await caller.call('PATCH', `/followups/${first.id}`, { action: 'complete' }));
  ok(await caller.call('POST', `/leads/${b.id}/followups`, { due_at: due }), 201);
  await move(caller, a, 'converted');
  ok(await h.api('PUT', '/telecalling/me/activity', { token: caller.token, body: { activity_status: 'on-break' } }));

  const p = await performance(caller.id);
  assert.deepEqual(
    [p.follow_ups.upcoming, p.follow_ups.completed, p.follow_ups.overdue, p.follow_ups.conversion_rate],
    [1, 1, 0, 100]
  );
  assert.equal(p.status_history[0].status, 'on-break');

  const leads = ok(await adminApi('GET', `/employees/${caller.id}/leads?limit=1`));
  assert.equal(leads.meta.total, 2);
  assert.equal(leads.data.length, 1);
  const all = ok(await adminApi('GET', `/employees/${caller.id}/leads`)).data;
  const asha = all.find((l) => l.name === 'Asha');
  assert.equal(asha.status, 'converted');
  assert.ok(asha.converted_at && asha.assigned_at && asha.still_assigned);
  assert.ok(all.find((l) => l.name === 'Bala').next_follow_up_at);
  assert.equal(ok(await adminApi('GET', `/leads/${a.id}/followups`)).data[0].state, 'completed');
});

test('the employee table searches, filters, sorts and pages', async () => {
  const zed = await telecaller({ name: 'Zed Kumar' });
  const amy = await telecaller({ name: 'Amy Das' });
  await leadFor(zed);
  await TelecallingEmployee.updateOne({ _id: amy.id }, { employmentStatus: 'suspended' });
  const names = async (query) => ok(await adminApi('GET', `/performance${query}`)).data.map((r) => r.name);
  assert.deepEqual(await names(''), ['Amy Das', 'Zed Kumar']);
  assert.deepEqual(await names('?sort=assigned&dir=desc'), ['Zed Kumar', 'Amy Das']);
  assert.deepEqual(await names('?q=zed'), ['Zed Kumar']);
  assert.deepEqual(await names('?status=suspended'), ['Amy Das']);
  const paged = ok(await adminApi('GET', '/performance?limit=1&page=2'));
  assert.deepEqual([paged.data[0].name, paged.meta.total], ['Zed Kumar', 2]);
  assert.equal((await adminApi('GET', '/performance?sort=password')).status, 400);
});

test('a telecaller sees only their own figures; the rest is for administrators', async () => {
  const one = await telecaller();
  const two = await telecaller();
  const lead = await leadFor(two);
  await record(two, lead, 'answered');
  const mine = ok(await one.call('GET', '/performance')).data;
  assert.deepEqual([mine.id, mine.assigned, mine.calls.total], [one.id, 0, 0]);

  const agentToken = await h.login(await h.makeUser('agent'));
  const paths = ['/overview', '/performance', `/employees/${two.id}/performance`, `/employees/${two.id}/leads`,
    `/leads/${lead.id}/followups`, '/export?report=team'];
  for (const path of paths) {
    for (const token of [one.token, agentToken]) {
      assert.equal((await h.api('GET', `/telecalling${path}`, { token })).status, 403, path);
    }
    assert.equal((await h.api('GET', `/telecalling${path}`)).status, 401, path);
  }
});

test('exports: CSV and Excel, safe from formulas, and audited', async () => {
  const caller = await telecaller({ name: 'Devi' });
  const lead = await leadFor(caller, '=HYPERLINK("http://x")');
  await record(caller, lead, 'answered');
  await move(caller, lead, 'converted');
  await AuditLog.deleteMany({});

  for (const report of ['team', 'status', 'calls', 'followups', 'conversions', 'employee']) {
    for (const format of ['csv', 'xlsx']) {
      const r = await rawExport(`?report=${report}&format=${format}&employee_id=${caller.id}`);
      assert.equal(r.status, 200, `${report} ${format}`);
      assert.match(r.headers.get('content-disposition'), new RegExp(`rni-telecalling-${report}-.*\\.${format}"`));
      const body = Buffer.from(await r.arrayBuffer());
      if (format === 'xlsx') assert.ok([...readWorkbook(body).values()][0].length >= 1, report);
    }
  }
  assert.equal(await AuditLog.countDocuments({ action: 'telecalling_export' }), 12);

  const csv = await (await rawExport('?report=calls')).text();
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`), csv);
  const none = await (await rawExport('?report=calls&from=2026-01-01&to=2026-01-02')).text();
  assert.equal(none.trim().split('\r\n').length, 1, 'only the header outside the period');

  assert.equal((await rawExport('?report=passwords')).status, 400);
  assert.equal((await rawExport('?report=employee')).status, 400);
  assert.equal((await rawExport('?report=team&format=pdf')).status, 400);
});
