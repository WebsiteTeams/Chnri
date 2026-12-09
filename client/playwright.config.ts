import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = process.env.E2E_WEB_PORT || '5773';
const API_PORT = process.env.E2E_API_PORT || '5701';
const baseURL = process.env.E2E_BASE_URL || `http://localhost:${WEB_PORT}`;
const apiURL = process.env.E2E_API_URL || `http://localhost:${API_PORT}/api`;

// The suite creates, edits and deletes records: it only runs against a local copy.
for (const u of [baseURL, apiURL]) {
  if (!['localhost', '127.0.0.1'].includes(new URL(u).hostname)) {
    throw new Error(`E2E tests change data. Refusing to run against ${new URL(u).hostname}.`);
  }
}
// E2E_FULL_CROSS=1 runs every selected test in Firefox and WebKit, not only the tagged ones
const crossGrep = process.env.E2E_FULL_CROSS ? /.*/ : /@cross/;
const own = !process.env.E2E_BASE_URL; // otherwise the caller already started both servers

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /.*\.spec\.ts/,
  outputDir: './tests/e2e/reports/artifacts',
  globalSetup: './tests/e2e/setup/global-setup.ts',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  // files run side by side; the tests inside a file run in order, because some create and then edit records
  fullyParallel: false,
  // two by default: more browsers than that stall local HTTP on this kind of machine
  // (see docs/qa/CROSS_BROWSER_AND_PERFORMANCE_REPORT.md); E2E_WORKERS overrides
  workers: Number(process.env.E2E_WORKERS) || 2,
  retries: process.env.CI ? 2 : 0,
  forbidOnly: !!process.env.CI,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'tests/e2e/reports/html', open: 'never' }],
    ['json', { outputFile: 'tests/e2e/reports/results.json' }],
  ],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 12_000,
    navigationTimeout: 20_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    // the other engines run the tests tagged @cross: sign-in, public pages, each role's dashboard
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } }, grep: crossGrep },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } }, grep: crossGrep },
  ],
  webServer: own ? [
    {
      command: 'node tests/e2e/setup/start-api.mjs',
      url: `${apiURL}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
    },
    {
      // the production build is served: faster and what visitors get; built into the test folder, not into dist/
      command: `npx vite build --outDir tests/e2e/reports/.dist --emptyOutDir && npx vite preview --outDir tests/e2e/reports/.dist --port ${WEB_PORT} --strictPort`,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 240_000,
      env: { VITE_API_URL: apiURL },
    },
  ] : undefined,
});
