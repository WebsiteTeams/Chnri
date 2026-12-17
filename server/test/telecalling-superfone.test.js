// Click-to-call and Superfone's event notifications, against a local stand-in.
// Payloads use the field names in Superfone's payload reference.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const h = require('./helpers');
const Lead = require('../src/models/Lead');
const AuditLog = require('../src/models/AuditLog');
const TelecallingEmployee = require('../src/models/TelecallingEmployee');
const CallEvent = require('../src/models/TelecallingCallEvent');
const { CallLog, Activity } = require('../src/models/TelecallingWork');
const events = require('../src/services/telecalling/events');
const calls = require('../src/services/telecalling/calls');

const SECRET = 'test-webhook-secret-0123456789abcdef';
const KEY = 'test-api-key-not-real';
let adminToken;
let mock;
let requests = [];
/** What the stand-in answers next. */
let reply;

const ok = (data) => ({ status: 200, body: { data, message: 'success' } });
let uuidSeq = 0;
const triggered = () => { uuidSeq += 1; return ok({ notificationID: uuidSeq, sentSuccess: true, request_uuid: `c2c_req_${uuidSeq}` }); };

before(async () => {
  await h.start();
  await Promise.all([CallLog.init(), CallEvent.init()]);
  mock = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://mock');
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), key: req.headers['x-api-key'] });
    const r = reply(url);
    res.writeHead(r.status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(r.body));
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  process.env.SUPERFONE_BASE_URL = `http://127.0.0.1:${mock.address().port}/superfone`;
  adminToken = await h.login(await h.makeUser('admin'));
});
after(async () => { await new Promise((resolve) => mock.close(resolve)); await h.stop(); });
beforeEach(async () => {
  await Promise.all([Lead, TelecallingEmployee, CallLog, CallEvent, Activity].map((m) => m.deleteMany({})));
  process.env.SUPERFONE_API_KEY = KEY;
  process.env.SUPERFONE_WEBHOOK_SECRET = SECRET;
  requests = [];
  reply = triggered;
});

let seq = 0;
const adminApi = (method, url, body) => h.api(method, `/telecalling${url}`, { token: adminToken, body });

async function telecaller(extra = {}) {
  seq += 1;
  const user = await h.makeUser('telecaller');
  const superfonePhone = String(9100000000 + seq);
  const employee = await TelecallingEmployee.create({ user: user._id, employmentStatus: 'active', superfonePhone, ...extra });
  const token = await h.login(user);
  const call = (method, url, body) => h.api(method, `/telecalling/me${url}`, { token, body });
  return { user, id: String(employee._id), token, call, superfonePhone };
}

async function leadFor(caller) {
  seq += 1;
  const phone = String(8300000000 + seq);
  const r = await h.api('POST', '/leads', { body: { name: `Customer ${seq}`, phone, consent: true } });
  assert.equal(r.status, 201, r.text);
  const lead = await Lead.findOne({ phone });
  await adminApi('POST', '/assignments', { lead_ids: [String(lead._id)], employee_id: caller.id });
  return { id: String(lead._id), phone };
}

let cdrSeq = 0;
function callEvent(caller, lead, extra = {}) {
  cdrSeq += 1;
  const start = new Date();
  return {
    event: 'ALL_CALLS',
    superfone_number: '+919400000000',
    organization_name: 'RNI',
    cdr_phone: `+91${lead.phone}`,
    cdr_id: cdrSeq,
    cdr_uuid: `cdr-${cdrSeq}`,
    cdr_request_uuid: null,
    cdr_disposition: 'ANSWER',
    cdr_duration: 42,
    cdr_call_type: 'OUTBOUND',
    cdr_start: start.toISOString(),
    cdr_answer: new Date(start.getTime() + 5000).toISOString(),
    cdr_end: new Date(start.getTime() + 47000).toISOString(),
    staff_phone: caller ? `+91${caller.superfonePhone}` : null,
    ...extra,
  };
}

const send = (body, headers = { Authorization: `Bearer ${SECRET}` }) => h.api('POST', '/webhooks/superfone', { body, headers });
/** Sends a notification and waits until it has been processed. */
async function deliver(body) {
  const r = await send(body);
  assert.equal(r.status, 200, r.text);
  for (let i = 0; i < 200; i += 1) {
    if (!await CallEvent.exists({ state: { $in: ['received', 'processing'] } })) return r.json;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('the event was not processed');
}
const telecallingOf = async (id) => (await Lead.findById(id).select('+telecalling').lean()).telecalling;
const employeeOf = (caller) => TelecallingEmployee.findById(caller.id).lean();

test('click-to-call sends the documented request and records an unconfirmed call', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  const r = await a.call('POST', `/leads/${lead.id}/dial`);
  assert.equal(r.status, 202, r.text);
  assert.deepEqual(requests, [{
    path: '/superfone/api/customer/click-2-call',
    query: { customer_number: `+91${lead.phone}`, user_number: `+91${a.superfonePhone}`, call_action: 'START' },
    key: KEY,
  }]);
  assert.equal(r.json.data.confirmed, false);
  assert.equal(r.json.data.answered, null);
  assert.ok(!r.text.includes(KEY));
  assert.equal((await employeeOf(a)).activityStatus, 'on-call');
  assert.equal((await a.call('GET', '/dashboard')).json.data.counts.calls_today, 0, 'a click alone is not a call');
  assert.equal((await a.call('POST', `/leads/${lead.id}/dial`)).status, 409, 'one call at a time');
  assert.equal(requests.length, 1);
});

test('who may dial: only the assigned telecaller, with a number, while the lead is open', async () => {
  const [a, b, unmapped] = [await telecaller(), await telecaller(), await telecaller({ superfonePhone: undefined })];
  const lead = await leadFor(a);
  assert.equal((await b.call('POST', `/leads/${lead.id}/dial`)).status, 404);
  assert.equal((await h.api('POST', `/telecalling/me/leads/${lead.id}/dial`, { token: adminToken })).status, 403);
  assert.equal((await unmapped.call('POST', `/leads/${(await leadFor(unmapped)).id}/dial`)).status, 422);
  await a.call('POST', `/leads/${lead.id}/status`, { status: 'lost', note: 'gone' });
  assert.equal((await a.call('POST', `/leads/${lead.id}/dial`)).status, 409);
  process.env.SUPERFONE_API_KEY = '';
  const open = await leadFor(a);
  assert.equal((await a.call('POST', `/leads/${open.id}/dial`)).status, 503);
  assert.equal((await a.call('GET', `/leads/${open.id}`)).json.data.calling_available, false);
  assert.equal(requests.length, 0);
});

test('a refused request leaves no call behind and shows no provider detail', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  reply = () => ({ status: 401, body: { message: 'Unauthorized' } });
  const r = await a.call('POST', `/leads/${lead.id}/dial`);
  assert.equal(r.status, 503);
  assert.ok(!r.text.includes(KEY));
  reply = () => ({ status: 404, body: { message: 'User not found' } });
  assert.equal((await a.call('POST', `/leads/${lead.id}/dial`)).status, 422);
  reply = () => ok({ notificationID: 1, sentSuccess: false });
  assert.equal((await a.call('POST', `/leads/${lead.id}/dial`)).status, 502);
  assert.equal(await CallLog.countDocuments(), 0);
  assert.equal((await employeeOf(a)).activityStatus, 'offline');
});

test('if Superfone may have acted, the attempt is kept as unconfirmed', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  reply = () => ({ status: 500, body: { message: 'Internal server error' } });
  assert.equal((await a.call('POST', `/leads/${lead.id}/dial`)).status, 502);
  assert.equal(await CallLog.countDocuments({ providerKey: null }), 1);
});

test('the webhook refuses anyone without the secret, and is off until one is set', async () => {
  const body = callEvent(null, { phone: '8399999999' });
  assert.equal((await send(body, {})).status, 401);
  assert.equal((await send(body, { Authorization: 'Bearer wrong' })).status, 401);
  assert.equal((await h.api('POST', '/webhooks/superfone', { body, token: adminToken })).status, 401);
  assert.equal((await send({ nothing: true })).status, 400);
  process.env.SUPERFONE_WEBHOOK_SECRET = '';
  assert.equal((await send(body, { Authorization: 'Bearer ' })).status, 503);
  assert.equal(await CallEvent.countDocuments(), 0);
});

test('the result of a click completes that call; repeats change nothing', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  await a.call('POST', `/leads/${lead.id}/dial`);
  const body = callEvent(a, lead); // no request reference, as for some calls
  await deliver(body);
  assert.equal((await deliver(body)).duplicate, true);
  await deliver({ ...body, event: 'MISSED_CALL' }); // a second event type for the same call
  const rows = await CallLog.find().lean();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].providerKey, body.cdr_uuid);
  assert.equal(rows[0].duration, 42);
  assert.equal(String(rows[0].lead), lead.id);
  assert.ok((await telecallingOf(lead.id)).lastContactedAt);
  assert.equal((await employeeOf(a)).activityStatus, 'available');
  assert.equal(await Activity.countDocuments({ lead: lead.id, text: /^Superfone:/ }), 1);
  assert.equal((await a.call('GET', '/dashboard')).json.data.counts.calls_today, 1);
});

test('what the telecaller records joins the same call, whichever comes first', async () => {
  const a = await telecaller();
  const first = await leadFor(a);
  await a.call('POST', `/leads/${first.id}/dial`);
  await a.call('POST', `/leads/${first.id}/calls`, { disposition: 'interested', note: 'before the event' });
  await deliver(callEvent(a, first));
  const second = await leadFor(a);
  await a.call('POST', `/leads/${second.id}/calls`, { disposition: 'busy' }); // dialled by hand
  await deliver(callEvent(a, second, { cdr_disposition: 'BUSY', cdr_duration: 0 }));
  const third = await leadFor(a);
  await deliver(callEvent(a, third));
  await a.call('POST', `/leads/${third.id}/calls`, { disposition: 'answered' });
  for (const lead of [first, second, third]) {
    const rows = await CallLog.find({ lead: lead.id }).lean();
    assert.equal(rows.length, 1);
    assert.ok(rows[0].providerKey && rows[0].disposition);
  }
  assert.equal((await telecallingOf(second.id)).lastContactedAt, undefined);
});

test('a recording event does not overwrite the result, in either order, and its link is not exposed', async () => {
  const a = await telecaller();
  for (const recordingFirst of [false, true]) {
    const lead = await leadFor(a);
    const done = callEvent(a, lead);
    const link = `https://recordings.example/${done.cdr_uuid}?signature=SECRET-LINK`;
    const recording = {
      ...done, event: 'CDR_RECORDING_AVAILABLE', cdr_disposition: 'ACTIVE', cdr_duration: 0, cdr_end: null,
      cdr_recording_url: link, cdr_recording_url_expires_at: new Date(Date.now() + 3600e3).toISOString(),
      cdr_recording_status: 'OK', cdr_recording_expire_at: new Date(Date.now() + 30 * 86400e3).toISOString(),
    };
    for (const body of recordingFirst ? [recording, done] : [done, recording]) await deliver(body);
    const row = await CallLog.findOne({ lead: lead.id }).lean();
    assert.equal(row.providerDisposition, 'ANSWER');
    assert.equal(row.duration, 42);
    assert.equal(row.recordingUrl, undefined, 'hidden from ordinary reads');
    for (const text of [
      (await a.call('GET', `/leads/${lead.id}`)).text,
      (await a.call('GET', '/calls')).text,
      (await adminApi('GET', `/leads/${lead.id}/calls`)).text,
      JSON.stringify(await CallEvent.find().select('+recordingUrl').lean()),
    ]) assert.ok(!text.includes('SECRET-LINK'));

    assert.equal((await h.api('POST', `/telecalling/calls/${row._id}/recording`, { token: a.token })).status, 403);
    const got = await adminApi('POST', `/calls/${row._id}/recording`);
    assert.equal(got.status, 200, got.text);
    assert.equal(got.json.data.url, link);
    assert.ok(await AuditLog.exists({ action: 'telecalling_recording_access', reason: new RegExp(String(row._id)) }));
  }
  assert.equal(requests.length, 0);
});

test('an expired link is asked for again; a deleted recording is not', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  const row = await CallLog.create({ lead: lead.id, employee: a.id, source: 'superfone', providerKey: 'old-1', requestUuid: 'c2c_req_old', duration: 5 });
  reply = () => ok({ recording_status: 'OK', recording_url: 'https://recordings.example/fresh', recording_url_expires_at: new Date(Date.now() + 60e3).toISOString() });
  const r = await adminApi('POST', `/calls/${row._id}/recording`);
  assert.equal(r.json.data.url, 'https://recordings.example/fresh');
  assert.equal(requests[0].path, '/superfone/api/call-info/c2c_req_old');
  reply = () => ({ status: 404, body: { message: 'Call not found for the given request_uuid.' } });
  assert.equal((await adminApi('POST', `/calls/${row._id}/recording`)).status, 404);
  await CallLog.updateOne({ _id: row._id }, { recordingDeletesAt: new Date(Date.now() - 1000) });
  requests = [];
  assert.equal((await adminApi('POST', `/calls/${row._id}/recording`)).status, 404);
  assert.equal(requests.length, 0);
});

test('calls that match no lead are kept for the admin; no enquiry is made up', async () => {
  const a = await telecaller();
  const before = await Lead.countDocuments();
  await deliver(callEvent(null, { phone: '8388888888' }, { event: 'MISSED_CALL', cdr_call_type: 'INBOUND', cdr_disposition: 'NOANSWER', cdr_duration: 0 }));
  const r = await adminApi('GET', '/calls/unmatched');
  assert.equal(r.json.meta.total, 1);
  assert.equal(r.json.data[0].customer_phone, '8388888888');
  assert.equal(r.json.data[0].answered, false);
  assert.equal(await Lead.countDocuments(), before);
  assert.equal((await a.call('GET', '/calls')).json.meta.total, 0);
  assert.equal((await h.api('GET', '/telecalling/calls/unmatched', { token: a.token })).status, 403);
});

test('an incoming call from a known customer is linked to their lead', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  await deliver(callEvent(a, lead, { cdr_call_type: 'INBOUND' }));
  const row = await CallLog.findOne().lean();
  assert.equal(String(row.lead), lead.id);
  assert.equal(row.direction, 'inbound');
});

test('events that are not about calls are noted without keeping their contents', async () => {
  await deliver({ event: 'CUSTOMER_CREATE', superfone_number: '+919400000000', contact_first_name: 'PRIVATE-NAME', cdr_phone: null });
  const row = await CallEvent.findOne().lean();
  assert.equal(row.state, 'ignored');
  assert.ok(!JSON.stringify(row).includes('PRIVATE-NAME'));
});

test('a failing event is retried, then set aside, and the admin can try it again', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  const body = callEvent(a, lead, { cdr_uuid: null, cdr_id: null });
  await deliver(body);
  let row = await CallEvent.findOne().lean();
  assert.equal(row.state, 'failed');
  let when = Date.now();
  for (let i = 1; i < events.MAX_ATTEMPTS; i += 1) {
    when += 3600e3;
    await events.processDue(new Date(when));
  }
  row = await CallEvent.findOne().lean();
  assert.equal(row.state, 'dead');
  assert.equal(row.attempts, events.MAX_ATTEMPTS);
  const listed = await adminApi('GET', '/call-events?state=dead');
  assert.equal(listed.json.meta.total, 1);
  assert.ok(!listed.text.includes(lead.phone));
  await CallEvent.updateOne({ _id: row._id }, { 'payload.cdr_uuid': 'repaired-1' });
  assert.equal((await adminApi('POST', `/call-events/${row._id}/retry`)).json.data.state, 'processed');
  assert.equal(await CallLog.countDocuments(), 1);
});

test('events processed together make one record per call', async () => {
  const a = await telecaller();
  const lead = await leadFor(a);
  const body = callEvent(a, lead);
  await Promise.all([send(body), send({ ...body, event: 'MISSED_CALL' }), send(body)]);
  for (let i = 0; i < 200 && await CallEvent.exists({ state: { $in: ['received', 'processing'] } }); i += 1) await new Promise((r) => setTimeout(r, 10));
  await events.processDue(new Date(Date.now() + 3600e3));
  assert.equal(await CallLog.countDocuments(), 1);
  assert.equal(await Activity.countDocuments({ text: /^Superfone:/ }), 1);
});

test('"on call" is cleared if no result ever arrives', async () => {
  const a = await telecaller();
  await a.call('POST', `/leads/${(await leadFor(a)).id}/dial`);
  await calls.clearStaleOnCall();
  assert.equal((await employeeOf(a)).activityStatus, 'on-call');
  await calls.clearStaleOnCall(new Date(Date.now() + 16 * 60e3));
  assert.equal((await employeeOf(a)).activityStatus, 'available');
});
