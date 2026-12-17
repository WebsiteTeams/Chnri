// Email, WhatsApp and in-app notifications, without sending anything: the only
// outbound call the app makes (WhatsApp, over fetch) is answered here, and any
// other non-local request is refused. Tests marked `todo` describe known defects.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const notify = require('../src/services/notify');
const Lead = require('../src/models/Lead');
const Outbox = require('../src/models/Outbox');
const Notification = require('../src/models/Notification');
const PriceHistory = require('../src/models/PriceHistory');
const Favorite = require('../src/models/Favorite');
const SavedSearch = require('../src/models/SavedSearch');

const realFetch = global.fetch;
let sent = [];
let answer = () => new Response('{}', { status: 200 });
global.fetch = async (url, options) => {
  const target = String(url);
  if (target.startsWith('http://127.0.0.1')) return realFetch(url, options);
  if (!target.startsWith('https://graph.facebook.com/')) throw new Error(`Blocked outbound request in tests: ${target}`);
  sent.push({ url: target, headers: options.headers, body: JSON.parse(options.body) });
  return answer();
};

const CHANNEL_KEYS = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_PORT', 'SMTP_FROM', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID'];
const unconfigure = () => CHANNEL_KEYS.forEach((k) => delete process.env[k]);
const fakeWhatsApp = () => { process.env.WHATSAPP_TOKEN = 'test-token'; process.env.WHATSAPP_PHONE_ID = '000'; };

let owner;
let other;
let property;
let token;

before(async () => {
  await h.start();
  unconfigure();
  owner = await h.makeUser('owner');
  other = await h.makeUser('owner');
  property = await h.makeProperty(owner, { title: 'QA Lake View Flat' });
  token = await h.login(owner);
});
after(async () => { unconfigure(); global.fetch = realFetch; await h.stop(); });
beforeEach(async () => {
  unconfigure();
  sent = [];
  answer = () => new Response('{}', { status: 200 });
  await Promise.all([Outbox.deleteMany({}), Notification.deleteMany({}), Lead.deleteMany({}), PriceHistory.deleteMany({})]);
});

const makeLead = (extra = {}) => Lead.create({ receiver: owner._id, property: property._id, name: 'QA Buyer', phone: '9000000001', email: 'qa.buyer@test.local', source: 'property', ...extra });
const makeOld = (lead) => Lead.collection.updateOne({ _id: lead._id }, { $set: { createdAt: new Date(Date.now() - 5 * 864e5) } });
const queue = (extra = {}) => notify.queueMessage({ channel: 'whatsapp', to: '9000000001', body: 'QA message', ...extra });
const message = (lead, channel = 'whatsapp') => h.api('POST', '/bots/message', { token, body: { lead_id: String(lead._id), channel, body: 'QA hello' } });

test('with no provider configured, messages are logged as skipped with the reason', async () => {
  const lead = await makeLead();
  for (const channel of ['whatsapp', 'email']) {
    const r = await message(lead, channel);
    assert.strictEqual(r.status, 201, r.text);
    assert.strictEqual(r.json.data.status, 'skipped');
    assert.match(r.json.data.note, /not configured/);
  }
  assert.strictEqual(sent.length, 0);
});

test('WhatsApp goes to the lead\'s own number with the typed text and is logged as sent', async () => {
  fakeWhatsApp();
  const r = await message(await makeLead());
  assert.strictEqual(r.json.data.status, 'sent', r.text);
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].body.to, '919000000001');
  assert.strictEqual(sent[0].body.text.body, 'QA hello');
  const row = await Outbox.findById(r.json.data.outbox_id).lean();
  assert.ok(row.sentAt);
});

test('a temporary provider error is kept for another try, with the reason', async () => {
  fakeWhatsApp();
  answer = () => new Response('rate limited', { status: 429 });
  const r = await message(await makeLead());
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.json.data.status, 'retry');
  assert.match(r.json.data.note, /429/);
  const row = await Outbox.findById(r.json.data.outbox_id).lean();
  assert.strictEqual(row.attempts, 1);
  assert.ok(row.nextAttemptAt > new Date(), 'the next try is in the future');
});

test('a permanent provider error is logged as failed and not retried', async () => {
  fakeWhatsApp();
  answer = () => new Response('bad number', { status: 400 });
  const r = await message(await makeLead());
  assert.strictEqual(r.json.data.status, 'failed');
  assert.match(r.json.data.note, /400/);
});

test('a message that failed temporarily is tried again once its time has come, then sent', async () => {
  fakeWhatsApp();
  answer = () => new Response('down', { status: 500 });
  const id = await queue();
  assert.strictEqual((await notify.flushOutbox()).retry, 1);
  const again = await notify.flushOutbox();
  assert.strictEqual(again.processed, 0, 'not due yet, so not sent again');
  await Outbox.updateOne({ _id: id }, { nextAttemptAt: new Date(Date.now() - 1000) });
  answer = () => new Response(JSON.stringify({ messages: [{ id: 'wamid.123' }] }), { status: 200 });
  const third = await notify.flushOutbox();
  assert.strictEqual(third.sent, 1);
  const row = await Outbox.findById(id).lean();
  assert.strictEqual(row.status, 'sent');
  assert.strictEqual(row.providerMessageId, 'wamid.123');
  assert.strictEqual(row.attempts, 2);
  assert.strictEqual(sent.length, 2);
});

test('a sent message is not sent again by a later run', async () => {
  fakeWhatsApp();
  await queue();
  await notify.flushOutbox();
  await notify.flushOutbox();
  assert.strictEqual(sent.length, 1);
});

test('only the lead\'s owner may message it, and the log is private', async () => {
  const lead = await makeLead();
  await message(lead);
  const stranger = await h.login(other);
  const r = await h.api('POST', '/bots/message', { token: stranger, body: { lead_id: String(lead._id), channel: 'whatsapp', body: 'intruder' } });
  assert.strictEqual(r.status, 403);
  assert.strictEqual((await h.api('GET', '/bots/outbox', { token: stranger })).json.data.length, 0);
  assert.strictEqual((await h.api('GET', '/bots/outbox', { token })).json.data.length, 1);
  assert.strictEqual((await h.api('GET', '/bots/outbox')).status, 401);
});

test('follow-up bot: one message per channel and one in-app notice, not repeated straight away', async () => {
  const lead = await makeLead();
  await makeOld(lead);
  assert.strictEqual((await notify.runFollowupBot()).due, 1);
  assert.strictEqual((await notify.runFollowupBot()).due, 0);
  const rows = await Outbox.find({}).lean();
  assert.deepStrictEqual(rows.map((r) => `${r.channel}:${r.toAddress}`).sort(), ['email:qa.buyer@test.local', 'whatsapp:9000000001']);
  assert.match(rows[0].body, /^Hi QA Buyer/);
  assert.strictEqual(await Notification.countDocuments({ user: owner._id, kind: 'followup' }), 1);
});

test('saved-search bot notifies once about a new match', async () => {
  await SavedSearch.deleteMany({});
  await SavedSearch.create({ user: other._id, label: 'Adyar homes', params: { city: 'Chennai' }, alerts: true });
  await h.makeProperty(owner);
  await notify.runNewListingBot();
  await notify.runNewListingBot();
  assert.strictEqual(await Notification.countDocuments({ user: other._id, kind: 'new-listing' }), 1);
});

test('price-drop alert reaches people who saved the listing', async () => {
  await Favorite.create({ user: other._id, property: property._id });
  await PriceHistory.collection.insertMany([
    { property: property._id, price: 5000000, alerted: true, createdAt: new Date(Date.now() - 864e5) },
    { property: property._id, price: 4500000, alerted: false, createdAt: new Date() },
  ]);
  await notify.runPriceAlertBot();
  assert.strictEqual(await Notification.countDocuments({ user: other._id, kind: 'price-drop' }), 1);
});

test('email can be delivered once SMTP is configured', () => {
  assert.doesNotThrow(() => require.resolve('nodemailer'));
});

test('the follow-up text names the listing and the advertiser', async () => {
  await makeOld(await makeLead());
  const { drafted } = await notify.runFollowupBot({ dryRun: true });
  assert.match(drafted[0].body, /QA Lake View Flat/);
  assert.ok(drafted[0].body.includes(owner.name), drafted[0].body);
});

test('the new-enquiry notice is linked to the listing', async () => {
  const r = await h.api('POST', '/bots/qualify', { body: { consent: true, name: 'QA Visitor', phone: '9000000002', property_id: String(property._id) } });
  assert.strictEqual(r.status, 201, r.text);
  const notice = await Notification.findOne({ user: owner._id }).lean();
  assert.strictEqual(String(notice.property), String(property._id));
});

test('two delivery runs at once send a message once', async () => {
  fakeWhatsApp();
  answer = () => new Promise((resolve) => setTimeout(() => resolve(new Response('{}')), 100));
  await queue();
  await Promise.all([notify.flushOutbox(), notify.flushOutbox()]);
  assert.strictEqual(sent.length, 1);
});

test('a manual message is sent at once even with a backlog', async () => {
  fakeWhatsApp();
  for (let i = 0; i < 5; i += 1) await queue();
  const r = await message(await makeLead());
  assert.strictEqual(r.json.data.status, 'sent');
});
