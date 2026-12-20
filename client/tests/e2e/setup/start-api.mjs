// Starts the real API for the end-to-end run, against a throwaway database on a
// LOCAL MongoDB. It refuses to touch anything else, so the live Atlas database
// named in server/.env can never be reached from here: every setting below is
// set in the environment first, and dotenv never overrides the environment.
//
// Each start drops the test database, loads the demo data (server/src/db/seed.js)
// and adds the QA accounts the tests need (see QA_ACCOUNTS in accounts.ts).
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(here, '../../../../server');
const require = createRequire(path.join(serverDir, 'package.json'));

const MONGO = process.env.E2E_MONGODB_URI || 'mongodb://127.0.0.1:27017';
if (!/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(MONGO)) {
  console.error('E2E tests only run against a local MongoDB (E2E_MONGODB_URI=mongodb://127.0.0.1:27017).');
  process.exit(1);
}
const DB = 'rni_e2e';
const API_PORT = process.env.E2E_API_PORT || '5701';
const WEB_PORT = process.env.E2E_WEB_PORT || '5773';
const SUPERFONE_PORT = process.env.E2E_SUPERFONE_PORT || '5702';

Object.assign(process.env, {
  MONGODB_URI: MONGO,
  MONGODB_DB: DB,
  NODE_ENV: 'development',
  PORT: API_PORT,
  CLIENT_URL: `http://localhost:${WEB_PORT}`,
  JWT_SECRET: crypto.randomBytes(48).toString('hex'),
  DOCUMENT_ENCRYPTION_KEY: crypto.randomBytes(32).toString('hex'),
  TRUST_PROXY: '1',
  // the specs change records directly in the database, so nothing may be remembered
  PUBLIC_CACHE_SECONDS: '0',
  // One browser address signs in as many accounts. The per-account limit stays
  // at its default so the account pause can still be tested.
  LOGIN_MAX_FAILED_PER_IP: '500',
  // The browser tests sign up and send enquiries from one address; the abuse limits stay on, just very high.
  RL_LEAD_IP_MAX: '100000', RL_LEAD_PHONE_MAX: '100000', RL_CONTACT_MAX: '100000', RL_PROFILE_MAX: '100000', RL_REGISTER_MAX: '100000', RL_PASSWORD_MAX: '100000',
  // Telephony is a local stand-in (below). These are set so that a real key in
  // server/.env is never loaded by the browser tests.
  SUPERFONE_API_KEY: 'e2e-not-a-real-key',
  SUPERFONE_BASE_URL: `http://127.0.0.1:${SUPERFONE_PORT}`,
  SUPERFONE_WEBHOOK_SECRET: 'e2e-webhook-secret-not-real-000000',
});

// Answers click-to-call the way Superfone's documentation describes; no call is made.
http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ data: { notificationID: 1, sentSuccess: true, request_uuid: `c2c_req_${crypto.randomBytes(6).toString('hex')}` }, message: 'success' }));
}).listen(Number(SUPERFONE_PORT), '127.0.0.1');
delete process.env.ANTHROPIC_API_KEY; // assistants fall back to their built-in answers; no outside calls

const mongoose = require('mongoose');
await mongoose.connect(MONGO, { dbName: DB });
if (mongoose.connection.name !== DB) throw new Error('Connected to the wrong database, aborting.');
await mongoose.connection.dropDatabase();
await mongoose.disconnect();

const seeded = spawnSync(process.execPath, [path.join(serverDir, 'src/db/seed.js')], { env: process.env, stdio: 'inherit', cwd: serverDir });
if (seeded.status !== 0) { console.error('Seeding the test database failed.'); process.exit(1); }

const { ensureQaAccounts } = await import('./qa-accounts.mjs');
await ensureQaAccounts(require);

require(path.join(serverDir, 'src/index.js'));
