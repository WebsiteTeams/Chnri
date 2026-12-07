# QA application inventory

Written from the code, before any test was written. Where the documentation and the code disagree, the code is followed. Nothing here was assumed from earlier documents.

## 1. Project architecture

| Part | Technology | Where |
|---|---|---|
| Front end | React 18, Vite 5, React Router 6, Framer Motion, Recharts, plain CSS (some Tailwind). Single-page app; every page is lazy-loaded. | `client/` |
| Back end | Node 22, Express 4, Mongoose 8, Zod for input checks (a failed check answers HTTP 422), `express-rate-limit`, `multer` for uploads. | `server/` |
| Database | MongoDB (Atlas in `server/.env`; the tests use a throwaway local database and never read that file). | `server/src/models` |
| Files | Images in MongoDB GridFS; verification documents encrypted with AES-GCM and served only through authorised routes. | `server/src/utils/fileCrypto.js`, `fileStore.js` |
| Package managers | npm in `client/` and in `server/`. There is no root `package.json`. | |
| Hosting hints | Client on Vercel (`client/vercel.json`), server on Render (the client's fallback API address). Not used by the tests. | |

The browser talks to the API over HTTPS/JSON with `Authorization: Bearer <token>`. The client's API address comes from `VITE_API_URL`.

## 2. Authentication flow

1. `POST /api/auth/login` takes email or mobile, password and an optional `role` (the tab chosen on the login page). Naming the wrong role answers 403 "registered as …".
2. A signed JWT (7 days) is returned and stored in the browser's `localStorage` as `rni_token`. Every request sends it. On start the app calls `GET /api/auth/me`; a 401 clears the token and sends the person to `/login?expired=1`.
3. Changing the password stamps `passwordChangedAt`, so every older token stops working at once.
4. Failed sign-ins are counted in MongoDB: 5 per address in an hour blocks the address; 10 per account pauses the account for 15 minutes (except from an address that has signed in to it before).
5. Account states: `status` active or suspended (suspended is refused at sign-in and on every request); `approvalStatus` pending, approved or rejected (every account except a buyer starts pending; only approved lister accounts can post).
6. Employees are created by an admin with a one-time temporary password. Until it is replaced, every request except password change is refused (`PASSWORD_CHANGE_REQUIRED`) and the app sends the employee to `/staff/profile?first=1`.
7. Registration: `POST /api/auth/register` for buyer, owner, agent, builder, service. Duplicate email or mobile answers 409.

## 3. User roles (from the code)

Portal roles, `User.role` in `server/src/models/User.js`:

| Role | Notes |
|---|---|
| `buyer` | No dashboard shell. Uses `/account/*` pages and the header menu. |
| `owner` | Posts own properties. |
| `agent` | As owner, plus KYC and RERA verification. |
| `builder` | As owner, plus projects and company verification. |
| `service` | Service provider: listings, microsites, own verification. |
| `admin` | Full access. There is only one admin level; no separate "super admin". |
| `employee` | Staff member. Sees only the users assigned to them, by type (`managedPortals`: owner, agent, builder, service) or by name (`assignedUsers`). Works from the Staff Portal at `/staff`. |

Rental management roles (`server/src/models/rental.js`, `server/src/services/rental/access.js`). These are not portal roles: they come from owning a rental organization or being an accepted team member of one.

| Role | Permissions |
|---|---|
| Organization owner | All of them |
| manager | property.edit, structure.edit, bed.status, bed.maintenance, pricing.view, activity.view, lead.view/manage, booking.view/manage, tenant.view/manage/documents/verify |
| warden | bed.status, bed.maintenance, booking.view, tenant.view/manage |
| accountant | pricing.view, activity.view, booking.view, tenant.view |
| receptionist | pricing.view, lead.view/manage, booking.view/manage, tenant.view/manage/documents |
| maintenance | bed.maintenance |
| security | none (can only see the properties assigned to them) |

The platform admin can reach every organization. Tenants are records inside an organization; they do not sign in, so there is no tenant role to test.

## 4. Front-end routes

Public: `/`, `/login`, `/register`, `/register/{owner,buyer,agent,builder,service}`, `/properties`, `/property/:idOrSlug`, `/projects`, `/project/:idOrSlug`, `/agents`, `/builders`, `/profile/:id`, `/services`, `/service/:idOrSlug` (own header and footer, the service microsite), `/site/:slug` (property microsite), `/embed/map/:propertyId`, `/property-microsite` (static demo), `/about`, `/contact`, `*` (404).

Signed in, any role: `/account/{shortlist,settings,visits,enquiries}`, `/rentals/*` (guards itself; an employee is sent to `/staff`).

Dashboard `/dashboard` (owner, agent, builder, service, admin; an employee is carried to the matching `/staff` page): `properties`, `property/new`, `property/import`, `property/imports`, `property/:id/{edit,status,units}`, `property/:id/mapping`, `microsites`, `microsites/new`, `microsites/:id/build`, `projects`, `project/new`, `project/:id/edit`, `services`, `service/new`, `service/:id/edit`, `leads`, `visits`, `favorites`, `profile`, `agent/verification` (agent), `builder/verification` (builder), `service/verification` (service).

Admin (`/dashboard/admin/…`): `employees` and `home-page` (admin only); `users`, `users/:id`, `properties`, `properties/:id`, `projects`, `projects/:id/verification`, `services`, `leads`, `microsites`, `agents`, `agents/:id`, `builders`, `builders/:id`, `service-providers`, `service-providers/:id`, `audit-log` (admin and employee).

Staff Portal (`/staff`, employees only; admin is sent to `/dashboard/admin`): `login`, index, `users`, `users/:id`, `user-verification`, `properties-under-verification`, `properties`, `properties/:id`, `leads`, `history`, `audit-log`, `profile`, `agents`, `builders`, `service-providers` (and their `/:id`), `projects`, `projects/:id/verification`.

Rental management (`/rentals`): index, `properties`, `properties/new`, `properties/:id`, `properties/:id/edit`, `leads`, `leads/:id`, `tenants`, `tenants/:id`, `bookings`, `team`, `settings`, `platform` (admin).

## 5. Back-end API modules

25 route files mounted in `server/src/app.js` (about 290 endpoints):

| Mount | File | Endpoints | Access |
|---|---|---:|---|
| `/api/auth` | auth.routes | 5 | public / signed in |
| `/api/properties` | property, property-documents, property-units | 27 | public reads; lister writes |
| `/api/property-imports` | property-import | 8 | owner, agent, builder, admin |
| `/api/microsites` | microsite | 16 | lister writes; public reads of published |
| `/api/plot-maps` | plotmap | 13 | lister; public reads of published |
| `/api/projects` | project | 14 | public reads of verified; builder/admin writes |
| `/api/services` | service | 10 | public reads of active; service/admin writes |
| `/api/leads` | lead | 7 | public create; recipient reads |
| `/api/users` | user | 2 | public profiles |
| `/api/agent`, `/api/builder` | agent, builder | 6 + 6 | the role itself |
| `/api/service-provider` | service-provider | 8 | service only |
| `/api/admin/properties` | admin-properties | 8 | admin, employee (scoped) |
| `/api/admin` | admin, admin-service-providers, admin-home | 51 + 15 + 3 | admin, employee (scoped); some admin only |
| `/api/stats`, `/api/home` | stats, home | 2 + 1 | public / signed in |
| `/api/bots` | bot | 22 | assistants (AI key not configured in tests) |
| `/api/upload` | upload | 1 | uploader roles |
| `/api/rentals` | rental, rental-crm | 33 + 38 | organization members by permission; admin |

## 6. Feature modules

1. Public marketplace: properties, projects, agents, builders, services, search and filters, comparison, shortlist.
2. Property posting and verification: seven-step form, documents, review queue, approve/publish, availability lifecycle.
3. Bulk property import and multiple units.
4. Property microsites and the builder; plot and flat maps.
5. Builder projects, with document-backed verification.
6. Agent and builder verification (KYC, RERA, company documents).
7. Service providers: registration wizard, verification, review with assignment, listings, service microsite, enquiries.
8. Leads / CRM and site visits.
9. Rental management: organizations, team and permissions, properties with floors, rooms and beds, enquiries, tenants, bookings, stays.
10. Administration: users, employees and scope, moderation, home page lists (featured and trending projects, elite properties), audit log.
11. Staff Portal for employees.
12. Notifications, assistants (property, search, document, EMI bots).

## 7. Dashboard structure

Portal dashboard: fixed sidebar (Menu, Account, and an Admin or Employee Portal section when the role has one), top bar with the portal title, notification bell and a profile menu. A pending account sees an "Under Verification" notice; a rejected account sees a rejection notice. Staff Portal: its own sidebar and top bar. Rental management: its own sidebar, an organization picker and a property picker. Buyers have no shell.

## 8. Existing test coverage before this work

- Server (`npm test` in `server/`): 289 `node:test` tests in 12 files (API, bulk import, login throttle, microsites, phase 1 security, plot maps, properties, rental, rental tenancy, secrets, service provider, home page). They exercise the real Express app on a throwaway local database.
- Client (`npm test` in `client/`): 75 unit tests in 14 files for pure logic (forms, features, details, publishing, carousel, rental and service helpers).
- Browser: only throwaway Playwright scripts used while building features. No saved, repeatable browser suite existed.

## 9. Missing coverage this suite addresses

Role-by-role dashboards and every sidebar link; sign-in for every role through the real form; role-based access to every protected page and to sensitive APIs; cross-user data isolation; the service provider journey end to end in a browser; public pages and the public/private data boundary; eight screen sizes.

## 10. Still not covered

Real email/SMS (the product has none), payments (none), third-party maps, a configured AI assistant, load and performance, screen-reader testing, the Excel import engine with real workbooks and the plot-map and microsite builder canvases in a browser, file downloads, and anything on a deployed environment.
