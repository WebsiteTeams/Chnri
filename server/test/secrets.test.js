const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { jwtSecretProblem } = require('../src/config/secrets');

const STRONG = 'k3'.repeat(8) + 'Zq9!vT7#mN2@xL5$wR8^' + 'aB4cD6eF';
const APP = path.join(__dirname, '..', 'src', 'app.js').replace(/\\/g, '/');

/** Loads the app in a fresh process. cwd is a temp dir so no .env is picked up. */
function boot(env) {
  const clean = { ...process.env };
  for (const k of ['JWT_SECRET', 'NODE_ENV', 'RENDER']) delete clean[k];
  return spawnSync(process.execPath, ['-e', `require(${JSON.stringify(APP)}); console.log('BOOTED'); process.exit(0)`], {
    cwd: os.tmpdir(), env: { ...clean, ...env }, encoding: 'utf8', timeout: 30000,
  });
}

test('jwtSecretProblem: missing, published, short and repetitive secrets are rejected; a strong one passes', () => {
  assert.match(jwtSecretProblem(undefined), /not set/);
  assert.match(jwtSecretProblem(''), /not set/);
  assert.match(jwtSecretProblem('dev-secret-change-me'), /published/);
  assert.match(jwtSecretProblem('change-this-to-a-long-random-string'), /published/);
  assert.match(jwtSecretProblem('short-secret'), /too short/);
  assert.match(jwtSecretProblem('a'.repeat(64)), /repetitive/);
  assert.equal(jwtSecretProblem(STRONG), null);
});

test('no hardcoded fallback secret is used to sign or verify tokens', () => {
  const auth = fs.readFileSync(path.join(__dirname, '..', 'src', 'middleware', 'auth.js'), 'utf8');
  assert.doesNotMatch(auth, /dev-secret/);
  assert.doesNotMatch(auth, /JWT_SECRET\s*\|\|/);
  for (const file of ['src/app.js', 'src/index.js', 'src/routes/auth.routes.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), /JWT_SECRET\s*\|\|/, file);
  }
});

test('production refuses to start without JWT_SECRET', () => {
  const r = boot({ NODE_ENV: 'production' });
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stdout, /BOOTED/);
  assert.match(r.stderr, /JWT_SECRET is not set/);
});

test('production refuses to start with the old built-in default, and does not print it', () => {
  const r = boot({ NODE_ENV: 'production', JWT_SECRET: 'dev-secret-change-me' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /placeholder value published/);
  assert.doesNotMatch(r.stdout + r.stderr, /dev-secret-change-me/);
});

test('production refuses to start with a short secret, and does not print it', () => {
  const r = boot({ NODE_ENV: 'production', JWT_SECRET: 'only-twenty-chars-xx' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /too short/);
  assert.doesNotMatch(r.stdout + r.stderr, /only-twenty-chars-xx/);
});

test('a Render deployment counts as production even when NODE_ENV is not set', () => {
  const r = boot({ RENDER: 'true' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Refusing to start/);
});

test('production starts with a strong secret, and never logs it', () => {
  const r = boot({ NODE_ENV: 'production', JWT_SECRET: STRONG });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /BOOTED/);
  assert.ok(!(r.stdout + r.stderr).includes(STRONG));
});

test('development without a secret still runs, on a temporary random secret, with a warning', () => {
  const r = boot({});
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /temporary random secret/);
});
