// Test harness: the real Express app on a random port, against a throwaway
// database on a LOCAL MongoDB. It refuses to run against anything else.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MONGO = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(MONGO)) {
  throw new Error('Tests only run against a local MongoDB (TEST_MONGODB_URI=mongodb://127.0.0.1:27017).');
}
const DB_NAME = `realestate_test_${process.pid}_${Date.now()}`;

// Set before anything loads the app — dotenv never overrides these.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = MONGO;
process.env.MONGODB_DB = DB_NAME;
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
process.env.CLIENT_URL = 'http://localhost:5173';
// The abuse limits are far above what any test sends; the rate-limit tests lower them on purpose.
for (const name of ['LEAD_IP', 'LEAD_PHONE', 'CONTACT', 'PROFILE', 'REGISTER', 'PASSWORD', 'RECOVERY_IP', 'RECOVERY_ID', 'RESET', 'JOB_APPLY_IP', 'JOB_APPLY_MOBILE', 'JOB_POST', 'JOB_REPORT']) process.env[`RL_${name}_MAX`] = '100000';
process.env.UPLOAD_MAX_FILES_PER_HOUR = '3';
process.env.DOCUMENT_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
delete process.env.TEMP_PASSWORD_HOURS;
delete process.env.RENDER;
// Always set, so a real key in server/.env is never loaded by a test. The tests
// that place calls point these at a local stand-in.
process.env.SUPERFONE_API_KEY = '';
process.env.SUPERFONE_BASE_URL = 'http://127.0.0.1:9';
process.env.SUPERFONE_WEBHOOK_SECRET = '';
for (const k of Object.keys(process.env)) if (k.startsWith('LOGIN_') || k === 'TRUST_PROXY') delete process.env[k]; // tests run on the documented defaults

const mongoose = require('mongoose');
const { connect } = require('../src/config/db');
const app = require('../src/app');
const User = require('../src/models/User');
const Property = require('../src/models/Property');
const Lead = require('../src/models/Lead');
const LoginThrottle = require('../src/models/LoginThrottle');

const PASSWORD = 'Orchid&Lantern77';
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
let server;
let base;
let uploadsBefore = new Set();

async function start() {
  await connect();
  if (mongoose.connection.name !== DB_NAME) throw new Error('Connected to the wrong database — aborting.');
  await Promise.all([Lead.init(), User.init(), LoginThrottle.init()]); // indexes in place before the tests rely on them
  uploadsBefore = new Set(fs.readdirSync(UPLOAD_DIR));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
  return base;
}

async function stop() {
  // only ever drop the database this run created
  if (mongoose.connection.name === DB_NAME) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  await new Promise((resolve) => server.close(resolve));
  for (const f of fs.readdirSync(UPLOAD_DIR)) if (!uploadsBefore.has(f)) fs.rmSync(path.join(UPLOAD_DIR, f), { force: true });
}

// Requests reach the app as if through one proxy (trust proxy = 1), so the
// address the server sees is the last X-Forwarded-For entry. `ip` sets it.
const DEFAULT_IP = '10.0.0.1';
async function api(method, url, { token, body, headers = {}, ip = DEFAULT_IP } = {}) {
  const h = { 'X-Forwarded-For': ip, ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

let phoneSeq = 7000000000;
async function makeUser(role, extra = {}) {
  phoneSeq += 1;
  const user = await User.create({
    name: `Test ${role} ${phoneSeq}`, email: `${role}.${phoneSeq}@test.local`, phone: String(phoneSeq),
    password: PASSWORD, role, approvalStatus: 'approved', ...extra,
  });
  return user;
}

async function login(user, password = PASSWORD) {
  const r = await api('POST', '/auth/login', { body: { email: user.email, password } });
  if (r.status !== 200) throw new Error(`login failed for ${user.email}: ${r.status} ${r.text}`);
  return r.json.token;
}

let propSeq = 0;
async function makeProperty(owner, extra = {}) {
  propSeq += 1;
  return Property.create({
    user: owner._id, title: `Test listing number ${propSeq}`, slug: `test-listing-${propSeq}-${process.pid}`,
    purpose: 'sale', propertyType: 'apartment', builtUpArea: 1000, price: 5000000,
    locality: 'Adyar', city: 'Chennai', status: 'active', ...extra,
  });
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
// a JPEG (JFIF) header — e.g. a photo saved from the web under a ".png" name
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]), Buffer.alloc(64, 1)]);
function fileForm(field, bytes, mime, name, fields = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append(field, new Blob([bytes], { type: mime }), name);
  return fd;
}

module.exports = { start, stop, api, makeUser, login, makeProperty, fileForm, PNG, JPEG, PASSWORD, UPLOAD_DIR, DB_NAME, MONGO, baseUrl: () => base };
