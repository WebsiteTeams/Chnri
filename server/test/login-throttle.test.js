const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawn } = require('child_process');
const h = require('./helpers');
const LoginThrottle = require('../src/models/LoginThrottle');
const throttle = require('../src/services/loginThrottle');
const { trustProxyHops } = require('../src/config/proxy');

const { api } = h;
const WRONG = 'definitely-not-the-password';
let ipSeq = 0;
/** A fresh client address, so each test starts with a clean per-IP allowance. */
const newIp = () => { ipSeq += 1; return `203.0.113.${ipSeq}`; };
const attempt = (email, password, ip) => api('POST', '/auth/login', { ip, body: { email, password } });
const failTimes = async (n, email, ip) => { const out = []; for (let i = 0; i < n; i++) out.push((await attempt(email, WRONG, ip)).status); return out; };
/** Makes every stored window / block look as if it ended a minute ago. */
const expireEverything = () => LoginThrottle.collection.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 60 * 1000) } });

let user; let other;
beforeEach(() => expireEverything()); // every test starts with clean counters
before(async () => {
  await h.start();
  user = await h.makeUser('owner');
  other = await h.makeUser('agent');
});
after(() => h.stop());

describe('configuration', () => {
  test('the documented defaults are in force', () => {
    assert.deepEqual(throttle.LIMITS, {
      ipMaxFailed: 5, windowMs: 60 * 60 * 1000, ipBlockMs: 60 * 60 * 1000,
      accountMaxFailed: 10, accountBlockMs: 15 * 60 * 1000, trustedIpMs: 30 * 24 * 60 * 60 * 1000,
    });
  });

  test('trust proxy is an exact hop count and can never be "trust everything"', () => {
    assert.equal(trustProxyHops(undefined), 1);
    assert.equal(trustProxyHops(''), 1);
    assert.equal(trustProxyHops('0'), 0);
    assert.equal(trustProxyHops('2'), 2);
    for (const bad of ['true', 'false', '-1', '1.5', '99', 'loopback', '10.0.0.0/8']) assert.throws(() => trustProxyHops(bad), /whole number/, bad);
  });

  test('addresses are normalised: IPv4-mapped IPv6 unwrapped, IPv6 counted per /64', () => {
    assert.equal(throttle.clientAddress('198.51.100.7'), '198.51.100.7');
    assert.equal(throttle.clientAddress('::ffff:198.51.100.7'), '198.51.100.7');
    assert.equal(throttle.clientAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd'), '2001:db8:1:2::/64');
    assert.equal(throttle.clientAddress('2001:0db8:0001:0002::1'), '2001:db8:1:2::/64');
    assert.equal(throttle.clientAddress('2001:db8:1:2::ffff'), throttle.clientAddress('2001:db8:1:2:1:1:1:1'));
    assert.notEqual(throttle.clientAddress('2001:db8:1:3::1'), throttle.clientAddress('2001:db8:1:2::1'));
  });

  test('email / mobile is normalised the same way for the lookup and the limits', async () => {
    assert.equal(throttle.normalizeIdentifier('  Some.One@Example.COM '), 'some.one@example.com');
    const ip = newIp();
    const shouty = await attempt(`  ${user.email.toUpperCase()}  `, h.PASSWORD, ip);
    assert.equal(shouty.status, 200, 'signing in with different capitalisation / spaces works');
    const variants = [user.email, user.email.toUpperCase(), ` ${user.email} `, user.email.replace('@', '@').replace(/^./, (c) => c.toUpperCase())];
    const ip2 = newIp();
    for (const v of variants) assert.equal((await attempt(v, WRONG, ip2)).status, 401);
    assert.equal(await LoginThrottle.countDocuments({ count: 4 }), 2, 'one address row and ONE account row, both at 4');
    await expireEverything();
  });
});

describe('per-address limit', () => {
  test('five failed attempts are answered normally; the sixth is blocked with 429 and Retry-After', async () => {
    const ip = newIp();
    assert.deepEqual(await failTimes(5, user.email, ip), [401, 401, 401, 401, 401]);
    const blocked = await attempt(user.email, WRONG, ip);
    assert.equal(blocked.status, 429);
    const retry = Number(blocked.headers.get('retry-after'));
    assert.ok(retry > 3500 && retry <= 3600, `Retry-After ${retry}`);
    assert.equal(blocked.json.retry_after_seconds, retry);
    assert.match(blocked.json.message, /Too many failed sign-in attempts/);
    assert.deepEqual(Object.keys(blocked.json).sort(), ['message', 'retry_after_seconds']);
  });

  test('while blocked, even the correct password is refused from that address — and nothing about the account is revealed', async () => {
    const ip = newIp();
    await failTimes(5, user.email, ip);
    const right = await attempt(user.email, h.PASSWORD, ip);
    const wrong = await attempt(user.email, WRONG, ip);
    const unknown = await attempt('nobody-at-all@test.local', WRONG, ip);
    for (const r of [right, wrong, unknown]) assert.equal(r.status, 429);
    assert.equal(right.json.message, wrong.json.message);
    assert.equal(right.json.message, unknown.json.message);
    assert.equal(right.json.token, undefined);
    assert.equal((await attempt(user.email, h.PASSWORD, newIp())).status, 200, 'the account itself is not locked: another address signs in');
  });

  test('an unknown email is limited exactly like a real one', async () => {
    const ipReal = newIp(); const ipGhost = newIp();
    const real = [...await failTimes(6, other.email, ipReal)];
    const ghost = [...await failTimes(6, 'ghost.account@test.local', ipGhost)];
    assert.deepEqual(real, ghost);
    assert.deepEqual(real, [401, 401, 401, 401, 401, 429]);
    const a = await attempt(other.email, WRONG, ipReal); const b = await attempt('ghost.account@test.local', WRONG, ipGhost);
    assert.equal(a.json.message, b.json.message);
    await expireEverything();
  });

  test('a successful sign-in is not a failure and resets the counter', async () => {
    const ip = newIp();
    assert.deepEqual(await failTimes(4, user.email, ip), [401, 401, 401, 401]);
    assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 200);
    // a full fresh allowance: five more failures before the block, not one
    assert.deepEqual(await failTimes(5, user.email, ip), [401, 401, 401, 401, 401]);
    assert.equal((await attempt(user.email, WRONG, ip)).status, 429);
    await expireEverything();
  });

  test('successful sign-ins are never counted, however many there are', async () => {
    const ip = newIp();
    for (let i = 0; i < 25; i++) assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 200);
    assert.deepEqual(await failTimes(5, user.email, ip), [401, 401, 401, 401, 401], 'still a full allowance afterwards');
    await expireEverything();
  });

  test('requests that never reach a password check (invalid form) are not counted', async () => {
    const ip = newIp();
    for (let i = 0; i < 12; i++) assert.equal((await api('POST', '/auth/login', { ip, body: { email: '', password: '' } })).status, 422);
    assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 200);
  });

  test('different accounts from one address share that address\'s allowance', async () => {
    const ip = newIp();
    const targets = [user.email, other.email, 'a1@test.local', 'a2@test.local', 'a3@test.local'];
    for (const email of targets) assert.equal((await attempt(email, WRONG, ip)).status, 401);
    assert.equal((await attempt('a4@test.local', WRONG, ip)).status, 429, 'sixth account from the same address');
    assert.equal((await attempt(other.email, h.PASSWORD, ip)).status, 429);
    assert.equal((await attempt(other.email, h.PASSWORD, newIp())).status, 200, 'those accounts are fine from elsewhere');
    await expireEverything();
  });

  test('the block ends by itself: after the window a wrong password is a normal 401 again and valid credentials work', async () => {
    const ip = newIp();
    await failTimes(5, user.email, ip);
    assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 429);
    await expireEverything();
    assert.equal((await attempt(user.email, WRONG, ip)).status, 401, 'a new window starts at one');
    assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 200);
  });

  test('failures older than the window do not count towards the five', async () => {
    const ip = newIp();
    await failTimes(4, user.email, ip);
    await expireEverything(); // those four are now more than an hour old
    assert.deepEqual(await failTimes(5, user.email, ip), [401, 401, 401, 401, 401]);
    assert.equal((await attempt(user.email, WRONG, ip)).status, 429);
    await expireEverything();
  });

  test('the block runs its full length from the fifth failure, even if the window was nearly over', async () => {
    const ip = newIp();
    await failTimes(4, user.email, ip);
    await LoginThrottle.collection.updateMany({}, { $set: { expiresAt: new Date(Date.now() + 2 * 60 * 1000) } }); // window ends in 2 minutes
    assert.equal((await attempt(user.email, WRONG, ip)).status, 401); // the fifth
    const blocked = await attempt(user.email, WRONG, ip);
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 3500, `Retry-After ${blocked.headers.get('retry-after')}`);
    await expireEverything();
  });

  test('a client cannot dodge the limit by inventing X-Forwarded-For entries', async () => {
    const real = newIp();
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      // the client-supplied part changes every time; the proxy-appended (last) entry is the real one
      const r = await api('POST', '/auth/login', { headers: { 'X-Forwarded-For': `198.18.${i}.${i}, ${real}` }, body: { email: user.email, password: WRONG } });
      statuses.push(r.status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429]);
    await expireEverything();
  });
});

describe('per-account limit (many addresses, one account)', () => {
  test('ten failures on one account from ten addresses pause sign-in to it — briefly, and never for its usual address', async () => {
    const home = newIp();
    assert.equal((await attempt(user.email, h.PASSWORD, home)).status, 200, 'the owner signs in from home: that address is remembered');

    for (let i = 0; i < 10; i++) assert.equal((await attempt(user.email, WRONG, newIp())).status, 401, `attacker address ${i + 1}`);

    const eleventh = await attempt(user.email, WRONG, newIp());
    assert.equal(eleventh.status, 429);
    const retry = Number(eleventh.headers.get('retry-after'));
    assert.ok(retry > 0 && retry <= 15 * 60, `a short pause, not a lockout: Retry-After ${retry}`);
    assert.match(eleventh.json.message, /Too many failed sign-in attempts/);
    assert.equal((await attempt(user.email, h.PASSWORD, newIp())).status, 429, 'an unfamiliar address is paused even with the right password');

    // …but the attacker cannot lock the real owner out
    assert.equal((await attempt(user.email, h.PASSWORD, home)).status, 200, 'the owner still signs in from their usual address');
    // …and other accounts are untouched
    assert.equal((await attempt(other.email, h.PASSWORD, newIp())).status, 200);
  });

  test('the owner\'s successful sign-in clears the account counter', async () => {
    const home = newIp();
    assert.equal((await attempt(user.email, h.PASSWORD, home)).status, 200);
    for (let i = 0; i < 11; i++) await attempt(user.email, WRONG, newIp());
    assert.equal((await attempt(user.email, WRONG, newIp())).status, 429);
    assert.equal((await attempt(user.email, h.PASSWORD, home)).status, 200);
    assert.equal((await attempt(user.email, WRONG, newIp())).status, 401, 'counting starts again from one after the owner signed in');
    assert.equal((await attempt(user.email, h.PASSWORD, newIp())).status, 200, 'and a new address can sign in again');
  });

  test('attempts made during the pause do not extend it', async () => {
    for (let i = 0; i < 10; i++) await attempt(other.email, WRONG, newIp());
    const first = Number((await attempt(other.email, WRONG, newIp())).headers.get('retry-after'));
    for (let i = 0; i < 15; i++) await attempt(other.email, WRONG, newIp());
    const later = Number((await attempt(other.email, WRONG, newIp())).headers.get('retry-after'));
    assert.ok(later <= first && first <= 900, `${first} then ${later}`);
  });

  test('the pause is temporary: nothing about the account stays locked once it ends', async () => {
    for (let i = 0; i < 11; i++) await attempt(other.email, WRONG, newIp());
    assert.equal((await attempt(other.email, h.PASSWORD, newIp())).status, 429);
    const counters = await LoginThrottle.find({ count: { $gt: 0 } }).sort({ expiresAt: -1 }).lean();
    assert.ok(counters[0].expiresAt.getTime() - Date.now() <= 60 * 60 * 1000 + 5000, 'no counter or block outlives an hour');
    const paused = counters.find((r) => r.blocked);
    assert.ok(paused.expiresAt.getTime() - Date.now() <= 15 * 60 * 1000 + 5000, 'the account pause is 15 minutes');
    await expireEverything();
    assert.equal((await attempt(other.email, h.PASSWORD, newIp())).status, 200);
  });

  test('a familiar address is still held to the per-address limit', async () => {
    const home = newIp();
    assert.equal((await attempt(user.email, h.PASSWORD, home)).status, 200);
    assert.deepEqual(await failTimes(6, user.email, home), [401, 401, 401, 401, 401, 429]);
    await expireEverything();
  });

  test('an unknown email gets the same account-level treatment as a real one', async () => {
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await attempt('never.registered@test.local', WRONG, newIp())).status);
    assert.deepEqual(statuses, [...Array(10).fill(401), 429, 429]);
    await expireEverything();
  });
});

describe('concurrency and multiple server instances', () => {
  test('30 simultaneous wrong attempts from one address: exactly five are checked, the rest are blocked', async () => {
    const ip = newIp();
    const results = await Promise.all(Array.from({ length: 30 }, (_, i) => attempt(`burst${i}@test.local`, WRONG, ip)));
    const count = (s) => results.filter((r) => r.status === s).length;
    assert.equal(count(401), 5);
    assert.equal(count(429), 25);
    await expireEverything();
  });

  test('30 simultaneous attempts on one account from 30 addresses: exactly ten are checked', async () => {
    const results = await Promise.all(Array.from({ length: 30 }, () => attempt('sprayed.account@test.local', WRONG, newIp())));
    assert.equal(results.filter((r) => r.status === 401).length, 10);
    assert.equal(results.filter((r) => r.status === 429).length, 20);
    await expireEverything();
  });

  test('the limit is shared between separate server processes (no in-memory state)', async () => {
    const child = spawn(process.execPath, [path.join(__dirname, 'instance.js')], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      const port = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('second instance did not start')), 20000);
        child.stdout.on('data', (d) => { const m = String(d).match(/PORT=(\d+)/); if (m) { clearTimeout(timer); resolve(Number(m[1])); } });
        child.on('exit', (code) => reject(new Error(`second instance exited (${code})`)));
      });
      const second = (email, password, ip) => fetch(`http://127.0.0.1:${port}/api/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify({ email, password }),
      });

      // alternate between the two processes: three failures on one, two on the other
      const ip = newIp();
      assert.equal((await attempt(user.email, WRONG, ip)).status, 401);
      assert.equal((await second(user.email, WRONG, ip)).status, 401);
      assert.equal((await attempt(user.email, WRONG, ip)).status, 401);
      assert.equal((await second(user.email, WRONG, ip)).status, 401);
      assert.equal((await attempt(user.email, WRONG, ip)).status, 401);
      const onSecond = await second(user.email, h.PASSWORD, ip);
      assert.equal(onSecond.status, 429, 'the other process knows about all five');
      assert.ok(Number(onSecond.headers.get('retry-after')) > 3500);
      assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 429);
      await expireEverything();

      // a burst split across both processes at once
      const ip2 = newIp();
      const burst = await Promise.all(Array.from({ length: 24 }, (_, i) => (i % 2 ? attempt(`split${i}@test.local`, WRONG, ip2).then((r) => r.status) : second(`split${i}@test.local`, WRONG, ip2).then((r) => r.status))));
      assert.equal(burst.filter((s) => s === 401).length, 5);
      assert.equal(burst.filter((s) => s === 429).length, 19);

      // a reset on one process is seen by the other
      await expireEverything();
      const ip3 = newIp();
      await failTimes(4, user.email, ip3);
      assert.equal((await second(user.email, h.PASSWORD, ip3)).status, 200);
      assert.deepEqual(await failTimes(5, user.email, ip3), [401, 401, 401, 401, 401]);
      await expireEverything();
    } finally {
      child.kill();
    }
  });
});

describe('scope and safety', () => {
  test('only sign-in is affected: browsing, session checks, enquiries, registration and password changes still work from a blocked address', async () => {
    const ip = newIp();
    const token = await h.login(user); // from the default test address
    await failTimes(6, user.email, ip);
    assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 429);

    assert.equal((await api('GET', '/properties', { ip })).status, 200);
    assert.equal((await api('GET', '/projects', { ip })).status, 200);
    assert.equal((await api('GET', '/health', { ip })).status, 200);
    for (let i = 0; i < 40; i++) assert.equal((await api('GET', '/auth/me', { ip, token })).status, 200);
    assert.equal((await api('GET', '/properties/mine/list', { ip, token })).status, 200);
    const p = await h.makeProperty(user);
    assert.equal((await api('POST', '/leads', { ip, body: { consent: true, name: 'Visitor', phone: '7500000001', property_id: String(p._id) } })).status, 201);
    assert.equal((await api('POST', '/auth/register', { ip, body: { name: 'New Person', email: 'new.person@test.local', phone: '7500000002', password: 'Fresh@Mango2026', role: 'buyer' } })).status, 201);
    const changed = await api('PUT', '/auth/password', { ip, token, body: { current_password: h.PASSWORD, new_password: 'Changed@12345' } });
    assert.equal(changed.status, 200);
    assert.equal((await api('GET', '/auth/me', { ip, token })).status, 401, 'password-change token invalidation still works');
    assert.equal((await api('GET', '/auth/me', { ip, token: changed.json.token })).status, 200);
    await api('PUT', '/auth/password', { token: changed.json.token, body: { current_password: 'Changed@12345', new_password: h.PASSWORD } });
    await expireEverything();
  });

  test('the wrong-tab and suspended answers (right password) are not counted as failures', async () => {
    const ip = newIp();
    for (let i = 0; i < 8; i++) assert.equal((await api('POST', '/auth/login', { ip, body: { email: user.email, password: h.PASSWORD, role: 'agent' } })).status, 403);
    assert.equal((await attempt(user.email, h.PASSWORD, ip)).status, 200);
  });

  test('the store holds no raw address, email or password', async () => {
    const ip = newIp();
    await attempt('Findable.Person@test.local', 'S3cret-Passw0rd!', ip);
    const rows = await LoginThrottle.find({}).lean();
    assert.ok(rows.length >= 2);
    const dump = JSON.stringify(rows);
    for (const needle of [ip, 'findable.person', 'Findable.Person', 'S3cret-Passw0rd!']) assert.ok(!dump.includes(needle), needle);
    assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.key)));
    await expireEverything();
  });

  test('if the shared store cannot be reached, sign-in is refused (503) — never let through unthrottled', async () => {
    const collection = LoginThrottle.collection;
    const original = collection.findOneAndUpdate;
    const logged = [];
    const originalError = console.error;
    console.error = (...args) => logged.push(args.join(' '));
    collection.findOneAndUpdate = async () => { throw new Error('store is down'); };
    try {
      const r = await attempt(user.email, h.PASSWORD, newIp());
      assert.equal(r.status, 503);
      assert.match(r.json.message, /temporarily unavailable/);
      assert.equal(r.json.token, undefined);
      assert.equal((await api('GET', '/properties')).status, 200, 'the rest of the site is unaffected');
      assert.ok(!logged.join('\n').includes(h.PASSWORD), 'the password is never logged');
    } finally {
      collection.findOneAndUpdate = original;
      console.error = originalError;
    }
    assert.equal((await attempt(user.email, h.PASSWORD, newIp())).status, 200);
  });

  test('the indexes that make this safe exist: one row per key, and automatic expiry', async () => {
    const indexes = await LoginThrottle.collection.indexes();
    assert.ok(indexes.find((i) => i.key.key === 1 && i.unique), 'unique key');
    assert.ok(indexes.find((i) => i.key.expiresAt === 1 && i.expireAfterSeconds === 0), 'TTL on expiresAt');
  });
});
