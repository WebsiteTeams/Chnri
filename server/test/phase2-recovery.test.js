// FUN-01: forgotten-password recovery. The email provider is a test double.
const { test, before, after, beforeEach, describe } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const mail = require('../src/services/mail');
const recovery = require('../src/services/accountRecovery');
const User = require('../src/models/User');
const PasswordReset = require('../src/models/PasswordReset');

let mailed = [];
const transport = { sendMail: async (m) => { mailed.push(m); return { accepted: [m.to], messageId: '<r@test>' }; } };
const GOOD = 'Violet-Harbor-Quilt-58';
const NEXT = 'Copper-Meadow-Lantern-91';
let seq = 0;
const ip = () => { seq += 1; return `10.50.${Math.floor(seq / 250)}.${(seq % 250) + 1}`; };

const forgot = (identifier, extra = {}) => h.api('POST', '/auth/forgot-password', { ip: ip(), body: { identifier }, ...extra });
const tokenFrom = (m) => decodeURIComponent((/reset-password\?token=([^\s]+)/.exec(m.text) || [])[1] || '');
const reset = (token, new_password, extra = {}) => h.api('POST', '/auth/reset-password', { ip: ip(), body: { token, new_password }, ...extra });
const request = async (user, identifier = user.email) => {
  const r = await forgot(identifier); await recovery.settled();
  assert.equal(r.status, 200, r.text);
  return mailed.at(-1) ? tokenFrom(mailed.at(-1)) : null;
};
const limits = (vars) => { for (const [k, v] of Object.entries(vars)) process.env[k] = String(v); };
const unlimit = () => ['RECOVERY_IP', 'RECOVERY_ID', 'RESET'].forEach((n) => { process.env[`RL_${n}_MAX`] = '100000'; });

before(async () => { await h.start(); process.env.RESET_REQUEST_COOLDOWN_SECONDS = '0'; });
after(async () => { mail.setTransportForTests(null); delete process.env.RESET_REQUEST_COOLDOWN_SECONDS; await h.stop(); });
beforeEach(() => { mailed = []; mail.setTransportForTests(transport); unlimit(); process.env.RESET_REQUEST_COOLDOWN_SECONDS = '0'; });

describe('requesting a reset', () => {
  test('a known and an unknown account get exactly the same answer', async () => {
    const user = await h.makeUser('buyer');
    const a = await forgot(user.email); const b = await forgot('nobody.here@test.local'); const c = await forgot('9876500000');
    await recovery.settled();
    for (const r of [a, b, c]) assert.equal(r.status, 200);
    assert.equal(a.text, b.text); assert.equal(a.text, c.text);
    assert.equal(mailed.length, 1, 'only the real account was emailed');
    assert.equal(mailed[0].to, user.email);
  });

  test('the account can be found by email or by mobile number, and the link goes to its email', async () => {
    const user = await h.makeUser('owner');
    const byEmail = await request(user, user.email.toUpperCase());
    const byPhone = await request(user, user.phone);
    assert.ok(byEmail && byPhone);
    assert.equal(mailed.length, 2);
    assert.ok(mailed.every((m) => m.to === user.email));
  });

  test('the token is long, random, unique and stored only as a hash', async () => {
    const user = await h.makeUser('buyer');
    const t1 = await request(user); const t2 = await request(user);
    assert.ok(t1.length >= 40); assert.notEqual(t1, t2);
    const rows = await PasswordReset.find({ user: user._id }).lean();
    assert.equal(rows.length, 2);
    for (const r of rows) {
      assert.match(r.tokenHash, /^[0-9a-f]{64}$/);
      assert.ok(![t1, t2].some((t) => JSON.stringify(r).includes(t)), 'the token itself is not stored');
    }
  });

  test('the response and the logs never contain the token', async () => {
    const lines = []; const log = console.log; const warn = console.warn; const error = console.error;
    console.log = (...a) => lines.push(a.join(' ')); console.warn = console.log; console.error = console.log;
    let r; let token;
    try {
      const user = await h.makeUser('buyer');
      r = await forgot(user.email); await recovery.settled();
      token = tokenFrom(mailed[0]);
      await reset(token, GOOD);
      await reset(token, GOOD);
    } finally { console.log = log; console.warn = warn; console.error = error; }
    assert.ok(token);
    assert.ok(!r.text.includes(token));
    assert.ok(!lines.join('\n').includes(token), 'the token never appears in a log line');
  });

  test('with no email provider nothing is sent, the answer is the same, and nothing pretends it was', async () => {
    mail.setTransportForTests(null);
    const user = await h.makeUser('buyer');
    const warn = console.warn; const seen = []; console.warn = (...a) => seen.push(a.join(' '));
    let r;
    try { r = await forgot(user.email); await recovery.settled(); } finally { console.warn = warn; }
    assert.equal(r.status, 200);
    assert.equal(mailed.length, 0);
    assert.ok(seen.some((l) => /not sent.*no email provider/i.test(l)));
    assert.ok(!r.text.includes('token'));
  });

  test('a suspended account, or one asked about twice within the cooldown, gets no extra email', async () => {
    const s = await h.makeUser('buyer', { status: 'suspended' });
    await forgot(s.email); await recovery.settled();
    assert.equal(mailed.length, 0);
    process.env.RESET_REQUEST_COOLDOWN_SECONDS = '120';
    const u = await h.makeUser('buyer');
    await forgot(u.email); await forgot(u.email); await recovery.settled();
    assert.equal(mailed.length, 1);
  });

  test('a newer link replaces the older one', async () => {
    const user = await h.makeUser('buyer');
    const first = await request(user); const second = await request(user);
    const r1 = await reset(first, GOOD);
    assert.equal(r1.status, 400); assert.equal(r1.json.state, 'used');
    assert.equal((await reset(second, GOOD)).status, 200);
  });

  test('bad input is refused', async () => {
    assert.equal((await forgot('')).status, 422);
    assert.equal((await h.api('POST', '/auth/forgot-password', { ip: ip(), body: {} })).status, 422);
    assert.equal((await h.api('POST', '/auth/forgot-password', { ip: ip(), body: { identifier: { $ne: '' } } })).status, 422);
  });
});

describe('using the link', () => {
  test('the new password works, the old one does not, and old sessions end', async () => {
    const user = await h.makeUser('buyer');
    const session = await h.login(user);
    assert.equal((await h.api('GET', '/auth/me', { token: session })).status, 200);
    const token = await request(user);
    const r = await reset(token, GOOD);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.token, undefined, 'no session is handed out: the person signs in again');
    assert.equal((await h.api('POST', '/auth/login', { body: { email: user.email, password: h.PASSWORD } })).status, 401);
    assert.equal((await h.api('POST', '/auth/login', { body: { email: user.email, password: GOOD } })).status, 200);
    assert.equal((await h.api('GET', '/auth/me', { token: session })).status, 401, 'the session opened before the reset is over');
    assert.ok(mailed.some((m) => /was changed/.test(m.subject)), 'the person is told it happened');
  });

  test('a link works once', async () => {
    const user = await h.makeUser('buyer');
    const token = await request(user);
    assert.equal((await reset(token, GOOD)).status, 200);
    const again = await reset(token, NEXT);
    assert.equal(again.status, 400); assert.equal(again.json.state, 'used');
    assert.equal((await h.api('POST', '/auth/login', { body: { email: user.email, password: NEXT } })).status, 401);
  });

  test('two uses at the same moment: one wins', async () => {
    const user = await h.makeUser('buyer');
    const token = await request(user);
    const results = await Promise.all([reset(token, GOOD), reset(token, NEXT), reset(token, 'Maple-Orchard-Brook-72')]);
    assert.equal(results.filter((r) => r.status === 200).length, 1, results.map((r) => r.status).join(','));
  });

  test('an expired link is refused with its own message', async () => {
    const user = await h.makeUser('buyer');
    const token = await request(user);
    await PasswordReset.updateMany({ user: user._id }, { expiresAt: new Date(Date.now() - 1000) });
    const r = await reset(token, GOOD);
    assert.equal(r.status, 400); assert.equal(r.json.state, 'expired'); assert.match(r.json.message, /expired/);
    assert.equal((await h.api('POST', '/auth/reset-password/check', { ip: ip(), body: { token } })).json.state, 'expired');
  });

  test('the lifetime can be set; the default is 30 minutes', async () => {
    const user = await h.makeUser('buyer');
    await request(user);
    const row = await PasswordReset.findOne({ user: user._id }).lean();
    const mins = (row.expiresAt - row.createdAt) / 60000;
    assert.ok(mins > 29 && mins < 31, String(mins));
  });

  test('unknown, malformed and injected tokens are refused', async () => {
    for (const t of ['x', 'a'.repeat(50), '../../etc/passwd'.repeat(5), 'z'.repeat(150)]) {
      const r = await reset(t, GOOD);
      assert.equal(r.status, 400, t.slice(0, 20)); assert.equal(r.json.state, 'invalid');
    }
    const inj = await h.api('POST', '/auth/reset-password', { ip: ip(), body: { token: { $ne: '' }, new_password: GOOD } });
    assert.equal(inj.status, 422);
    assert.equal((await h.api('POST', '/auth/reset-password/check', { ip: ip(), body: { token: 'nope' } })).json.state, 'invalid');
  });

  test('the Phase 1 password rules apply, and a refusal does not use up the link', async () => {
    const user = await h.makeUser('buyer');
    const token = await request(user);
    for (const weak of ['Short#1', 'password1234', 'Welcome@RNI2026', '123456789012', h.PASSWORD, `${'a1B!'.repeat(19)}`]) {
      const r = await reset(token, weak);
      assert.equal(r.status, 422, `${weak}: ${r.text}`);
    }
    assert.equal((await h.api('POST', '/auth/reset-password/check', { ip: ip(), body: { token } })).json.state, 'valid');
    assert.equal((await reset(token, GOOD)).status, 200);
  });

  test('a password made from the person\'s own details is refused', async () => {
    const user = await h.makeUser('buyer', { name: 'Maya Raman' });
    const token = await request(user);
    assert.equal((await reset(token, 'Maya!Raman-4821')).status, 422);
  });

  test('the same password as now is refused', async () => {
    const user = await h.makeUser('buyer', { password: GOOD });
    const token = await request(user);
    assert.equal((await reset(token, GOOD)).status, 422);
  });

  test('a staff temporary password is replaced and the "must change" flag is cleared', async () => {
    const user = await h.makeUser('employee', { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + 864e5) });
    const token = await request(user);
    assert.equal((await reset(token, GOOD)).status, 200);
    const after = await User.findById(user._id).lean();
    assert.equal(after.mustChangePassword, false);
    assert.equal(after.tempPasswordExpiresAt, undefined);
  });

  test('an account suspended after asking cannot use the link', async () => {
    const user = await h.makeUser('buyer');
    const token = await request(user);
    await User.updateOne({ _id: user._id }, { status: 'suspended' });
    assert.equal((await reset(token, GOOD)).status, 400);
  });

  test('all other open links are closed after a reset', async () => {
    const user = await h.makeUser('buyer');
    await request(user);
    const second = await PasswordReset.create({ user: user._id, tokenHash: 'f'.repeat(64), expiresAt: new Date(Date.now() + 6e5) });
    const token = await request(user);
    await reset(token, GOOD);
    assert.equal(await PasswordReset.countDocuments({ user: user._id, usedAt: null }), 0);
    assert.ok(second);
  });
});

describe('limits', () => {
  test('requests are limited per address and per account, with retry information', async () => {
    limits({ RL_RECOVERY_IP_MAX: 2 });
    const same = '10.60.0.1';
    const go = (id) => h.api('POST', '/auth/forgot-password', { ip: same, body: { identifier: id } });
    assert.equal((await go('a.one@test.local')).status, 200);
    assert.equal((await go('a.two@test.local')).status, 200);
    const blocked = await go('a.three@test.local');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    assert.ok(blocked.json.retry_after_seconds >= 1);
    unlimit();
    limits({ RL_RECOVERY_ID_MAX: 2 });
    const goId = () => h.api('POST', '/auth/forgot-password', { ip: ip(), body: { identifier: 'victim@test.local' } });
    assert.equal((await goId()).status, 200); assert.equal((await goId()).status, 200);
    assert.equal((await goId()).status, 429, 'from a new address, the same account is still protected');
    assert.equal((await h.api('POST', '/auth/forgot-password', { ip: ip(), body: { identifier: 'someone.else@test.local' } })).status, 200);
  });

  test('guessing reset links is limited', async () => {
    limits({ RL_RESET_MAX: 3 });
    const same = '10.60.0.9';
    const go = () => h.api('POST', '/auth/reset-password', { ip: same, body: { token: 'g'.repeat(43), new_password: GOOD } });
    assert.equal((await go()).status, 400); assert.equal((await go()).status, 400); assert.equal((await go()).status, 400);
    const r = await go();
    assert.equal(r.status, 429); assert.ok(r.headers.get('retry-after'));
    const c = await h.api('POST', '/auth/reset-password/check', { ip: same, body: { token: 'g'.repeat(43) } });
    assert.equal(c.status, 429, 'the check shares the same counter');
  });

  test('the sign-in throttle is unaffected by reset requests', async () => {
    const user = await h.makeUser('buyer');
    for (let i = 0; i < 3; i += 1) await forgot(user.email);
    assert.equal((await h.api('POST', '/auth/login', { body: { email: user.email, password: h.PASSWORD } })).status, 200);
  });
});
