# End-to-end tests (Playwright)

Run from `client/`. Needs a local MongoDB on `127.0.0.1:27017`. Nothing reads `server/.env`; the suite refuses any address that is not local.

```
npm run test:e2e:chromium                # whole suite, Chromium
npm run test:e2e                         # Chromium, plus Firefox and WebKit for the scenarios tagged @cross
npx playwright test --project=chromium -g "BUYER"      # one role (ids start with the role: BUYER-, OWNER-, ADMIN-, EMP-, ...)
PLAYWRIGHT_JSON_OUTPUT_NAME=tests/e2e/reports/results.json npx playwright test --project=chromium --reporter=list,json
npm run test:e2e:reports                 # rebuild docs/qa from the last results.json
npm run test:e2e:report                  # open the HTML report
```

A run starts the real API (`setup/start-api.mjs`: drops and re-seeds the `rni_e2e` database, adds the QA accounts), builds and serves the client, signs every role in (`setup/global-setup.ts`), then runs. Do not start other heavy programs while it runs: timeouts follow.

| Folder | What |
|---|---|
| `helpers/accounts.ts` | every role and its test account |
| `helpers/scenario.ts` | `scenario()`: registers a test with its role, expectation and severity, which the reports are built from |
| `helpers/dashboard-suite.ts`, `shared-suites.ts`, `rental-suite.ts` | tests shared by several roles |
| `roles/` | one file per role |
| `auth/`, `public/`, `security/`, `responsive/`, `service-provider/` | cross-role areas |
| `triage.json` | a person's classification of a failure (application defect or test problem), merged into the reports |

New test accounts are added in `setup/qa-accounts.mjs`. Tests that change data create their own records (names start with `QA-E2E`) and remove them.
