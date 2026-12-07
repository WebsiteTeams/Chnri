# Buyer: QA report

_Generated 2026-12-06 16:01 UTC from `client/tests/e2e/reports/results.json`. Chromium results; Firefox and WebKit results for this role are listed in section 6._

## 1. Role overview

| | |
|---|---|
| Role | Buyer |
| Dashboard route | `/account/* (no dashboard shell)` |
| Test account | buyer@qa.test |
| Login status | Pass (AUTH-BUYER-01) |
| Permission summary | Enquire, shortlist, book site visits, manage own account. Cannot post or manage anything. |
| Accessible modules | My Enquiries, My Site Visits, Shortlist, Account Settings, Rental Management (only as a team member) |

## 2. Feature-wise test results

### Authentication

| Test ID | Feature | Test scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| AUTH-BUYER-01 | Authentication | Valid login | Signing in with correct details lands on / and keeps the person signed in | As expected | Pass |
| AUTH-BUYER-02 | Authentication | Wrong password is refused | An error is shown, the page stays on /login, no session is created | As expected | Pass |
| AUTH-BUYER-03 | Authentication | Wrong account-type tab is refused | Using the owner tab for a buyer account is refused with a clear message | As expected | Pass |
| AUTH-BUYER-04 | Authentication | Session persists after refresh | After a page refresh the person is still signed in | As expected | Pass |
| AUTH-BUYER-05 | Authentication | Logout, direct address and Back | After logout the protected address asks for sign-in, and Back does not bring the page back | As expected | Pass |

### Dashboard

| Test ID | Feature | Test scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| BUYER-DASH-01 | Signed-in navigation | Account menu | The header shows the buyer's menu with My Enquiries, Site Visits, Shortlist, Account Settings and Log out, and no dashboard link | Error: expect(locator).toHaveCount(expected) failed \| Locator:  getByRole('link', { name: 'Post Property' }) \| Expected: 0 | FAIL |

### Navigation

| Test ID | Feature | Test scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| BUYER-NAV-01 | Navigation: My Enquiries | Menu item, refresh and direct address | "My Enquiries" opens /account/enquiries; refresh and a direct visit keep the buyer there | As expected | Pass |
| BUYER-NAV-02 | Navigation: My Site Visits | Menu item, refresh and direct address | "My Site Visits" opens /account/visits; refresh and a direct visit keep the buyer there | As expected | Pass |
| BUYER-NAV-03 | Navigation: Shortlist | Menu item, refresh and direct address | "Shortlist" opens /account/shortlist; refresh and a direct visit keep the buyer there | As expected | Pass |
| BUYER-NAV-04 | Navigation: Account Settings | Menu item, refresh and direct address | "Account Settings" opens /account/settings; refresh and a direct visit keep the buyer there | As expected | Pass |
| BUYER-PUB-01 | Navigation: Public Profile | The "Public Profile" menu item opens a profile | The menu entry leads to the buyer's public profile page, not to a "Profile not found" message | Error: expect(locator).toBeVisible() failed \| Locator: getByRole('heading', { level: 1 }) \| Expected: visible | FAIL |

### Features

| Test ID | Feature | Test scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| BUYER-ACC-01 | Account settings | Account page shows the person's details | Name, role and email are shown, and the profile completion bar is present | As expected | Pass |
| BUYER-ACC-02 | Account settings | Update the profile | Changing "About" and saving shows "Profile updated" and the new text is still there after a reload; the API agrees | As expected | Pass |
| BUYER-ACC-03 | Account settings | Profile validation | A mobile number that is not 10 digits is refused with a message and nothing changes | As expected | Pass |
| BUYER-ACC-04 | Account settings | Wording suits a buyer | The account page does not tell a buyer that their profile "affects how many enquiries you get" or asks what areas they "specialise in" | Error: expect(received).not.toMatch(expected) \| Expected pattern: not /how many enquiries you get\|what you specialise in/i \| Received string:      "Account settings | FAIL |
| BUYER-ENQ-01 | Enquiries | A signed-in buyer's enquiry is prefilled and tracked | The enquiry form is prefilled with the buyer's name; after sending, the enquiry appears under My Enquiries | As expected | Pass |
| BUYER-FAV-01 | Shortlist | Add to and remove from the shortlist | A shortlisted property appears on the Shortlist page and disappears when removed | As expected | Pass |
| BUYER-PW-01 | Password | Change password through Account settings | The password change form saves, the new password signs in, the old one no longer does | As expected | Pass |
| BUYER-RENT-01 | Rental management | Rental management for a buyer without a team | The page opens and says there is no organization; a buyer cannot create one | As expected | Pass |
| BUYER-VISIT-01 | Site visits | Site visits page | The page opens with its heading and either visits or an empty message | As expected | Pass |

### Permissions and data isolation

| Test ID | Feature | Test scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| BUYER-PERM-01 | Buyer permissions | A buyer cannot post or manage anything | Posting properties, projects, services, imports, microsites and every admin route refuse a buyer | As expected | Pass |
| ISO-BUYER-01 | Data isolation | A buyer sees only their own shortlist, enquiries and visits | Another user's shortlist and leads are not reachable, and a buyer cannot read the admin or listing management APIs | As expected | Pass |
| RBAC-API-BUYER | Access control: API | 41 endpoints called directly as buyer | Endpoints this role may use are not refused (not 401/403); all others answer 401 (no sign-in) or 403 | As expected | Pass |
| RBAC-UI-BUYER | Access control: pages | Every protected address, opened directly as buyer | Pages this role may use open; every other protected page turns the person away (sign-in page, home, or their own dashboard) | As expected | Pass |

### Responsive layout

| Test ID | Feature | Test scenario | Expected result | Actual result | Status |
|---|---|---|---|---|---|
| RESP-BUYER-375 | Responsive: Mobile 375×812 | Pages at 375×812 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) \| /account/shortlist: the main heading starts 0px from the screen edge (no side margin) \| /account/settings: the main heading starts 0px from the screen edge (no side margin) | FAIL |
| RESP-BUYER-390 | Responsive: Mobile 390×844 | Pages at 390×844 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) \| /account/shortlist: the main heading starts 0px from the screen edge (no side margin) \| /account/settings: the main heading starts 0px from the screen edge (no side margin) | FAIL |
| RESP-BUYER-430 | Responsive: Mobile 430×932 | Pages at 430×932 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) \| /account/shortlist: the main heading starts 0px from the screen edge (no side margin) \| /account/settings: the main heading starts 0px from the screen edge (no side margin) | FAIL |
| RESP-BUYER-768 | Responsive: Tablet 768×1024 | Pages at 768×1024 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | As expected | Pass |
| RESP-BUYER-1024 | Responsive: Tablet 1024×768 | Pages at 1024×768 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | As expected | Pass |
| RESP-BUYER-1366 | Responsive: Desktop 1366×768 | Pages at 1366×768 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | As expected | Pass |
| RESP-BUYER-1440 | Responsive: Desktop 1440×900 | Pages at 1440×900 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | As expected | Pass |
| RESP-BUYER-1920 | Responsive: Desktop 1920×1080 | Pages at 1920×1080 | No sideways scrolling, no broken images in view, a way to navigate, no empty pages | As expected | Pass |

## 3. Role-wise test summary

| Total | Passed | Failed | Blocked | Not executed | Pass % |
|---:|---:|---:|---:|---:|---:|
| 32 | 26 | 6 | 0 | 0 | 81.3% |

Pass percentage = Passed / (Passed + Failed) × 100. Blocked and not-executed cases are left out of the denominator.

## 4. Failed test details

#### BUYER-DASH-01: Signed-in navigation › Account menu
- **Page / route:** `/`
- **Steps to reproduce:** start the app (`npm run test:e2e:chromium -- -g "BUYER-DASH-01"` runs this exact scenario). The scenario: account menu.
- **Expected:** The header shows the buyer's menu with My Enquiries, Site Visits, Shortlist, Account Settings and Log out, and no dashboard link
- **Actual:** Error: expect(locator).toHaveCount(expected) failed | Locator:  getByRole('link', { name: 'Post Property' }) | Expected: 0
- **Severity:** Low · **Classification:** Application defect
- **Screenshot:** `client/tests/e2e/reports/artifacts/roles-buyer--BUYER-DASH-01-ca759-n-navigation-›-Account-menu-chromium/test-failed-1.png`
- **Trace:** `client/tests/e2e/reports/artifacts/roles-buyer--BUYER-DASH-01-ca759-n-navigation-›-Account-menu-chromium/trace.zip`
- **Suspected source:** `client/src/components/Navbar.jsx (the Post Property button, lines 72 and 146)`
- **Note:** The header shows a "Post Property" button to a signed-in buyer. Buyers cannot post: the link goes to /dashboard/property/new, which sends buyers back to the home page, so the button does nothing useful.

#### BUYER-PUB-01: Navigation: Public Profile › The "Public Profile" menu item opens a profile
- **Page / route:** `/profile/:id`
- **Steps to reproduce:** start the app (`npm run test:e2e:chromium -- -g "BUYER-PUB-01"` runs this exact scenario). The scenario: the "public profile" menu item opens a profile.
- **Expected:** The menu entry leads to the buyer's public profile page, not to a "Profile not found" message
- **Actual:** Error: expect(locator).toBeVisible() failed | Locator: getByRole('heading', { level: 1 }) | Expected: visible
- **Severity:** Low · **Classification:** Application defect
- **Screenshot:** `client/tests/e2e/reports/artifacts/roles-buyer--BUYER-PUB-01--07f5a-e-menu-item-opens-a-profile-chromium/test-failed-1.png`
- **Trace:** `client/tests/e2e/reports/artifacts/roles-buyer--BUYER-PUB-01--07f5a-e-menu-item-opens-a-profile-chromium/trace.zip`
- **Suspected source:** `client/src/components/Navbar.jsx (account menu, Public Profile link); server/src/routes/user.routes.js (GET /users/:id)`
- **Note:** The buyer menu offers "Public Profile", but the page answers "Profile not found" because public profiles exist only for owners, agents, builders and service providers. The admin dashboard has the same dead link (ADMIN-NAV-14A and 14B).

#### BUYER-ACC-04: Account settings › Wording suits a buyer
- **Page / route:** `/account/settings`
- **Steps to reproduce:** start the app (`npm run test:e2e:chromium -- -g "BUYER-ACC-04"` runs this exact scenario). The scenario: wording suits a buyer.
- **Expected:** The account page does not tell a buyer that their profile "affects how many enquiries you get" or asks what areas they "specialise in"
- **Actual:** Error: expect(received).not.toMatch(expected) | Expected pattern: not /how many enquiries you get|what you specialise in/i | Received string:      "Account settings
- **Severity:** Informational · **Classification:** Application defect
- **Screenshot:** `client/tests/e2e/reports/artifacts/roles-buyer--BUYER-ACC-04--0862d-ngs-›-Wording-suits-a-buyer-chromium/test-failed-1.png`
- **Trace:** `client/tests/e2e/reports/artifacts/roles-buyer--BUYER-ACC-04--0862d-ngs-›-Wording-suits-a-buyer-chromium/trace.zip`
- **Suspected source:** `client/src/pages/dashboard/Profile.jsx (headings and hints of the profile form)`
- **Note:** The Account settings page a buyer sees says the profile "directly affects how many enquiries you get" and asks them to say "what you specialise in". That wording is written for listers.

#### RESP-BUYER-375: Responsive: Mobile 375×812 › Pages at 375×812
- **Page / route:** `key pages`
- **Steps to reproduce:** start the app (`npm run test:e2e:chromium -- -g "RESP-BUYER-375"` runs this exact scenario). The scenario: pages at 375×812.
- **Expected:** No sideways scrolling, no broken images in view, a way to navigate, no empty pages
- **Actual:** Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) | /account/shortlist: the main heading starts 0px from the screen edge (no side margin) | /account/settings: the main heading starts 0px from the screen edge (no side margin)
- **Severity:** Medium · **Classification:** Application defect
- **Screenshot:** `client/tests/e2e/reports/artifacts/responsive-responsive--RES-7c0df--375×812-›-Pages-at-375×812-chromium/test-failed-2.png`
- **Trace:** `client/tests/e2e/reports/artifacts/responsive-responsive--RES-7c0df--375×812-›-Pages-at-375×812-chromium/trace.zip`
- **Suspected source:** `client/src/styles/globals.css lines 136-138 (.section and .section-sm)`
- **Note:** On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container.

#### RESP-BUYER-390: Responsive: Mobile 390×844 › Pages at 390×844
- **Page / route:** `key pages`
- **Steps to reproduce:** start the app (`npm run test:e2e:chromium -- -g "RESP-BUYER-390"` runs this exact scenario). The scenario: pages at 390×844.
- **Expected:** No sideways scrolling, no broken images in view, a way to navigate, no empty pages
- **Actual:** Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) | /account/shortlist: the main heading starts 0px from the screen edge (no side margin) | /account/settings: the main heading starts 0px from the screen edge (no side margin)
- **Severity:** Medium · **Classification:** Application defect
- **Screenshot:** `client/tests/e2e/reports/artifacts/responsive-responsive--RES-30d53--390×844-›-Pages-at-390×844-chromium/test-failed-2.png`
- **Trace:** `client/tests/e2e/reports/artifacts/responsive-responsive--RES-30d53--390×844-›-Pages-at-390×844-chromium/trace.zip`
- **Suspected source:** `client/src/styles/globals.css lines 136-138 (.section and .section-sm)`
- **Note:** On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container.

#### RESP-BUYER-430: Responsive: Mobile 430×932 › Pages at 430×932
- **Page / route:** `key pages`
- **Steps to reproduce:** start the app (`npm run test:e2e:chromium -- -g "RESP-BUYER-430"` runs this exact scenario). The scenario: pages at 430×932.
- **Expected:** No sideways scrolling, no broken images in view, a way to navigate, no empty pages
- **Actual:** Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) | /account/shortlist: the main heading starts 0px from the screen edge (no side margin) | /account/settings: the main heading starts 0px from the screen edge (no side margin)
- **Severity:** Medium · **Classification:** Application defect
- **Screenshot:** `client/tests/e2e/reports/artifacts/responsive-responsive--RES-294af--430×932-›-Pages-at-430×932-chromium/test-failed-2.png`
- **Trace:** `client/tests/e2e/reports/artifacts/responsive-responsive--RES-294af--430×932-›-Pages-at-430×932-chromium/trace.zip`
- **Suspected source:** `client/src/styles/globals.css lines 136-138 (.section and .section-sm)`
- **Note:** On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container.

## 5. Permission testing

4 permission and data-isolation scenarios: 4 passed, 0 failed, 0 blocked.

| Test ID | What was tried | Expected | Actual | Status |
|---|---|---|---|---|
| BUYER-PERM-01 | Buyer permissions: A buyer cannot post or manage anything | Posting properties, projects, services, imports, microsites and every admin route refuse a buyer | As expected | Pass |
| ISO-BUYER-01 | Data isolation: A buyer sees only their own shortlist, enquiries and visits | Another user's shortlist and leads are not reachable, and a buyer cannot read the admin or listing management APIs | As expected | Pass |
| RBAC-API-BUYER | Access control: API: 41 endpoints called directly as buyer | Endpoints this role may use are not refused (not 401/403); all others answer 401 (no sign-in) or 403 | As expected | Pass |
| RBAC-UI-BUYER | Access control: pages: Every protected address, opened directly as buyer | Pages this role may use open; every other protected page turns the person away (sign-in page, home, or their own dashboard) | As expected | Pass |

The API checks call the server directly with this role's own session, without the interface, because hiding a link is not a security boundary.

## 6. UI and responsive results

| Screen | Result | Problems found | Screenshots |
|---|---|---|---|
| Mobile 375×812 | FAIL | Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) \| /account/shortlist: the main heading starts 0px from the screen edge (no side margin) \| /account/settings: the main heading starts 0px from the screen edge (no side margin) | `client/tests/e2e/reports/screens/buyer-375x812-_account_enquiries.png`<br>`client/tests/e2e/reports/screens/buyer-375x812-_account_settings.png`<br>`client/tests/e2e/reports/screens/buyer-375x812-_account_shortlist.png`<br>`client/tests/e2e/reports/screens/buyer-375x812-_account_visits.png` |
| Mobile 390×844 | FAIL | Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) \| /account/shortlist: the main heading starts 0px from the screen edge (no side margin) \| /account/settings: the main heading starts 0px from the screen edge (no side margin) | `client/tests/e2e/reports/screens/buyer-390x844-_account_enquiries.png`<br>`client/tests/e2e/reports/screens/buyer-390x844-_account_settings.png`<br>`client/tests/e2e/reports/screens/buyer-390x844-_account_shortlist.png`<br>`client/tests/e2e/reports/screens/buyer-390x844-_account_visits.png` |
| Mobile 430×932 | FAIL | Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin) \| /account/shortlist: the main heading starts 0px from the screen edge (no side margin) \| /account/settings: the main heading starts 0px from the screen edge (no side margin) | `client/tests/e2e/reports/screens/buyer-430x932-_account_enquiries.png`<br>`client/tests/e2e/reports/screens/buyer-430x932-_account_settings.png`<br>`client/tests/e2e/reports/screens/buyer-430x932-_account_shortlist.png`<br>`client/tests/e2e/reports/screens/buyer-430x932-_account_visits.png` |
| Tablet 768×1024 | Pass | none | none kept |
| Tablet 1024×768 | Pass | none | none kept |
| Desktop 1366×768 | Pass | none | none kept |
| Desktop 1440×900 | Pass | none | none kept |
| Desktop 1920×1080 | Pass | none | `client/tests/e2e/reports/screens/buyer-1920x1080-_account_enquiries.png`<br>`client/tests/e2e/reports/screens/buyer-1920x1080-_account_settings.png`<br>`client/tests/e2e/reports/screens/buyer-1920x1080-_account_shortlist.png`<br>`client/tests/e2e/reports/screens/buyer-1920x1080-_account_visits.png` |

## 7. Final role assessment

**Result: PASS WITH ISSUES.** 26 of 32 executed scenarios passed (81.3%).

| Critical | High | Medium | Low | Informational | Blocked |
|---:|---:|---:|---:|---:|---:|
| 0 | 0 | 3 | 2 | 1 | 0 |

**Recommended fixes, most serious first:**

- **Medium** RESP-BUYER-375: Change .section and .section-sm to padding-block (or padding: 68px 20px) so the container keeps its side padding. _(Application defect)_
- **Medium** RESP-BUYER-390: Change .section and .section-sm to padding-block (or padding: 68px 20px) so the container keeps its side padding. _(Application defect)_
- **Medium** RESP-BUYER-430: Change .section and .section-sm to padding-block (or padding: 68px 20px) so the container keeps its side padding. _(Application defect)_
- **Low** BUYER-DASH-01: Show the Post Property button only to roles that can post (owner, agent, builder, admin), or send a buyer to a page that explains how to become an owner. _(Application defect)_
- **Low** BUYER-PUB-01: Hide the Public Profile link for buyers and admins, or serve a basic profile page for them. _(Application defect)_
- **Informational** BUYER-ACC-04: Show role-specific wording; for buyers keep only name, mobile, city and password. _(Application defect)_

