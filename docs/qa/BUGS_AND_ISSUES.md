# Bugs and issues

_Generated 2026-12-06 16:01 UTC from `client/tests/e2e/reports/results.json`. Every failed scenario, with severity and what kind of problem it is._

Categories: **Critical** authentication bypass, unauthorized data access or data corruption; **High** a core workflow or a role permission is broken; **Medium** partly broken, or a validation or functional problem; **Low** a small interface problem; **Informational** an observation. Each failure is also classified as an application defect, a test problem, a test environment problem, missing credentials or data, an external integration failure, or a browser limitation. A test is marked *Blocked*, not failed, when something it needs is missing.

| Severity | Count |
|---|---:|
| Critical | 0 |
| High | 0 |
| Medium | 3 |
| Low | 2 |
| Informational | 1 |

## Medium (3)

| ID | Role | Where | What went wrong | Classification | Suspected source |
|---|---|---|---|---|---|
| RESP-BUYER-430 | buyer | `key pages` | On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container. | Application defect | `client/src/styles/globals.css lines 136-138 (.section and .section-sm)` |
| RESP-BUYER-390 | buyer | `key pages` | On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container. | Application defect | `client/src/styles/globals.css lines 136-138 (.section and .section-sm)` |
| RESP-BUYER-375 | buyer | `key pages` | On phone widths the headings and cards of every buyer account page touch the screen edge. The pages use class="container section"; the .section rule sets padding: 68px 0, which removes the 20px side padding that .container sets, so there is no side margin once the screen is narrower than the container. | Application defect | `client/src/styles/globals.css lines 136-138 (.section and .section-sm)` |

## Low (2)

| ID | Role | Where | What went wrong | Classification | Suspected source |
|---|---|---|---|---|---|
| BUYER-DASH-01 | buyer | `/` | The header shows a "Post Property" button to a signed-in buyer. Buyers cannot post: the link goes to /dashboard/property/new, which sends buyers back to the home page, so the button does nothing useful. | Application defect | `client/src/components/Navbar.jsx (the Post Property button, lines 72 and 146)` |
| BUYER-PUB-01 | buyer | `/profile/:id` | The buyer menu offers "Public Profile", but the page answers "Profile not found" because public profiles exist only for owners, agents, builders and service providers. The admin dashboard has the same dead link (ADMIN-NAV-14A and 14B). | Application defect | `client/src/components/Navbar.jsx (account menu, Public Profile link); server/src/routes/user.routes.js (GET /users/:id)` |

## Informational (1)

| ID | Role | Where | What went wrong | Classification | Suspected source |
|---|---|---|---|---|---|
| BUYER-ACC-04 | buyer | `/account/settings` | The Account settings page a buyer sees says the profile "directly affects how many enquiries you get" and asks them to say "what you specialise in". That wording is written for listers. | Application defect | `client/src/pages/dashboard/Profile.jsx (headings and hints of the profile form)` |

