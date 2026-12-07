# Security test report

_Generated 2026-12-06 16:01 UTC from `client/tests/e2e/reports/results.json`. Authentication, role-based access control and data isolation, across every role._

Scope: sign-in and session handling, every protected page opened directly as every role, every sensitive API endpoint called directly as every role (the interface is bypassed), cross-user data isolation, private document access, forged tokens, throttling, and what the public pages and APIs reveal.

| Total | Passed | Failed | Blocked | Not executed | Pass % |
|---:|---:|---:|---:|---:|---:|
| 9 | 9 | 0 | 0 | 0 | 100.0% |

## Results by role

| Role | Scenarios | Passed | Failed | Blocked |
|---|---:|---:|---:|---:|
| Buyer | 9 | 9 | 0 | 0 |

## Failed security scenarios

_No security scenario failed._

## All security scenarios

| Test ID | Role | Scenario | Expected | Status |
|---|---|---|---|---|
| AUTH-BUYER-01 | buyer | Authentication: Valid login | Signing in with correct details lands on / and keeps the person signed in | Pass |
| AUTH-BUYER-02 | buyer | Authentication: Wrong password is refused | An error is shown, the page stays on /login, no session is created | Pass |
| AUTH-BUYER-03 | buyer | Authentication: Wrong account-type tab is refused | Using the owner tab for a buyer account is refused with a clear message | Pass |
| AUTH-BUYER-04 | buyer | Authentication: Session persists after refresh | After a page refresh the person is still signed in | Pass |
| AUTH-BUYER-05 | buyer | Authentication: Logout, direct address and Back | After logout the protected address asks for sign-in, and Back does not bring the page back | Pass |
| BUYER-PERM-01 | buyer | Buyer permissions: A buyer cannot post or manage anything | Posting properties, projects, services, imports, microsites and every admin route refuse a buyer | Pass |
| RBAC-API-BUYER | buyer | Access control: API: 41 endpoints called directly as buyer | Endpoints this role may use are not refused (not 401/403); all others answer 401 (no sign-in) or 403 | Pass |
| ISO-BUYER-01 | buyer | Data isolation: A buyer sees only their own shortlist, enquiries and visits | Another user's shortlist and leads are not reachable, and a buyer cannot read the admin or listing management APIs | Pass |
| RBAC-UI-BUYER | buyer | Access control: pages: Every protected address, opened directly as buyer | Pages this role may use open; every other protected page turns the person away (sign-in page, home, or their own dashboard) | Pass |
