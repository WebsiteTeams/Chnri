// Phase 1 security fixes: headers, CORS, passwords, rate limits, consent, sessions,
// account enumeration, contact details, and the Superfone webhook.
const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');
const h = require('./helpers');
const User = require('../src/models/User');
const Lead = require('../src/models/Lead');
const RevokedToken = require('../src/models/RevokedToken');
const CallEvent = require('../src/models/TelecallingCallEvent');
const { getJwtSecret } = require('../src/config/secrets');

const { api } = h;
let seq = 0;
const ipFor = () => { seq += 1; return `10.20.${Math.floor(seq / 250)}.${(seq % 250) + 1}`; };
const phoneFor = () => { seq += 1; return String(7600000000 + seq); };
const RL = ['LEAD_IP', 'LEAD_PHONE', 'CONTACT', 'PROFILE', 'REGISTER', 'PASSWORD'];
const setLimit = (name, value) => { process.env[`RL_${name}_MAX`] = String(value); };
const resetLimits = () => RL.forEach((n) => setLimit(n, 100000));
const GOOD = 'Violet-Harbor-Quilt-58';

let owner; let property; let buyer;
before(async () => {
  await h.start();
  owner = await h.makeUser('owner');
  buyer = await h.makeUser('buyer');
  await h.makeUser('admin'); // general enquiries are routed to an admin
  property = await h.makeProperty(owner);
});
after(async () => { resetLimits(); await h.stop(); });

/* ------------------------------------------------------------ SEC-02 / SEC-07 */
describe('security headers', () => {
  test('every API answer carries the hardening headers and no technology banner', async () => {
    for (const url of ['/health', '/properties', '/properties/does-not-exist', '/auth/me']) {
      const r = await api('GET', url);
      assert.equal(r.headers.get('x-powered-by'), null, url);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', url);
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer', url);
      assert.equal(r.headers.get('x-frame-options'), 'DENY', url);
      assert.match(r.headers.get('content-security-policy'), /default-src 'none'/, url);
      assert.match(r.headers.get('content-security-policy'), /frame-ancestors 'none'/, url);
      assert.match(r.headers.get('permissions-policy'), /camera=\(\)/, url);
    }
  });

  test('a refused cross-origin request also carries them', async () => {
    const r = await api('GET', '/properties', { headers: { Origin: 'https://evil.example' } });
    assert.equal(r.status, 403);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
  });

  test('images can still be shown by the website on another origin', async () => {
    const r = await api('GET', '/properties');
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin');
  });

  test('Strict-Transport-Security is sent in production only', async () => {
    assert.equal((await api('GET', '/health')).headers.get('strict-transport-security'), null);
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const r = await api('GET', '/health');
      assert.match(r.headers.get('strict-transport-security'), /max-age=\d+/);
    } finally { process.env.NODE_ENV = before; }
  });
});

/* ------------------------------------------------------------------- SEC-10 */
describe('CORS origins', () => {
  const withEnv = async (vars, fn) => {
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    Object.assign(process.env, vars);
    try { await fn(); } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  };
  const origin = (o) => api('GET', '/properties', { headers: { Origin: o } });

  test('production trusts only the configured origins: no old Vercel host, no localhost', async () => {
    await withEnv({ NODE_ENV: 'production', CLIENT_URL: 'https://www.example-rni.test/', CORS_ALLOWED_ORIGINS: 'https://app.example-rni.test' }, async () => {
      assert.equal((await origin('https://www.example-rni.test')).status, 200);
      assert.equal((await origin('https://app.example-rni.test')).status, 200);
      assert.equal((await origin('https://nri-nine.vercel.app')).status, 403);
      assert.equal((await origin('http://localhost:5173')).status, 403);
      assert.equal((await origin('http://127.0.0.1:5173')).status, 403);
      assert.equal((await origin('https://www.example-rni.test.evil.example')).status, 403);
      assert.equal((await api('GET', '/properties')).status, 200, 'a caller with no Origin (not a browser page) is still served');
    });
  });

  test('CLIENT_URL may list several sites', async () => {
    await withEnv({ NODE_ENV: 'production', CLIENT_URL: 'https://a.example-rni.test, https://b.example-rni.test' }, async () => {
      assert.equal((await origin('https://a.example-rni.test')).status, 200);
      assert.equal((await origin('https://b.example-rni.test')).status, 200);
    });
  });

  test('development and test still allow the local Vite address', async () => {
    assert.equal((await origin('http://localhost:5173')).status, 200);
    assert.equal((await origin('https://nri-nine.vercel.app')).status, 403);
  });
});

/* ------------------------------------------------------------------- SEC-03 */
describe('password policy', () => {
  const register = (password, extra = {}) => api('POST', '/auth/register', {
    ip: ipFor(), body: { name: 'Policy Tester', email: `policy${++seq}@test.local`, phone: phoneFor(), password, role: 'buyer', ...extra },
  });

  test('a strong password is accepted', async () => {
    assert.equal((await register(GOOD)).status, 201);
  });

  // sign-up rule: at least 8 characters with upper-case, lower-case, a number and a special character
  for (const [label, password] of [
    ['seven characters', 'Ab1!xyz'], ['no upper-case letter', 'abcdef1!'], ['no lower-case letter', 'ABCDEF1!'],
    ['no number', 'Abcdefg!'], ['no special character', 'Abcdefg1'], ['digits only', '123456789012'],
  ]) {
    test(`registration refuses ${label}`, async () => {
      const r = await register(password);
      assert.equal(r.status, 422, r.text);
      assert.ok(r.json.fields?.password, 'the error names the password field');
      assert.doesNotMatch(r.text, /regex|bcrypt|zod|stack|node_modules/i);
    });
  }

  test('registration accepts exactly eight characters that meet the rule', async () => {
    assert.equal((await register('Test@123')).status, 201);
  });

  test('registration does not reject a password for containing the person\'s own name, email or phone', async () => {
    assert.equal((await register('Maya!Raman-4821', { name: 'Maya Raman' })).status, 201);
    assert.equal((await register('Zorbaemail-77!', { email: 'zorbaemail@test.local' })).status, 201);
  });

  test('the same rules apply when the password is changed', async () => {
    const user = await h.makeUser('buyer');
    const token = await h.login(user);
    for (const next of ['Short#1', 'password1234', 'Welcome@RNI2026', '123456789012']) {
      const r = await api('PUT', '/auth/password', { token, body: { current_password: h.PASSWORD, new_password: next } });
      assert.equal(r.status, 422, `${next}: ${r.text}`);
    }
    const ok = await api('PUT', '/auth/password', { token, body: { current_password: h.PASSWORD, new_password: GOOD } });
    assert.equal(ok.status, 200, ok.text);
    assert.equal((await api('POST', '/auth/login', { body: { email: user.email, password: GOOD } })).status, 200);
  });

  test('accounts with an older, shorter password can still sign in and nobody is reset', async () => {
    const legacy = await h.makeUser('buyer', { password: 'abc123' });
    const r = await api('POST', '/auth/login', { body: { email: legacy.email, password: 'abc123' } });
    assert.equal(r.status, 200, r.text);
    const kept = await User.findById(legacy._id).select('+passwordHash mustChangePassword').lean();
    assert.ok(kept.passwordHash);
    assert.notEqual(kept.mustChangePassword, true);
  });
});

/* ------------------------------------------------------------------- SEC-04 */
describe('rate limits', () => {
  const enquiry = (ip, phone, extra = {}) => api('POST', '/leads', { ip, body: { name: 'Rate Tester', phone, property_id: String(property._id), consent: true, ...extra } });

  test('enquiries: too many from one address answer 429 with retry information; others are unaffected', async () => {
    setLimit('LEAD_IP', 3);
    try {
      const ip = ipFor();
      for (let i = 0; i < 3; i += 1) assert.equal((await enquiry(ip, phoneFor())).status, 201);
      const blocked = await enquiry(ip, phoneFor());
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get('retry-after')) >= 1, 'Retry-After header');
      assert.ok(blocked.json.retry_after_seconds >= 1, 'retry_after_seconds in the body');
      assert.equal((await enquiry(ipFor(), phoneFor())).status, 201, 'a different visitor is not affected');
    } finally { resetLimits(); }
  });

  test('enquiries: one phone number cannot be flooded, even from many addresses', async () => {
    setLimit('LEAD_PHONE', 2);
    try {
      const phone = phoneFor();
      assert.equal((await enquiry(ipFor(), phone)).status, 201);
      assert.equal((await enquiry(ipFor(), phone)).status, 200, 'merged into the open enquiry');
      assert.equal((await enquiry(ipFor(), phone)).status, 429);
      assert.equal((await enquiry(ipFor(), phoneFor())).status, 201);
    } finally { resetLimits(); }
  });

  test('bot enquiries and visit requests share the enquiry limit', async () => {
    setLimit('LEAD_IP', 2);
    try {
      const ip = ipFor();
      assert.equal((await api('POST', '/bots/qualify', { ip, body: { name: 'Bot One', phone: phoneFor(), consent: true } })).status, 201);
      assert.equal((await api('POST', '/bots/qualify', { ip, body: { name: 'Bot Two', phone: phoneFor(), consent: true } })).status, 201);
      assert.equal((await api('POST', '/bots/visit', { ip, body: { name: 'Bot Three', phone: phoneFor(), consent: true, property_id: String(property._id), visit_on: '2099-01-02', visit_time: '10:00' } })).status, 429);
    } finally { resetLimits(); }
  });

  test('contact reveal is limited', async () => {
    setLimit('CONTACT', 2);
    try {
      const ip = ipFor();
      assert.equal((await api('GET', `/bots/contact/property/${property._id}`, { ip })).status, 200);
      assert.equal((await api('GET', `/bots/contact/property/${property._id}`, { ip })).status, 200);
      const r = await api('GET', `/bots/contact/property/${property._id}`, { ip });
      assert.equal(r.status, 429);
      assert.ok(r.headers.get('retry-after'));
    } finally { resetLimits(); }
  });

  test('public profile and listing detail pages stop a scraper but not a reader', async () => {
    setLimit('PROFILE', 4);
    try {
      const ip = ipFor();
      for (let i = 0; i < 4; i += 1) assert.equal((await api('GET', `/users/${owner._id}`, { ip })).status, 200);
      assert.equal((await api('GET', `/users/${owner._id}`, { ip })).status, 429);
      assert.equal((await api('GET', `/properties/${property._id}`, { ip })).status, 429, 'the same counter covers listing pages');
      assert.equal((await api('GET', '/properties', { ip })).status, 200, 'the listing search itself is not limited');
    } finally { resetLimits(); }
  });

  test('registration is limited per address', async () => {
    setLimit('REGISTER', 2);
    try {
      const ip = ipFor();
      const go = () => api('POST', '/auth/register', { ip, body: { name: 'Flood Tester', email: `flood${++seq}@test.local`, phone: phoneFor(), password: GOOD, role: 'buyer' } });
      assert.equal((await go()).status, 201);
      assert.equal((await go()).status, 201);
      assert.equal((await go()).status, 429);
    } finally { resetLimits(); }
  });

  test('password changes are limited, so a stolen session cannot guess the current password', async () => {
    setLimit('PASSWORD', 2);
    try {
      const user = await h.makeUser('buyer');
      const token = await h.login(user);
      const ip = ipFor();
      const attempt = () => api('PUT', '/auth/password', { ip, token, body: { current_password: 'wrong-guess-here', new_password: GOOD } });
      assert.equal((await attempt()).status, 400);
      assert.equal((await attempt()).status, 400);
      assert.equal((await attempt()).status, 429);
    } finally { resetLimits(); }
  });

  test('dashboard work by a signed-in user is not touched by the public limits', async () => {
    setLimit('LEAD_IP', 1); setLimit('CONTACT', 1); setLimit('PROFILE', 1); setLimit('REGISTER', 1);
    try {
      const token = await h.login(owner);
      const ip = ipFor();
      for (let i = 0; i < 8; i += 1) {
        assert.equal((await api('GET', '/leads/mine', { ip, token })).status, 200);
        assert.equal((await api('GET', '/auth/me', { ip, token })).status, 200);
      }
      assert.equal((await api('GET', '/properties/mine/list', { ip, token })).status, 200);
    } finally { resetLimits(); }
  });
});

/* ------------------------------------------------------------------- SEC-05 */
describe('consent is checked on the server', () => {
  const routes = {
    '/leads': (consent, phone) => ({ name: 'Consent Tester', phone, property_id: String(property._id), ...(consent === undefined ? {} : { consent }) }),
    '/bots/qualify': (consent, phone) => ({ name: 'Consent Tester', phone, property_id: String(property._id), ...(consent === undefined ? {} : { consent }) }),
    '/bots/visit': (consent, phone) => ({ name: 'Consent Tester', phone, property_id: String(property._id), visit_on: '2099-03-03', visit_time: '11:00', ...(consent === undefined ? {} : { consent }) }),
  };
  for (const [url, build] of Object.entries(routes)) {
    test(`${url}: accepted with consent, recorded with a time`, async () => {
      const phone = phoneFor();
      const r = await api('POST', url, { ip: ipFor(), body: build(true, phone) });
      assert.ok([200, 201].includes(r.status), r.text);
      const lead = await Lead.findOne({ phone }).lean();
      assert.ok(lead.consentAt instanceof Date, 'consent time stored');
    });
    test(`${url}: refused when consent is missing`, async () => {
      const phone = phoneFor();
      const r = await api('POST', url, { ip: ipFor(), body: build(undefined, phone) });
      assert.equal(r.status, 422, r.text);
      assert.equal(await Lead.countDocuments({ phone }), 0, 'no lead was made');
    });
    test(`${url}: refused when consent is false`, async () => {
      const phone = phoneFor();
      const r = await api('POST', url, { ip: ipFor(), body: build(false, phone) });
      assert.equal(r.status, 422);
      assert.equal(await Lead.countDocuments({ phone }), 0);
    });
    test(`${url}: refused when consent is not a true/false value`, async () => {
      for (const bad of ['true', 'yes', 1, null, [], {}]) {
        const phone = phoneFor();
        const r = await api('POST', url, { ip: ipFor(), body: build(bad, phone) });
        assert.equal(r.status, 422, `${JSON.stringify(bad)} -> ${r.status}`);
        assert.equal(await Lead.countDocuments({ phone }), 0);
      }
    });
  }

  test('the general contact enquiry (no listing) needs consent too', async () => {
    const phone = phoneFor();
    assert.equal((await api('POST', '/leads', { ip: ipFor(), body: { name: 'General Asker', phone, message: 'Hello' } })).status, 422);
    assert.equal((await api('POST', '/leads', { ip: ipFor(), body: { name: 'General Asker', phone, message: 'Hello', consent: true } })).status, 201);
  });
});

/* ------------------------------------------------------------------- SEC-08 */
describe('sessions and tokens', () => {
  const me = (token) => api('GET', '/auth/me', { token });
  const payloadOf = (token) => jwt.decode(token);

  test('a valid token works; malformed, tampered, expired, unsigned and wrongly signed tokens do not', async () => {
    const token = await h.login(buyer);
    assert.equal((await me(token)).status, 200);
    assert.equal((await me('not-a-token')).status, 401);
    assert.equal((await me(`${token}x`)).status, 401);
    const [head, body, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...payloadOf(token), role: 'admin' })).toString('base64url');
    assert.equal((await me(`${head}.${forged}.${sig}`)).status, 401, 'edited payload');
    const none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${body}.`;
    assert.equal((await me(none)).status, 401, 'alg none');
    const expired = jwt.sign({ id: String(buyer._id), role: 'buyer' }, getJwtSecret(), { expiresIn: -10 });
    assert.equal((await me(expired)).status, 401, 'expired');
    const other = jwt.sign({ id: String(buyer._id), role: 'buyer' }, 'a-different-secret-entirely-0123456789abcdef', { expiresIn: '1h' });
    assert.equal((await me(other)).status, 401, 'wrong secret');
    const hs512 = jwt.sign({ id: String(buyer._id), role: 'buyer' }, getJwtSecret(), { expiresIn: '1h', algorithm: 'HS512' });
    assert.equal((await me(hs512)).status, 401, 'only HS256 is accepted');
  });

  test('protected routes refuse a missing token', async () => {
    for (const [m, u] of [['GET', '/auth/me'], ['GET', '/leads/mine'], ['GET', '/admin/users'], ['GET', '/telecalling/employees'], ['POST', '/upload'], ['GET', '/properties/mine/list']]) {
      assert.equal((await api(m, u)).status, 401, `${m} ${u}`);
    }
  });

  test('the role comes from the database, not from the token', async () => {
    const token = jwt.sign({ id: String(buyer._id), role: 'admin' }, getJwtSecret(), { expiresIn: '1h' });
    assert.equal((await api('GET', '/admin/users', { token })).status, 403);
  });

  test('logging out ends that token on the server, and only that one', async () => {
    const user = await h.makeUser('buyer');
    const first = await h.login(user);
    const second = await h.login(user);
    assert.ok(payloadOf(first).jti, 'tokens carry an id');
    assert.notEqual(payloadOf(first).jti, payloadOf(second).jti);
    assert.equal((await me(first)).status, 200);
    assert.equal((await api('POST', '/auth/logout', { token: first })).status, 200);
    const after = await me(first);
    assert.equal(after.status, 401, 'the copied token no longer works');
    assert.equal((await me(second)).status, 200, 'another device stays signed in');
    assert.equal(await RevokedToken.countDocuments({ jti: payloadOf(first).jti }), 1);
    assert.equal((await api('POST', '/auth/logout', { token: first })).status, 200, 'logging out twice is harmless');
    assert.equal((await api('POST', '/auth/logout')).status, 200, 'logging out with nothing is harmless');
  });

  test('tokens issued before the feature (no id) still work until they expire or the password changes', async () => {
    const old = jwt.sign({ id: String(buyer._id), role: 'buyer', email: buyer.email }, getJwtSecret(), { expiresIn: '1h' });
    assert.equal((await me(old)).status, 200);
  });

  test('changing the password signs every older session out', async () => {
    const user = await h.makeUser('buyer');
    const token = await h.login(user);
    const changed = await api('PUT', '/auth/password', { token, body: { current_password: h.PASSWORD, new_password: GOOD } });
    assert.equal(changed.status, 200, changed.text);
    assert.equal((await me(token)).status, 401);
    assert.equal((await me(changed.json.token)).status, 200);
  });

  test('the token lifetime is read from JWT_EXPIRES_IN', async () => {
    const token = await h.login(buyer);
    const { iat, exp } = payloadOf(token);
    assert.equal(exp - iat, 7 * 24 * 3600);
  });
});

/* ------------------------------------------------------------------- SEC-09 */
describe('registration does not reveal which accounts exist', () => {
  test('a taken email and a taken phone get the same answer, which does not name either', async () => {
    const taken = await h.makeUser('buyer');
    const fresh = () => ({ name: 'Enumeration Tester', email: `enum${++seq}@test.local`, phone: phoneFor(), password: GOOD, role: 'buyer' });
    const byEmail = await api('POST', '/auth/register', { ip: ipFor(), body: { ...fresh(), email: taken.email } });
    const byPhone = await api('POST', '/auth/register', { ip: ipFor(), body: { ...fresh(), phone: taken.phone } });
    const both = await api('POST', '/auth/register', { ip: ipFor(), body: { ...fresh(), email: taken.email, phone: taken.phone } });
    for (const r of [byEmail, byPhone, both]) assert.equal(r.status, 409);
    assert.equal(byEmail.text, byPhone.text);
    assert.equal(byEmail.text, both.text);
    assert.doesNotMatch(byEmail.text, /exists|registered|taken|mobile|phone number/i);
    assert.equal(await User.countDocuments({ $or: [{ email: taken.email }, { phone: taken.phone }] }), 1);
  });

  test('two identical sign-ups at the same moment make exactly one account', async () => {
    const body = { name: 'Race Tester', email: `race${++seq}@test.local`, phone: phoneFor(), password: GOOD, role: 'buyer' };
    const results = await Promise.all(Array.from({ length: 6 }, () => api('POST', '/auth/register', { ip: ipFor(), body })));
    assert.equal(results.filter((r) => r.status === 201).length, 1, results.map((r) => r.status).join(','));
    assert.ok(results.every((r) => [201, 409].includes(r.status)));
    assert.equal(await User.countDocuments({ email: body.email }), 1);
  });

  test('sign-in still gives one answer for an unknown account and a wrong password', async () => {
    const a = await api('POST', '/auth/login', { ip: ipFor(), body: { email: buyer.email, password: 'wrong-password-123' } });
    const b = await api('POST', '/auth/login', { ip: ipFor(), body: { email: 'nobody@test.local', password: 'wrong-password-123' } });
    assert.equal(a.status, b.status);
    assert.equal(a.text, b.text);
  });
});

/* ------------------------------------------------------------------- SEC-06 */
describe('contact details follow the listing rules (behaviour as it is today)', () => {
  test('a live listing offers its advertiser\'s contact; a closed or unapproved one offers nothing', async () => {
    const live = await h.makeProperty(owner);
    assert.equal((await api('GET', `/properties/${live._id}`)).json.data.owner_phone, owner.phone);
    assert.equal((await api('GET', `/bots/contact/property/${live._id}`)).status, 200);
    for (const [status, code] of [['pending', 404], ['rejected', 404], ['inactive', 409], ['sold', 409]]) {
      const p = await h.makeProperty(owner, { status });
      const detail = await api('GET', `/properties/${p._id}`);
      assert.doesNotMatch(detail.text, /owner_phone|owner_email/, `${status}: no contact fields in the page data`);
      assert.equal((await api('GET', `/bots/contact/property/${p._id}`)).status, code, status);
    }
  });

  test('profiles of people who are not public listers are not available, and carry no password data', async () => {
    assert.equal((await api('GET', `/users/${buyer._id}`)).status, 404);
    const admin = await h.makeUser('admin');
    assert.equal((await api('GET', `/users/${admin._id}`)).status, 404);
    const r = await api('GET', `/users/${owner._id}`);
    assert.equal(r.status, 200);
    assert.doesNotMatch(r.text, /passwordHash|\$2[aby]\$/);
  });
});

/* ------------------------------------------------------------------- SEC-11 */
describe('stored text is never turned into markup', () => {
  test('the link-preview page for a listing escapes what the lister typed', async () => {
    const p = await h.makeProperty(owner, { title: '<script>alert(1)</script> Flat', description: '"><img src=x onerror=alert(2)>' });
    const r = await api('GET', `/properties/share/${p.slug}`, { headers: { 'User-Agent': 'WhatsApp/2' } });
    assert.equal(r.status, 200);
    assert.doesNotMatch(r.text, /<script>alert\(1\)/);
    assert.doesNotMatch(r.text, /<img src=x/);
    assert.match(r.text, /&lt;script&gt;/);
  });

  test('an enquiry containing markup is stored as plain text and returned as JSON', async () => {
    const phone = phoneFor();
    await api('POST', '/leads', { ip: ipFor(), body: { name: '<b>Bold</b> Name', phone, message: '<script>1</script>', consent: true, property_id: String(property._id) } });
    const lead = await Lead.findOne({ phone }).lean();
    assert.equal(lead.name, '<b>Bold</b> Name');
    const token = await h.login(owner);
    const r = await api('GET', '/leads/mine', { token });
    assert.match(r.headers.get('content-type'), /application\/json/);
  });
});

/* ------------------------------------------------------------------- SEC-12 */
describe('Superfone webhook', () => {
  const SECRET = 'phase1-webhook-secret-0123456789abcdef';
  const send = (body, headers = { Authorization: `Bearer ${SECRET}` }) => api('POST', '/webhooks/superfone', { body, headers });
  before(() => { process.env.SUPERFONE_WEBHOOK_SECRET = SECRET; });
  after(() => { delete process.env.SUPERFONE_WEBHOOK_SECRET; });

  test('only the right secret is accepted, and no answer repeats it', async () => {
    const body = { event: 'PHASE1_TEST_PING', n: 1 };
    for (const headers of [{}, { Authorization: 'Bearer wrong' }, { Authorization: SECRET }, { Authorization: `Basic ${SECRET}` }, { Authorization: `Bearer ${SECRET}x` }]) {
      const r = await send(body, headers);
      assert.equal(r.status, 401, JSON.stringify(headers));
      assert.ok(!r.text.includes(SECRET));
    }
    const ok = await send(body);
    assert.equal(ok.status, 200);
    assert.ok(!ok.text.includes(SECRET));
  });

  test('it is switched off when the secret is missing or too short', async () => {
    process.env.SUPERFONE_WEBHOOK_SECRET = 'short';
    try { assert.equal((await send({ event: 'X' }, { Authorization: 'Bearer short' })).status, 503); } finally { process.env.SUPERFONE_WEBHOOK_SECRET = SECRET; }
  });

  test('malformed bodies are refused and nothing is stored', async () => {
    const before = await CallEvent.countDocuments();
    for (const body of [[], [{ event: 'A' }], {}, { event: '' }, { event: 5 }, { event: 'has space' }, { event: 'x'.repeat(61) }, { event: '<script>' }, { events: 'A' }, 'text']) {
      const r = await api('POST', '/webhooks/superfone', { headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body });
      assert.equal(r.status, 400, JSON.stringify(body));
    }
    const raw = await fetch(`${h.baseUrl()}/webhooks/superfone`, { method: 'POST', headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' }, body: '{not json' });
    assert.equal(raw.status, 400);
    assert.equal(await CallEvent.countDocuments(), before);
  });

  test('the same delivery sent twice is stored and processed once', async () => {
    const body = { event: 'PHASE1_TEST_PING', request_uuid: 'replay-check-1', at: 'x' };
    const first = await send(body);
    const second = await send({ at: 'x', request_uuid: 'replay-check-1', event: 'PHASE1_TEST_PING' }); // same content, different key order
    assert.equal(first.json.duplicate, false);
    assert.equal(second.json.duplicate, true);
    assert.equal(await CallEvent.countDocuments({ event: 'PHASE1_TEST_PING', 'payload.request_uuid': 'replay-check-1' }), 0, 'events that are not about calls keep no contents');
    const all = await Promise.all(Array.from({ length: 5 }, () => send({ event: 'PHASE1_TEST_PING', request_uuid: 'replay-check-2' })));
    assert.equal(all.filter((r) => r.json.duplicate === false).length, 1);
  });

  test('keys that could harm the database are made safe', async () => {
    const r = await send({ event: 'ALL_CALLS', $where: 'x', 'a.b': 1, nested: { $gt: 1 } });
    assert.equal(r.status, 200);
  });
});
