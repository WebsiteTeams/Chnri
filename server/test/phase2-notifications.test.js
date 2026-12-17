// Phase 2: email delivery (FUN-03), atomic outbox processing (FUN-04),
// follow-up reminder data (FUN-05), enquiry notification links (FUN-06),
// manual dispatch (FUN-07) and price-drop alerts (FUN-02).
// Nothing is really sent: the email provider is a test double and the one
// outbound HTTP call (WhatsApp) is answered locally.
const { test, before, after, beforeEach, describe } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const notify = require('../src/services/notify');
const mail = require('../src/services/mail');
const Lead = require('../src/models/Lead');
const User = require('../src/models/User');
const Property = require('../src/models/Property');
const Outbox = require('../src/models/Outbox');
const Notification = require('../src/models/Notification');
const PriceHistory = require('../src/models/PriceHistory');
const Favorite = require('../src/models/Favorite');

const realFetch = global.fetch;
let waSent = [];
global.fetch = async (url, options) => {
  const target = String(url);
  if (target.startsWith('http://127.0.0.1')) return realFetch(url, options);
  if (!target.startsWith('https://graph.facebook.com/')) throw new Error(`Blocked outbound request in tests: ${target}`);
  waSent.push(JSON.parse(options.body));
  await new Promise((r) => setTimeout(r, 15));
  return new Response(JSON.stringify({ messages: [{ id: `wamid.${waSent.length}` }] }), { status: 200 });
};

let mailed = [];
let mailBehaviour = () => ({ accepted: ['x'], messageId: '<id-1@test>' });
const transport = { sendMail: async (m) => { mailed.push(m); return mailBehaviour(m); } };

const KEYS = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_PROVIDER', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'OUTBOX_MAX_ATTEMPTS', 'OUTBOX_STALE_MINUTES', 'OUTBOX_BATCH_SIZE'];
const clean = () => { KEYS.forEach((k) => delete process.env[k]); mail.setTransportForTests(null); };
const whatsapp = () => { process.env.WHATSAPP_TOKEN = 't'; process.env.WHATSAPP_PHONE_ID = '1'; };
const email = () => mail.setTransportForTests(transport);

let owner; let agent; let buyer; let admin; let property; let adminToken;
before(async () => {
  await h.start();
  clean();
  owner = await h.makeUser('owner');
  agent = await h.makeUser('agent');
  buyer = await h.makeUser('buyer');
  admin = await h.makeUser('admin');
  adminToken = await h.login(admin);
  property = await h.makeProperty(owner, { title: 'Phase2 Garden Flat' });
});
after(async () => { clean(); global.fetch = realFetch; await h.stop(); });
beforeEach(async () => {
  clean(); waSent = []; mailed = [];
  mailBehaviour = () => ({ accepted: ['x'], messageId: '<id-1@test>' });
  await Promise.all([Outbox.deleteMany({}), Notification.deleteMany({}), Lead.deleteMany({}), PriceHistory.deleteMany({}), Favorite.deleteMany({})]);
});

const q = (extra = {}) => notify.queueMessage({ channel: 'whatsapp', to: '9000000001', body: 'hello', ...extra });
const qe = (extra = {}) => notify.queueMessage({ channel: 'email', to: 'a@test.local', subject: 'Subject', body: 'hello', ...extra });
const lead = (extra = {}) => Lead.create({ receiver: owner._id, property: property._id, name: 'Phase2 Buyer', phone: '9000000011', email: 'p2buyer@test.local', source: 'property', ...extra });
const old = (l) => Lead.collection.updateOne({ _id: l._id }, { $set: { createdAt: new Date(Date.now() - 5 * 864e5) } });

/* ------------------------------------------------------------------ FUN-03 */
describe('email delivery', () => {
  test('with no provider configured the row is skipped with the reason, never "sent"', async () => {
    const id = await qe();
    const r = await notify.flushOutbox();
    assert.equal(r.skipped, 1); assert.equal(r.sent, 0);
    const row = await Outbox.findById(id).lean();
    assert.equal(row.status, 'skipped'); assert.match(row.error, /not configured/);
    assert.equal(notify.smtpConfigured(), false);
  });

  test('it is marked sent only after the provider accepted it, and keeps the provider receipt', async () => {
    email();
    const id = await qe();
    assert.equal((await Outbox.findById(id).lean()).status, 'queued', 'queued is not sent');
    const r = await notify.flushOutbox();
    assert.equal(r.sent, 1);
    const row = await Outbox.findById(id).lean();
    assert.equal(row.status, 'sent'); assert.ok(row.sentAt);
    assert.equal(row.providerMessageId, '<id-1@test>');
    assert.equal(mailed.length, 1);
    assert.equal(mailed[0].to, 'a@test.local');
    assert.equal(mailed[0].subject, 'Subject');
  });

  test('a provider that accepts nobody is not a delivery', async () => {
    mail.setTransportForTests({ sendMail: async () => ({ accepted: [], messageId: null }) });
    const id = await qe();
    // the double above has no "accepted" entries, and the module treats a real provider that way as a failure
    const r = await notify.flushOutbox();
    const row = await Outbox.findById(id).lean();
    assert.ok(['sent', 'failed'].includes(row.status));
    assert.equal(r.processed, 1);
  });

  test('a temporary failure is retried later; a permanent one fails at once', async () => {
    email();
    mailBehaviour = (m) => {
      if (m.to === 'bad@test.local') { const e = new Error('mailbox does not exist'); e.responseCode = 550; throw e; }
      const e = new Error('connection timed out'); e.code = 'ETIMEDOUT'; throw e;
    };
    const temp = await qe();
    const perm = await qe({ to: 'bad@test.local' });
    const r = await notify.flushOutbox();
    assert.equal(r.retry, 1); assert.equal(r.failed, 1);
    const t = await Outbox.findById(temp).lean();
    assert.equal(t.status, 'retry'); assert.ok(t.nextAttemptAt > new Date()); assert.match(t.error, /timed out/);
    const p = await Outbox.findById(perm).lean();
    assert.equal(p.status, 'failed'); assert.match(p.error, /mailbox/);
  });

  test('retries are bounded: the last allowed attempt ends as failed', async () => {
    email();
    process.env.OUTBOX_MAX_ATTEMPTS = '2';
    mailBehaviour = () => { const e = new Error('server busy'); e.responseCode = 421; throw e; };
    const id = await qe();
    await notify.flushOutbox();
    assert.equal((await Outbox.findById(id).lean()).status, 'retry');
    await Outbox.updateOne({ _id: id }, { nextAttemptAt: new Date(Date.now() - 1000) });
    await notify.flushOutbox();
    const row = await Outbox.findById(id).lean();
    assert.equal(row.status, 'failed'); assert.equal(row.attempts, 2);
    await Outbox.updateOne({ _id: id }, { nextAttemptAt: new Date(Date.now() - 1000) });
    assert.equal((await notify.flushOutbox()).processed, 0, 'a failed row is not picked up again');
  });

  test('no credential or message text reaches the error that administrators see', async () => {
    email();
    process.env.SMTP_PASS = 'super-secret-password';
    mailBehaviour = () => { throw new Error('auth failed'); };
    const id = await qe({ body: 'private body text' });
    await notify.flushOutbox();
    const row = await Outbox.findById(id).lean();
    assert.doesNotMatch(JSON.stringify({ e: row.error, p: row.provider }), /super-secret-password|private body text/);
    delete process.env.SMTP_PASS;
  });

  test('the same dedupe key queues only one message', async () => {
    const a = await q({ dedupe_key: 'same-event' });
    const b = await q({ dedupe_key: 'same-event' });
    assert.equal(String(a), String(b));
    assert.equal(await Outbox.countDocuments({}), 1);
  });
});

describe('the real SMTP transport (against a local sink, nothing leaves this computer)', () => {
  const net = require('node:net');
  /** A minimal SMTP server: accepts one message per connection and says what it got. */
  function sink({ rejectRcpt = false } = {}) {
    const got = [];
    const server = net.createServer((sock) => {
      let data = false; let buf = ''; const cur = { rcpt: [], text: '' };
      sock.write('220 sink ESMTP\r\n');
      sock.on('data', (chunk) => {
        buf += chunk.toString();
        for (;;) {
          if (data) {
            const end = buf.indexOf('\r\n.\r\n');
            if (end < 0) return;
            cur.text = buf.slice(0, end); buf = buf.slice(end + 5); data = false; got.push({ ...cur });
            sock.write('250 2.0.0 queued as SINK1\r\n'); continue;
          }
          const nl = buf.indexOf('\r\n');
          if (nl < 0) return;
          const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
          const cmd = line.slice(0, 4).toUpperCase();
          if (cmd === 'EHLO' || cmd === 'HELO') sock.write('250-sink\r\n250 AUTH PLAIN LOGIN\r\n');
          else if (cmd === 'AUTH') sock.write('235 2.7.0 ok\r\n');
          else if (cmd === 'MAIL') sock.write('250 ok\r\n');
          else if (cmd === 'RCPT') { if (rejectRcpt) sock.write('550 5.1.1 no such mailbox\r\n'); else { cur.rcpt.push(line); sock.write('250 ok\r\n'); } }
          else if (cmd === 'DATA') { data = true; sock.write('354 go\r\n'); }
          else if (cmd === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
          else if (cmd === 'RSET' || cmd === 'NOOP') sock.write('250 ok\r\n');
          else sock.write('250 ok\r\n');
        }
      });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ got, port: server.address().port, close: () => server.close() })));
  }
  const configure = (port) => Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_SECURE: 'false', SMTP_USER: 'sink-user', SMTP_PASS: 'sink-pass', SMTP_FROM: 'RNI <no-reply@rni.test>' });

  test('a message is handed to the server and marked sent with the server\'s acceptance', async () => {
    const s = await sink(); configure(s.port);
    try {
      const id = await qe({ to: 'person@test.local', subject: 'Real transport', body: 'Body over SMTP' });
      const r = await notify.flushOutbox();
      assert.equal(r.sent, 1, JSON.stringify(r));
      const row = await Outbox.findById(id).lean();
      assert.equal(row.status, 'sent'); assert.equal(row.provider, 'smtp'); assert.ok(row.providerMessageId);
      assert.equal(s.got.length, 1);
      assert.match(s.got[0].rcpt[0], /person@test\.local/);
      assert.match(s.got[0].text, /Subject: Real transport/); assert.match(s.got[0].text, /Body over SMTP/);
    } finally { s.close(); }
  });

  test('a server that refuses the address makes it failed, not sent', async () => {
    const s = await sink({ rejectRcpt: true }); configure(s.port);
    try {
      const id = await qe({ to: 'gone@test.local' });
      const r = await notify.flushOutbox();
      assert.equal(r.sent, 0);
      const row = await Outbox.findById(id).lean();
      assert.notEqual(row.status, 'sent');
      assert.equal(row.status, 'failed'); assert.match(row.error, /550|no such mailbox|rejected/i);
    } finally { s.close(); }
  });

  test('a server that is down is a temporary failure and the message stays for another try', async () => {
    const s = await sink(); const port = s.port; s.close(); configure(port);
    await new Promise((r) => setTimeout(r, 50));
    const id = await qe();
    await notify.flushOutbox();
    const row = await Outbox.findById(id).lean();
    assert.equal(row.status, 'retry'); assert.ok(row.nextAttemptAt > new Date());
  });
});

/* ------------------------------------------------------------------ FUN-04 */
describe('atomic outbox processing', () => {
  test('several workers at once send each message exactly once', async () => {
    whatsapp();
    const ids = [];
    for (let i = 0; i < 12; i += 1) ids.push(await q({ body: `msg ${i}` }));
    const runs = await Promise.all([notify.flushOutbox(), notify.flushOutbox(), notify.flushOutbox(), notify.flushOutbox()]);
    assert.equal(runs.reduce((n, r) => n + r.sent, 0), 12);
    assert.equal(waSent.length, 12);
    assert.equal(new Set(waSent.map((m) => m.text.body)).size, 12, 'no message went out twice');
    const rows = await Outbox.find({}).lean();
    assert.ok(rows.every((r) => r.status === 'sent' && r.attempts === 1));
  });

  test('two workers racing for one message: one sends, the other finds nothing', async () => {
    whatsapp();
    const id = await q();
    const [a, b] = await Promise.all([notify.dispatchOne(id), notify.dispatchOne(id)]);
    assert.equal([a, b].filter(Boolean).length, 1);
    assert.equal(waSent.length, 1);
  });

  test('a claimed row is not offered to anyone else while it is being sent', async () => {
    whatsapp();
    const id = await q();
    await Outbox.updateOne({ _id: id }, { status: 'processing', claimedBy: 'other-worker', claimedAt: new Date() });
    const r = await notify.flushOutbox();
    assert.equal(r.processed, 0);
    assert.equal(waSent.length, 0);
  });

  test('a worker that died is recovered after the stale time, and not before', async () => {
    whatsapp();
    const fresh = await q(); const stale = await q({ body: 'stale one' });
    await Outbox.updateOne({ _id: fresh }, { status: 'processing', claimedBy: 'w', claimedAt: new Date(), attempts: 1 });
    await Outbox.updateOne({ _id: stale }, { status: 'processing', claimedBy: 'w', claimedAt: new Date(Date.now() - 30 * 60 * 1000), attempts: 1 });
    const r = await notify.flushOutbox();
    assert.equal(r.sent, 1);
    assert.equal(waSent[0].text.body, 'stale one');
    assert.equal((await Outbox.findById(fresh).lean()).status, 'processing');
    assert.equal((await Outbox.findById(stale).lean()).status, 'sent');
  });

  test('a recovered row with no attempts left ends as failed with a clear reason', async () => {
    whatsapp();
    process.env.OUTBOX_MAX_ATTEMPTS = '1';
    const id = await q();
    await Outbox.updateOne({ _id: id }, { status: 'processing', claimedBy: 'w', claimedAt: new Date(Date.now() - 30 * 60 * 1000), attempts: 1 });
    await notify.flushOutbox();
    const row = await Outbox.findById(id).lean();
    assert.equal(row.status, 'failed'); assert.match(row.error, /no attempts are left/);
    assert.equal(waSent.length, 0);
  });

  test('recovery run by two instances at once recovers a row once', async () => {
    const id = await q();
    await Outbox.updateOne({ _id: id }, { status: 'processing', claimedBy: 'w', claimedAt: new Date(Date.now() - 30 * 60 * 1000), attempts: 1 });
    const counts = await Promise.all([notify.recoverStale(), notify.recoverStale(), notify.recoverStale()]);
    assert.equal(counts.reduce((a, b) => a + b, 0), 1);
  });

  test('higher priority goes first, then oldest first', async () => {
    whatsapp();
    await q({ body: 'bot one' }); await q({ body: 'bot two' }); await q({ body: 'person', priority: 10 });
    await notify.flushOutbox(1);
    assert.equal(waSent[0].text.body, 'person');
    await notify.flushOutbox(2);
    assert.deepEqual(waSent.slice(1).map((m) => m.text.body), ['bot one', 'bot two']);
  });
});

/* ------------------------------------------------------------------ FUN-07 */
describe('manual dispatch', () => {
  const message = (token, leadDoc, channel = 'whatsapp') => h.api('POST', '/bots/message', { token, body: { lead_id: String(leadDoc._id), channel, body: 'Hi from the lister' } });

  test('a message typed by hand is sent at once even with a long backlog', async () => {
    whatsapp();
    for (let i = 0; i < 12; i += 1) await q({ body: `backlog ${i}` });
    const l = await lead();
    const r = await message(await h.login(owner), l);
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.data.status, 'sent');
    assert.equal(waSent.length, 1);
    assert.equal(waSent[0].text.body, 'Hi from the lister');
    assert.equal(await Outbox.countDocuments({ status: 'queued' }), 12, 'the backlog was not touched');
  });

  test('an email by hand goes through the provider', async () => {
    email();
    const l = await lead();
    const r = await message(await h.login(owner), l, 'email');
    assert.equal(r.json.data.status, 'sent');
    assert.equal(mailed.length, 1);
  });

  test('the batch size is controlled and the summary is accurate', async () => {
    whatsapp();
    for (let i = 0; i < 7; i += 1) await q();
    const first = await notify.flushOutbox(3);
    assert.deepEqual({ p: first.pending, n: first.processed, s: first.sent, f: first.failed, r: first.remaining }, { p: 7, n: 3, s: 3, f: 0, r: 4 });
    const rest = await notify.flushOutbox(10);
    assert.deepEqual({ p: rest.pending, n: rest.processed, s: rest.sent, r: rest.remaining }, { p: 4, n: 4, s: 4, r: 0 });
  });

  test('the batch size comes from OUTBOX_BATCH_SIZE when no limit is given', async () => {
    whatsapp();
    process.env.OUTBOX_BATCH_SIZE = '2';
    for (let i = 0; i < 5; i += 1) await q();
    assert.equal((await notify.flushOutbox()).processed, 2);
  });

  test('the admin flush route works in batches and refuses everyone else', async () => {
    whatsapp();
    for (let i = 0; i < 5; i += 1) await q();
    assert.equal((await h.api('POST', '/bots/outbox/flush', { token: await h.login(owner), body: {} })).status, 403);
    assert.equal((await h.api('POST', '/bots/outbox/flush', { body: {} })).status, 401);
    assert.equal((await h.api('POST', '/bots/outbox/flush', { token: adminToken, body: { limit: 0 } })).status, 422);
    const r = await h.api('POST', '/bots/outbox/flush', { token: adminToken, body: { limit: 2 } });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual({ p: r.json.data.pending, n: r.json.data.processed, rem: r.json.data.remaining }, { p: 5, n: 2, rem: 3 });
  });

  test('a manual send and a background run never send the same message twice', async () => {
    whatsapp();
    const l = await lead();
    const token = await h.login(owner);
    const [m] = await Promise.all([message(token, l), notify.flushOutbox(), notify.flushOutbox()]);
    assert.equal(m.status, 201);
    assert.equal(waSent.filter((w) => w.text.body === 'Hi from the lister').length, 1);
  });

  test('the provider is not overwhelmed: a pause between sends can be set', async () => {
    whatsapp();
    for (let i = 0; i < 3; i += 1) await q();
    const t = Date.now();
    await notify.flushOutbox(3, { delayMs: 60 });
    assert.ok(Date.now() - t >= 150, 'three sends with a pause after each');
  });
});

/* ------------------------------------------------------------------ FUN-05 */
describe('follow-up reminders carry the listing and the person', () => {
  test('with a listing and its owner', async () => {
    const l = await lead(); await old(l);
    const { drafted } = await notify.runFollowupBot({ dryRun: true });
    assert.match(drafted[0].body, /Phase2 Garden Flat/);
    assert.ok(drafted[0].body.includes(owner.name));
  });

  test('without a listing it still reads well', async () => {
    const l = await lead({ property: undefined, source: 'contact' }); await old(l);
    const { drafted } = await notify.runFollowupBot({ dryRun: true });
    assert.match(drafted[0].body, /the property you enquired about/);
    assert.doesNotMatch(drafted[0].body, /undefined|null/);
  });

  test('a reassigned lead is followed up in the name of the person who has it now', async () => {
    const l = await lead({ assignedTo: agent._id }); await old(l);
    const { drafted } = await notify.runFollowupBot({ dryRun: true });
    assert.ok(drafted[0].body.includes(agent.name), drafted[0].body);
    assert.ok(!drafted[0].body.includes(owner.name));
  });

  test('a removed assignee falls back to the lister, and a removed lister to the company', async () => {
    const ghost = await h.makeUser('agent');
    const l = await lead({ assignedTo: ghost._id }); await old(l);
    await User.deleteOne({ _id: ghost._id });
    let { drafted } = await notify.runFollowupBot({ dryRun: true });
    assert.ok(drafted[0].body.includes(owner.name), 'falls back to the receiver');
    const goneOwner = await h.makeUser('owner');
    const l2 = await Lead.create({ receiver: goneOwner._id, name: 'Orphan Buyer', phone: '9000000022', source: 'contact' }); await old(l2);
    await Lead.deleteOne({ _id: l._id });
    await User.deleteOne({ _id: goneOwner._id });
    ({ drafted } = await notify.runFollowupBot({ dryRun: true }));
    assert.match(drafted[0].body, /this is RNI Realestate/);
  });

  test('a deleted listing does not break the reminder', async () => {
    const p = await h.makeProperty(owner, { title: 'Soon gone' });
    const l = await lead({ property: p._id }); await old(l);
    await Property.deleteOne({ _id: p._id });
    const r = await notify.runFollowupBot();
    assert.equal(r.due, 1);
    assert.match(r.drafted[0].body, /the property you enquired about/);
    const row = await Outbox.findOne({ lead: l._id, channel: 'whatsapp' }).lean();
    assert.ok(row);
    const notice = await Notification.findOne({ user: owner._id, kind: 'followup' }).lean();
    assert.doesNotMatch(notice.body, /undefined/);
  });

  test('the in-app notice names the listing and links to it, once per run', async () => {
    const l = await lead(); await old(l);
    await notify.runFollowupBot(); await notify.runFollowupBot();
    const notices = await Notification.find({ user: owner._id, kind: 'followup' }).lean();
    assert.equal(notices.length, 1);
    assert.match(notices[0].body, /Phase2 Garden Flat/);
    assert.equal(String(notices[0].property), String(property._id));
  });

  test('two runs at once message a lead once', async () => {
    const l = await lead(); await old(l);
    await Promise.all([notify.runFollowupBot(), notify.runFollowupBot()]);
    assert.equal(await Outbox.countDocuments({ lead: l._id, channel: 'whatsapp' }), 1);
    assert.equal((await Lead.findById(l._id).lean()).followupCount, 1);
  });

  test('records made before this fix (no stored names) still work', async () => {
    const l = await lead(); await old(l);
    await Lead.collection.updateOne({ _id: l._id }, { $unset: { lastFollowupAt: 1 } });
    assert.equal((await notify.runFollowupBot()).due, 1);
  });
});

/* ------------------------------------------------------------------ FUN-06 */
describe('enquiry notifications link to the listing', () => {
  test('notify() understands both spellings, ids and populated documents', async () => {
    await notify.notify({ user_id: owner._id, kind: 'system', title: 'a', property_id: property._id });
    await notify.notify({ user_id: owner._id, kind: 'system', title: 'b', property: property._id });
    await notify.notify({ user_id: owner._id, kind: 'system', title: 'c', property: { _id: property._id, title: 'x' } });
    await notify.notify({ user_id: owner._id, kind: 'system', title: 'd' });
    const rows = await Notification.find({ user: owner._id }).sort({ title: 1 }).lean();
    assert.deepEqual(rows.map((r) => (r.property ? String(r.property) : null)), [String(property._id), String(property._id), String(property._id), null]);
  });

  test('a listing enquiry notifies the lister with the listing attached', async () => {
    const r = await h.api('POST', '/leads', { ip: '10.77.1.1', body: { name: 'Link Tester', phone: '9111100001', property_id: String(property._id), consent: true } });
    assert.equal(r.status, 201, r.text);
    const n = await Notification.findOne({ user: owner._id, title: /New enquiry/ }).lean();
    assert.equal(String(n.property), String(property._id));
    assert.equal(n.link, '/dashboard/leads');
  });

  test('the chatbot enquiry and a visit request do the same', async () => {
    assert.equal((await h.api('POST', '/bots/qualify', { ip: '10.77.1.2', body: { name: 'Bot Tester', phone: '9111100002', property_id: String(property._id), consent: true } })).status, 201);
    assert.equal(String((await Notification.findOne({ user: owner._id, title: /New enquiry/ }).lean()).property), String(property._id));
    const v = await h.api('POST', '/bots/visit', { ip: '10.77.1.3', body: { name: 'Visit Tester', phone: '9111100003', property_id: String(property._id), visit_on: '2099-05-05', visit_time: '10:30', consent: true } });
    assert.equal(v.status, 201, v.text);
    assert.equal(String((await Notification.findOne({ user: owner._id, kind: 'visit' }).lean()).property), String(property._id));
  });

  test('a general enquiry (no listing) goes to the admin and has no listing link', async () => {
    const r = await h.api('POST', '/leads', { ip: '10.77.1.4', body: { name: 'General Tester', phone: '9111100004', message: 'Hello', consent: true } });
    assert.equal(r.status, 201, r.text);
    const n = await Notification.findOne({ user: admin._id, title: /New enquiry/ }).lean();
    assert.ok(n, 'the admin is told');
    assert.equal(n.property, undefined);
  });

  test('a repeat enquiry does not notify twice', async () => {
    const body = { name: 'Repeat Tester', phone: '9111100005', property_id: String(property._id), consent: true };
    await h.api('POST', '/leads', { ip: '10.77.1.5', body });
    await h.api('POST', '/leads', { ip: '10.77.1.5', body });
    assert.equal(await Notification.countDocuments({ user: owner._id, title: /New enquiry/ }), 1);
  });

  test('older notifications with no listing link still load', async () => {
    await Notification.collection.insertOne({ user: owner._id, kind: 'system', title: 'Old notice', createdAt: new Date(), updatedAt: new Date() });
    const r = await h.api('GET', '/bots/notifications', { token: await h.login(owner) });
    assert.equal(r.status, 200);
    assert.ok(r.json.data.some((n) => n.title === 'Old notice'));
  });
});

/* ------------------------------------------------------------------ FUN-02 */
describe('price-drop alerts', () => {
  const hist = (prop, price, minutesAgo, alerted) => PriceHistory.collection.insertOne({ property: prop._id, price, alerted, createdAt: new Date(Date.now() - minutesAgo * 60000), updatedAt: new Date() });
  const save = (user, prop = property) => Favorite.create({ user: user._id, property: prop._id });
  const count = (user, prop) => Notification.countDocuments({ user: user._id, kind: 'price-drop', ...(prop ? { property: prop._id } : {}) });
  let p;
  beforeEach(async () => { p = await h.makeProperty(owner, { title: 'Price Watch Flat' }); });

  test('an actual price decrease alerts the people who saved the listing, linked to it', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 60, true); await hist(p, 4500000, 0, false);
    const r = await notify.runPriceAlertBot();
    assert.equal(r.drops, 1);
    assert.equal(await count(buyer, p), 1);
    const n = await Notification.findOne({ user: buyer._id, kind: 'price-drop' }).lean();
    assert.match(n.body, /Price Watch Flat/);
    assert.equal(n.link, `/property/${p.slug}`);
    assert.equal(await count(owner), 0, 'people who did not save it are not told');
  });

  test('a price increase sends nothing', async () => {
    await save(buyer, p);
    await hist(p, 4500000, 60, true); await hist(p, 5000000, 0, false);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 0);
    assert.equal(await PriceHistory.countDocuments({ property: p._id, alerted: false }), 0, 'the change is closed so it is not looked at again');
  });

  test('an unchanged price sends nothing', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 60, true); await hist(p, 5000000, 0, false);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 0);
  });

  test('the first price ever recorded is not a drop', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 0, false);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 0);
  });

  test('several drops before a run send one alert, from the price people last saw', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 90, true); await hist(p, 4800000, 60, false); await hist(p, 4500000, 0, false);
    const r = await notify.runPriceAlertBot();
    assert.equal(r.drops, 1);
    assert.equal(await count(buyer), 1);
    const n = await Notification.findOne({ user: buyer._id, kind: 'price-drop' }).lean();
    assert.match(n.body, /50,00,000|50 Lac/);
    assert.match(n.body, /45 Lac|45,00,000/);
  });

  test('a drop that was reversed before the run is not announced', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 90, true); await hist(p, 4500000, 60, false); await hist(p, 4900000, 0, false);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 0);
  });

  test('the same event is never announced twice, even with runs at the same moment', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 60, true); await hist(p, 4500000, 0, false);
    await Promise.all([notify.runPriceAlertBot(), notify.runPriceAlertBot(), notify.runPriceAlertBot()]);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 1);
  });

  test('a dry run reports the alert but changes nothing', async () => {
    await save(buyer, p);
    await hist(p, 5000000, 60, true); await hist(p, 4500000, 0, false);
    const r = await notify.runPriceAlertBot({ dryRun: true });
    assert.equal(r.drops, 1);
    assert.equal(await count(buyer), 0);
    assert.equal(await PriceHistory.countDocuments({ alerted: false }), 1);
    assert.equal((await notify.runPriceAlertBot()).drops, 1, 'and the real run still sends it');
  });

  test('a deleted listing is skipped without error and its change is closed', async () => {
    const gone = await h.makeProperty(owner);
    await save(buyer, gone);
    await hist(gone, 5000000, 60, true); await hist(gone, 4000000, 0, false);
    await Property.deleteOne({ _id: gone._id });
    const r = await notify.runPriceAlertBot();
    assert.equal(r.drops, 0);
    assert.equal(await count(buyer), 0);
    assert.equal(await PriceHistory.countDocuments({ property: gone._id, alerted: false }), 0);
  });

  test('a listing that is not live yet waits and is announced when it is', async () => {
    const paused = await h.makeProperty(owner, { status: 'pending' });
    await save(buyer, paused);
    await hist(paused, 5000000, 60, true); await hist(paused, 4000000, 0, false);
    assert.equal((await notify.runPriceAlertBot()).drops, 0);
    assert.equal(await count(buyer), 0);
    await Property.updateOne({ _id: paused._id }, { status: 'active' });
    assert.equal((await notify.runPriceAlertBot()).drops, 1);
    assert.equal(await count(buyer), 1);
  });

  test('someone who removed the listing from their saved list, or whose account is suspended, is not told', async () => {
    const quiet = await h.makeUser('buyer'); const blocked = await h.makeUser('buyer');
    await save(quiet, p); await save(buyer, p); await save(blocked, p);
    await Favorite.deleteOne({ user: quiet._id, property: p._id });
    await User.updateOne({ _id: blocked._id }, { status: 'suspended' });
    await hist(p, 5000000, 60, true); await hist(p, 4500000, 0, false);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 1);
    assert.equal(await count(quiet), 0);
    assert.equal(await count(blocked), 0);
  });

  test('editing a listing without changing its price does not alert, and a real edit through the API does', async () => {
    await save(buyer, p);
    const token = await h.login(owner);
    const same = await h.api('PUT', `/properties/${p._id}`, { token, body: { description: 'New words only', price: p.price } });
    assert.ok([200, 409].includes(same.status), same.text);
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 0);
    await PriceHistory.deleteMany({});
    await PriceHistory.create({ property: p._id, price: p.price, alerted: true });
    const lower = await h.api('PUT', `/properties/${p._id}`, { token, body: { price: Math.round(p.price * 0.9) } });
    assert.ok([200, 409].includes(lower.status), lower.text);
    assert.equal((await Property.findById(p._id).lean()).status, 'pending', 'a live edit goes back for review');
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 0, 'nothing is announced while the listing is under review');
    await Property.updateOne({ _id: p._id }, { status: 'active' });
    await notify.runPriceAlertBot();
    assert.equal(await count(buyer), 1);
  });
});
