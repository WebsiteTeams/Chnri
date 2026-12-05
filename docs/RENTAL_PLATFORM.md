# Rental management platform: Phases 1 and 2

RNI Real Estate Portal · 5 December 2026

Rental management for PGs, hostels, apartments, flats and co-living spaces, built as a module of the RNI portal. **This release covers Phases 1 and 2**: organizations, team access, properties, floors, rooms and beds (Phase 1); enquiries, visits, tenants, identity documents, bookings, move-in, transfers and move-out (Phase 2). Money, complaints, operations, the tenant portal and public rental sites are not built yet. Nothing has been committed or deployed, and all testing used a local MongoDB.

The brief refers to an existing "RentOk" codebase. None was found; the decision was to build inside the RNI portal.

## 1. Existing architecture

| Layer | What the portal already has |
|---|---|
| Frontend | React 18, Vite, React Router, own design system (`styles/globals.css`), Framer Motion and Recharts installed |
| Backend | Express 4, Mongoose 8, Zod validation, multer uploads |
| Sign-in | JWT bearer tokens, bcrypt, shared sign-in limits, sessions end on password change |
| Roles | `owner`, `buyer`, `agent`, `builder`, `service`, `admin`, `employee`; employees see only assigned users |
| Listings | `Property` (public after verification and publishing), `PropertyUnit`, bulk import |
| Files | Public images in GridFS; legal documents encrypted in private storage |
| CRM | `Lead` (scoring, assignment, notes), `SiteVisit`, enquiry de-duplication (for marketplace listings) |
| Public sites | Property microsite builder, plot and flat maps |
| Messaging | In-app `Notification`; `Outbox` for email (needs SMTP) and WhatsApp (no provider connected) |
| Records | `AuditLog` for platform staff actions |

## 2. Feature gap report

| Module | Reusable today | Missing | Phase |
|---|---|---|---|
| 01 Property | Upload, images, validation | **Done in this release** | 1 |
| 02 Floor, room, bed | Nothing | **Done**, with occupancy history, room transfers and allocation | 1, 2 |
| 03 Lead CRM | Patterns only (see section 3) | **Done**, except a month-grid calendar (follow-ups are a dated list), scheduled reminders and online token payment | 2 |
| 04 Microsite | Builder, publishing, enquiry form | Rental property sites, live room and bed availability, reservation requests | 5 |
| 05 Tenant | Private encrypted documents | **Done**: registration, documents, identity check, agreement records, allocation, transfer, move-in, move-out, history. Missing: digital joining form (a signed copy can be uploaded), e-signature, payment ledger | 2, 3, 6 |
| 06 Rent and payments | Nothing | Invoices, payments, deposits, receipts, gateway and webhooks | 3 |
| 07 Accounting | Excel writer | Ledger, expenses, reports, PDF | 3 |
| 08 Complaints | Notifications | Complaints, tasks, attachments | 4 |
| 09 Staff | **Team invitations and roles (this release)** | Profiles, salary, tasks, vendors, attendance | 1, 4 |
| 10 Hostel operations | Nothing | Attendance, leave, visitors, food menu, announcements | 4 |
| 11 Tenant portal | Sign-in | The whole portal | 5 |
| 12 Notifications | In-app, email outbox | Templates, scheduled jobs, SMS, push, WhatsApp provider, retries | 4 |
| 13 Multi-property | **Organization, switchers, combined bed totals** | Global search, revenue, vacancy calendar, bulk notices | 6 |
| 14 Integrations | Nothing | E-signature, KYC, police verification, insurance and others | 6 |
| SaaS management | Platform admin role, audit log | **Organization list and suspension done**; subscriptions, limits, revenue, analytics | 6 |

## 3. Database schema

All new collections, in `server/src/models/rental.js` and `rentalTenancy.js`. Existing collections are unchanged. Indexes are built when the server starts; no migration is needed.

| Collection | Main fields | Unique |
|---|---|---|
| `Organization` | name, owner, phone, email, status | owner |
| `OrganizationMember` | organization, email, user, role, allProperties, properties, status | organization + email |
| `RentalProperty` | organization, name, type, address, coordinates, contact, amenities, images, type-specific details, status, archivedAt, listing | |
| `Floor` | organization, property, number, name, description, status, roomCount | property + number |
| `Room` | organization, property, floor, number, category, sharing, capacity, bedCount, AC, facilities, images, rent, deposit, status | property + number (ignores case, spaces, hyphens) |
| `Bed` | organization, property, floor, room, number, category, rent, deposit, status, availableFrom, statusNote | room + number |
| `RentalActivity` | organization, property, tenant, actor, action, summary, changes | |
| `RentalLead` | property, contact, source, requirement, budget, stage, assignee, follow-up, notes, timeline | one open enquiry per phone and property; one per imported listing enquiry |
| `RentalVisit` | lead, property, time, status, notes, outcome | |
| `RentalTenant` | contact, personal details, address (encrypted), guardian, emergency contact, identity check, properties, status | organization + phone |
| `TenantDocument` | tenant, type, encrypted file reference | |
| `RentalBooking` | tenant, bed, move-in date, rent, deposit, token record, status | one open booking per bed and per tenant |
| `RentalStay` | tenant, bed, dates, how it ended, notice, rent, deposit, agreement record | one active stay per bed and per tenant |

`Bed` also records its open booking, current stay and vacating date. Identity (`RentalTenant`), occupancy (`RentalStay`) and, in Phase 3, money are kept as separate records.

**Why `RentalProperty` is separate from the listing `Property`.** A listing needs a price, goes through verification and becomes public. A rental property is private operational data with different types. Keeping them apart means no existing public query can expose it. A rental property can be started from the owner's listing and keeps a link to it; the listing is not changed, and later edits to either are not synchronised.

**Why enquiries and visits are not the existing `Lead` and `SiteVisit`.** The Phase 1 plan was to extend them; inspecting them showed it would leak and break. `Lead` appears in the platform admin's "All Enquiries", is visible to platform employees assigned to the receiver, and drives lead scoring and the follow-up assistant. `SiteVisit` requires a public listing. Rental enquiries are therefore separate, and enquiries from a property's linked listing can be imported (the originals stay where they are).

Not created yet: Invoice, Payment, Deposit, Expense, Ledger, Complaint, Task, attendance and the other later-phase records.

## 4. API

Base path `/api/rentals`. Every route needs a signed-in user. `:org` and `:pid` are ids.

| Method and path | Purpose | Permission |
|---|---|---|
| GET `/me` | Own organizations, roles, invitations | signed in |
| POST `/organizations` | Create (one per account) | approved owner, agent, builder or admin |
| PUT `/organizations/:org` | Edit | `org.manage` |
| GET `/organizations` · PUT `/organizations/:org/status` | List all; suspend or reactivate | platform admin |
| GET, POST `/organizations/:org/members` · PUT, DELETE `…/:id` | Team | `members.manage` |
| POST `/invitations/:id/accept` or `/decline` | Answer an invitation | the invited email |
| GET `/organizations/:org/summary` | Combined and per-property bed totals | member |
| GET `/organizations/:org/properties` | Search (`q`), filter (`type`, `status`, `archived`), `sort`, paginate | member |
| GET `/organizations/:org/listings` · POST `/organizations/:org/properties` | Prefill; create | `property.create` |
| GET `/properties/:pid` · `/board` | Detail; floors, rooms and beds | assigned |
| PUT `/properties/:pid` · `/status` | Edit; activate, deactivate, maintenance | `property.edit` |
| POST `/properties/:pid/archive` · `/restore` | Archive | `property.archive` |
| GET `/properties/:pid/activity` | History | `activity.view` |
| POST, PUT, DELETE `/properties/:pid/floors[/:id]`, `/rooms[/:id]`, `/beds/:id` | Structure | `structure.edit` |
| POST `/properties/:pid/rooms/:id/beds` | One bed, or `count` beds | `structure.edit` |
| POST `/properties/:pid/beds/:id/status` | Change bed status | `bed.status` or `bed.maintenance` |
| POST `/properties/:pid/bulk` | Preview (`dry_run`) or create floors, rooms and beds | `structure.edit` |

### Phase 2

All under `/organizations/:org`.

| Method and path | Purpose | Permission |
|---|---|---|
| GET `/leads`, `/leads-board`, `/agenda`, `/lead-insights`, `/leads/:id` | Search and filter, board, follow-ups and visits, analytics, detail | `lead.view` |
| POST `/leads` · PUT `/leads/:id` · POST `/leads/:id/stage`, `/notes`, `/visits` · PUT `/visits/:id` · GET `/assignees` | Manage enquiries and visits | `lead.manage` |
| GET, POST `/properties/:pid/listing-enquiries` | Import from the linked listing | `lead.manage` |
| GET `/tenants`, `/tenants/:id` · `/beds/:id/history` · `/stays` | Tenants, bed history, stays | `tenant.view` |
| POST `/tenants` · PUT `/tenants/:id` · POST `/leads/:id/tenant` | Register, edit, convert an enquiry | `tenant.manage` |
| GET, POST, DELETE `/tenants/:id/documents[/:doc]` · GET `…/file` | Identity documents | `tenant.documents` |
| POST `/tenants/:id/kyc` | Record the identity check | `tenant.verify` |
| GET `/vacancies` | Beds free to book or move into | `booking.manage` or `tenant.manage` |
| GET `/bookings` · POST `/bookings`, `/bookings/:id/cancel` | Bookings | `booking.view`, `booking.manage` |
| POST `/bookings/:id/check-in`, `/tenants/:id/move-in`, `/stays/:id/transfer`, `/stays/:id/move-out` | Occupancy | `tenant.manage` |
| POST, DELETE `/stays/:id/notice` · PUT `/stays/:id/agreement` | Notice, agreement record | `tenant.manage` |
| GET `/today` | Dashboard counts, by permission | member |

Setting rent, deposit or token amounts also needs `pricing.view`.

Errors: 401 not signed in; 403 role does not allow it, or organization suspended; 404 not yours or not found; 409 conflict; 422 invalid input with `fields`; 429 more than 600 changes in 10 minutes.

## 5. Pages and components

Workspace at `/rentals`, linked from the dashboard sidebar and the account menu.

| Address | Page |
|---|---|
| `/rentals` | Dashboard: totals, bed status, per-property occupancy |
| `/rentals/properties` | Search, filters, sorting, pagination |
| `/rentals/properties/new`, `/:id/edit` | Property form with type-specific fields |
| `/rentals/properties/:id` | Rooms and beds board, overview, history |
| `/rentals/leads` | Enquiries: board (drag or choose a stage), table, follow-ups, insights, import from listing |
| `/rentals/leads/:id` | Call, WhatsApp, stage, visits, notes, timeline, book a bed |
| `/rentals/tenants`, `/:id` | Tenant list; profile, current stay, bookings, documents, history |
| `/rentals/bookings` | Open bookings, living now, under notice, moved out |
| `/rentals/team` | Invitations, roles, property assignment |
| `/rentals/settings` | Organization details |
| `/rentals/platform` | Platform admin: all organizations |

Components in `client/src/rentals/`: `RentalLayout` (sidebar, organization and property switchers, notifications, invitations), `RoomBoard`, `BoardDialogs`, `OrganizationForm`, `Leads`, `LeadDetail`, `LeadDialogs`, `Tenants`, `TenantDetail`, `Bookings`, `AllocateDialog`, `StayActions`, `forms`. Shared rules in `client/src/utils/rental.js` and `rentalCrm.js`. Beds on the room board show who is staying or booked, offer booking or move-in, and show the bed’s history.

## 6. Roles and permissions

Enforced on the server (`services/rental/access.js`). Staff see only the properties assigned to them.

| Action | Owner / RNI admin | Property manager | Warden | Accountant | Receptionist | Maintenance | Security |
|---|---|---|---|---|---|---|---|
| View assigned properties, rooms, beds | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| See rent and deposit | ✓ | ✓ | | ✓ | ✓ | | |
| View history | ✓ | ✓ | | ✓ | | | |
| Edit property, floors, rooms, beds | ✓ | ✓ | | | | | |
| Block, unblock, maintenance | ✓ | ✓ | ✓ | | | | |
| Maintenance on and off only | ✓ | ✓ | ✓ | | | ✓ | |
| Add or archive properties, manage team and organization | ✓ | | | | | | |
| View and manage enquiries and visits | ✓ | ✓ | | | ✓ | | |
| View bookings | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| Make and cancel bookings | ✓ | ✓ | | | ✓ | | |
| View tenants | ✓ | ✓ | ✓ | ✓ | ✓ | | |
| Register tenants, move in, transfer, move out | ✓ | ✓ | ✓ | | ✓ | | |
| Open and upload identity documents | ✓ | ✓ | | | ✓ | | |
| Record the identity check | ✓ | ✓ | | | | | |

- RNI platform employees have no access to rental data. RNI admins have full access, and their changes are written to the platform audit log.
- Platform admins alone can suspend an organization.
- Tenant is not yet a role; tenants cannot sign in until the tenant portal (Phase 5).
- Full personal details (address, date of birth, guardian) go only to those who can manage tenants.
- When an RNI admin acts on an organization, the platform audit log records the action without tenant names or details.

## 7. Workflows

**Set up.** An approved owner, agent or builder creates an organization → adds a property (blank or from a listing) → bulk adds floors, rooms and beds, with a preview first → adjusts individual rooms and beds.

**Team.** The owner invites an email address with a role and properties → the person signs in with that address (any account type except RNI staff) → accepts under Rental Management. Access can be changed, disabled or removed at once.

**Beds.** Available, blocked and under maintenance are set by hand, with an optional note and "available from" date. Occupied and reserved cannot be set by hand: only bookings and stays write them.

**Safeguards.** A room never exceeds its capacity, including under simultaneous requests. A floor is removed only when empty. Occupied or reserved beds cannot be removed, and block room removal and property archiving. Bulk add never overwrites an existing room. Properties are archived, not deleted.

**Enquiry.** New → contacted → interested → visit scheduled → visit completed → token received → booked, or lost with a reason (a lost enquiry can be reopened). Visits move the stage forward. Only a booking or move-in marks an enquiry booked; cancelling the booking returns it to interested.

**Booking to move-in.** Enquiry → tenant record → booking (bed becomes reserved) → move-in from the booking (occupied). Walk-ins can move in without a booking.

**Notice and move-out.** Notice sets an expected date, and the bed can then be booked from that date. Move-out ends the stay and leaves the bed reserved if booked, otherwise available. Transfer ends one stay and starts another, keeping both in the history.

**Double allocation.** Every allocation first claims the bed in one conditional database update; unique indexes on open bookings and active stays back this up. Tested with simultaneous bookings and move-ins.

**Identity documents.** Encrypted in private storage, served only to permitted roles, every opening recorded. Changing identity or address proof resets the check. "Identity checked" means staff looked at the papers; it is not a government verification.

## 8. Subscription matrix (planned, not enforced)

There is no billing or plan limit yet; every organization has every feature in this release.

| Feature group | Starter | Professional | Premium |
|---|---|---|---|
| Property, floor, room, bed | ✓ | ✓ | ✓ |
| Tenants, basic rent and payments, basic reports | ✓ | ✓ | ✓ |
| Leads, microsite, online enquiries, staff, complaints, accounting, notifications, tenant portal | | ✓ | ✓ |
| Multi-property, advanced reports, analytics and automation, integrations, branding, advanced access | | | ✓ |

Limits should be stored per plan and editable by the platform admin, and checked in one server service.

## 9. Environment variables

None new. The existing `MONGODB_URI`, `MONGODB_DB`, `JWT_SECRET`, `CLIENT_URL`, `DOCUMENT_ENCRYPTION_KEY`, and `VITE_API_URL` for the client, apply.

## 10. External integrations needed later

None for Phases 1 and 2. Call and WhatsApp buttons only open the device’s own apps. Later phases need accounts and credentials from you: a payment gateway with webhooks (Phase 3); email (SMTP), SMS, WhatsApp Business and push providers (Phase 4); e-signature, KYC and any insurance or zero-deposit providers (Phase 6). A scheduler is needed for monthly invoices and reminders.

## 11. Test report

| Check | Result |
|---|---|
| Server tests, whole suite (local MongoDB) | 268 of 268 passed (50 rental tests, 25 of them for Phase 2) |
| Client tests | 62 of 62 passed |
| Client build | Succeeded |
| Lint for undefined names | No errors apart from rules of a plugin the lint setup does not load |
| Browser checks, Phase 2 (headless Chrome, local database) | 12 of 12 passed, no page errors; no sideways page scrolling at 320, 390, 768 and 1440 |
| Browser checks, Phase 1, repeated | 9 of 9 passed |

The Phase 2 tests cover cross-organization and cross-property access, role limits, duplicate enquiries and tenants, separation from marketplace enquiries, stage rules, encrypted address and documents, simultaneous bookings and move-ins, release of a bed when a later step fails, availability dates, notice and advance booking, transfer and bed history. Three older tests need something on `http://localhost:5173`; they ran against a small stand-in server.

## 12. Known limitations

- No rent invoices, payments, deposit refunds, ledger, complaints, attendance, tenant portal or public rental site.
- Token amounts are what staff say they received. Nothing is collected or verified.
- No automatic reminders: overdue follow-ups and due move-ins show on screen only. Assigning an enquiry sends an in-app notification.
- Follow-ups are a dated list covering the next two weeks, not a month calendar. The board shows 30 enquiries per stage.
- A booking whose move-in date passes stays open until someone moves the tenant in or cancels it.
- Allocation spans several records without a database transaction; failed steps are undone, but a server stop mid-request could leave a bed held and need manual correction.
- Tenant records cannot be deleted from the screens (individual documents can), and there is no retention rule.
- Email addresses are not verified at registration, so whoever holds the account for an invited address can accept. Check the address before inviting. No invitation email is sent.
- One organization per owner account; ownership cannot be transferred.
- Staff with a buyer account cannot upload property photos, because uploads are limited to lister and staff accounts.
- Room photos and facilities are stored; the room form edits facilities but not photos.
- Rental activity history has no retention rule.
- Bulk add runs without a database transaction; it removes what it wrote if a step fails, but a server stop mid-request could leave part of it.
- Not tested: Atlas, physical devices, other browsers, screen readers, large organizations.

## 13. Production checklist

1. Back up the database.
2. Review and commit the changes; deploy server and client together.
3. Confirm the new unique indexes were built (`organizations.owner`, `organizationmembers`, `floors`, `rooms`, `beds`, `rentalleads`, `rentaltenants`, `rentalbookings`, `rentalstays`). Protection against duplicates and double allocation relies on them.
4. Confirm `CLIENT_URL` and `VITE_API_URL`.
5. Smoke test with a test organization: create, bulk add, invite, accept, enquiry, booking, move-in, document upload and view, move-out, suspend, reactivate.
6. Confirm `DOCUMENT_ENCRYPTION_KEY` is set and backed up; without it tenant documents and addresses cannot be read.
7. Before inviting real staff, decide whether email verification is required.
8. Before storing real tenant identity data, agree how long it is kept, how deletion requests are handled, and whether the document roles in section 6 are right.

## Next: Phase 3

Rent invoices, payments, security deposits, receipts, the tenant ledger, expenses and reports. Online payment needs a gateway account and webhook secret from you; a payment will count only after the server verifies it.
