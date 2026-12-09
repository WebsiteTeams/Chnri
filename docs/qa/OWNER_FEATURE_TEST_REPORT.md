# Owner section: feature test report

**Date:** 7 December 2026 · **Browser:** Chromium (Playwright), desktop, plus responsive sizes down to 375 px
**Environment:** local build and API with a freshly seeded local database (`rni_e2e`). The live database was not used.

## Result

**No application bugs were found.** 91 tests ran: 88 passed. The other 3 failed because of mistakes in the test scripts; the behaviour they check was re-tested with corrected temporary tests and works.

## Feature by feature

| # | Feature | What was checked | Result |
|---|---|---|---|
| 1 | Registration | Page validation; full 3-step wizard to the pre-filled posting form; new account shows "under verification"; staff can approve a new owner | Pass |
| 2 | Login and session | Valid and wrong password, wrong account-type tab, refresh, logout and Back | Pass |
| 3 | Dashboard | Loads, title, sidebar links, profile menu, notifications, sign out, figures match the API | Pass |
| 4 | Sidebar navigation | All 11 links: click, back, forward, refresh, direct address | Pass |
| 5 | My Properties | List and count; delete with Cancel and Confirm | Pass |
| 6 | Post Property | Missing title blocked; declaration required and nothing saved without it; full submission; stays private until approved | Pass |
| 7 | Photos and documents | Upload one photo and one PDF while posting; both appear on the saved listing | Pass |
| 8 | Edit and verification status | Edit title; status page | Pass |
| 9 | Units | Add, change availability (kept after reload), delete | Pass |
| 10 | Bulk import | Template download, check workbook, confirm, listing created, shown in history | Pass |
| 11 | Microsites | List and templates; create, publish, open publicly, unpublish | Pass |
| 12 | Leads | List; log follow-up; move through every stage; mark booked | Pass |
| 13 | Site visits | Confirm, mark done, decline | Pass |
| 14 | Shortlist | Add and remove | Pass |
| 15 | Bank auctions | Plan and quota, full form, drafts, validation, documents, corrections and resubmission, edits to live listings, privacy, bank official (11 tests) | Pass |
| 16 | Rental management | Menu link and entry page; create an organization | Pass |
| 17 | Account and public profile | View, update, mobile-number validation | Pass |
| 18 | Public enquiry | One enquiry creates one lead for the right owner | Pass |
| 19 | Security | Protected pages and 41 API endpoints refuse an owner; another owner's listings and leads cannot be read or changed; approval and featured flags cannot be forced | Pass |
| 20 | Screen sizes | 8 sizes from 1920×1080 to 375×812 | Pass |

## The 3 failures (test scripts, not the app)

| Test | Why it failed | Re-test |
|---|---|---|
| OWNER-PROP-03 (declaration) | The message appears twice (pop-up and under the field); the test expects one match (`helpers/shared-suites.ts:72`) | Message shown, nothing saved |
| OWNER-LEAD-02 (lead stages) | Sends the stage `closed`, which does not exist, so the API answers 422 "invalid" before the expected 403/404 (`helpers/shared-suites.ts:228`) | Another owner gets 403 |
| ISO-OWNER-02 (lead privacy) | Sends the wrong field names (`note`, `stage` instead of `text`, `status`), again giving 422 (`security/rbac-api.spec.ts:127-128`) | Another owner gets 403 on read, note, stage and booking |

## Things to know

- **Slow loading under parallel load:** 11 further tests failed on the first pass (spinners over 20 s, page timeouts) with several tests running at once. All 11 passed when run one at a time. This was a local machine, so it says little about production speed.
- **Not covered:** Firefox and Safari, the plot/flat mapping editor, microsite section editing, real email or SMS delivery, and day-to-day rental work (rooms, tenants, bookings) beyond navigation.
- The 9 extra tests (features 1, 6, 7, 9, 10, 11, 12, 13 and 16) were temporary and were removed after the run.
