# QA master report

_Generated 2026-12-06 16:01 UTC from `client/tests/e2e/reports/results.json`. Playwright end-to-end assessment of the whole application._

## 1. Overview

A Playwright test suite was installed in `client/` and run against a local copy of the application: the real API and the production build of the real client, on a throwaway local database loaded with the demo data. Every role was signed in through the real sign-in endpoint and tested in its own browser session. Tests call the API directly as well as the interface, so permissions are checked at the server and not only in the screen. No production data was touched; the suite refuses any address that is not local.

**Scope of this run:** Buyer. Tests are written for Public visitor (not signed in), Owner, Agent, Builder, Service Provider, Admin (super admin), Employee (staff), Rental Owner, Rental Manager, Rental Warden, Rental Accountant, Rental Receptionist, Rental Maintenance, Rental Security but were not run for this report, so there are no results to report for them and none are claimed.

## 2. Playwright installation

- `@playwright/test` 1.65.2 added as a dev dependency of `client/` (the project has no root package; `client/` already holds the front end and its test scripts).
- Browsers installed: Chromium, Firefox and WebKit.
- Config: `client/playwright.config.ts`. HTML report, JSON results, screenshots, video and trace on failure, retries in CI, base URL from `E2E_BASE_URL`, one saved session per role.
- Scripts: `test:e2e`, `test:e2e:ui`, `test:e2e:headed`, `test:e2e:chromium`, `test:e2e:firefox`, `test:e2e:webkit`, `test:e2e:report`, `test:e2e:reports` (rebuild these documents).

## 3. Browser versions and environment

| | |
|---|---|
| Chromium | 159.0.8154.6 |
| Firefox | 159.0 |
| WebKit | 27.2 |
| Node | v22.18.0 |
| Operating system | Windows_NT 10.0.26300 (x64) |
| Web | http://localhost:5773 (production build, served locally) |
| API | http://localhost:5701/api (real Express server) |
| Database | rni_e2e on local MongoDB (dropped and re-seeded at every start) |
| Run started | 2026-12-06T15:59:30.257Z |

## 4. Roles found in the code

Portal roles (`server/src/models/User.js`): buyer, owner, agent, builder, service, admin, employee. Rental team roles (`server/src/models/rental.js`, held through a rental organization, not a portal role): owner of the organization, manager, warden, accountant, receptionist, maintenance, security. Plus the signed-out visitor. There is no separate "super admin" above admin, and tenants are records inside rental management, not people who sign in. Details: `QA_APPLICATION_INVENTORY.md` and `QA_ROLE_PERMISSION_MATRIX.md`.

## 5. Totals (Chromium)

| Feature modules covered | Total | Passed | Failed | Blocked / n.a. | Not executed | Pass % |
|---:|---:|---:|---:|---:|---:|---:|
| 6 | 32 | 26 | 6 | 0 | 0 | 81.3% |

Pass percentage = Passed / (Passed + Failed) × 100; blocked and not-executed scenarios are left out.

## 6. Role-wise comparison

| Role | Total | Passed | Failed | Blocked | Not run | Pass % | Report |
|---|---:|---:|---:|---:|---:|---:|---|
| Buyer | 32 | 26 | 6 | 0 | 0 | 81.3% | [ROLE_BUYER_REPORT.md](ROLE_BUYER_REPORT.md) |

## 7. Other browsers

Firefox and WebKit ran the scenarios tagged for them (sign-in, public pages, each role's dashboard).

| Browser | Scenarios | Passed | Failed |
|---|---:|---:|---:|
| chromium | 32 | 26 | 6 |

## 8. Issues by severity

Full list with classification and suspected source: [BUGS_AND_ISSUES.md](BUGS_AND_ISSUES.md).

### Critical (0)

_None._

### High (0)

_None._

### Medium (3)

- **RESP-BUYER-430** (buyer): On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container. _[Application defect]_
- **RESP-BUYER-390** (buyer): On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container. _[Application defect]_
- **RESP-BUYER-375** (buyer): On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container. _[Application defect]_

### Low (2)

- **BUYER-DASH-01** (buyer): The header shows a "Post Property" button to a signed-in buyer. Buyers cannot post: the link goes to /dashboard/property/new, which sends buyers back to the home page, so the button does nothing useful. _[Application defect]_
- **BUYER-PUB-01** (buyer): The buyer menu offers "Public Profile", but the page answers "Profile not found" because public profiles exist only for owners, agents, builders and service providers. The admin dashboard has the same dead link (ADMIN-NAV-14A and 14B). _[Application defect]_

## 9. Security assessment

9 of 9 authentication and permission scenarios passed. None failed. Details: [SECURITY_TEST_REPORT.md](SECURITY_TEST_REPORT.md).

## 10. Responsive UI assessment

5 of 8 size-by-role scenarios passed. Details and screenshots: [RESPONSIVE_UI_REPORT.md](RESPONSIVE_UI_REPORT.md).

## 11. Build and existing test results

```
dist/assets/MicrositeBuilder-CsZPBQEQ.js              94.40 kB │ gzip:  29.92 kB
dist/assets/PropertyMappingPage-PQdHSbny.js          105.13 kB │ gzip:  31.45 kB
dist/assets/proxy-BkZINAft.js                        124.87 kB │ gzip:  40.87 kB
dist/assets/index-C1ZeWNo1.js                        315.20 kB │ gzip: 101.32 kB
dist/assets/Overview-DDw6RMBm.js                     400.05 kB │ gzip: 116.47 kB
✓ built in 17.20s
```

```
# tests 75
# pass 74
# fail 1
```
## 12. Overall assessment

**Sound, with minor issues.** 26 of 32 executed end-to-end scenarios passed.

Not covered by this run (so nothing here says they work): file downloads and exports (no export feature was found besides the Excel import template); live link previews and any third-party integration (maps, payments, AI assistant: no keys are configured in the test environment); real email or SMS delivery (none exists in the product); load and performance; screen-reader behaviour beyond the accessible-name checks; bulk import with a real Excel workbook (the page and the upload rules were checked; the import engine has its own server tests); the plot-map editor and the microsite builder canvas (covered by the earlier server and unit tests, not by browser tests here).

## 13. Recommended next actions

1. **Medium**: Change .section and .section-sm to padding-block (or padding: 68px 20px) so the container keeps its side padding. (RESP-BUYER-430)
2. **Medium**: Change .section and .section-sm to padding-block (or padding: 68px 20px) so the container keeps its side padding. (RESP-BUYER-390)
3. **Medium**: Change .section and .section-sm to padding-block (or padding: 68px 20px) so the container keeps its side padding. (RESP-BUYER-375)
4. **Low**: Show the Post Property button only to roles that can post (owner, agent, builder, admin), or send a buyer to a page that explains how to become an owner. (BUYER-DASH-01)
5. **Low**: Hide the Public Profile link for buyers and admins, or serve a basic profile page for them. (BUYER-PUB-01)
6. **Informational**: Show role-specific wording; for buyers keep only name, mobile, city and password. (BUYER-ACC-04)

Fixes were not made during testing. Each is a separate step once approved, followed by re-running the affected scenarios.

## 14. How to run and rebuild

```
cd client
npm run test:e2e:chromium     # whole suite in Chromium (starts API, builds and serves the client, seeds a local test database)
npm run test:e2e              # all three browsers (Firefox and WebKit run the tagged scenarios)
npm run test:e2e:report       # open the HTML report
npm run test:e2e:reports      # rebuild docs/qa from the last run
```

Requires a local MongoDB on 127.0.0.1:27017. Nothing reads `server/.env`.
