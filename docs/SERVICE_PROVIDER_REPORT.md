# Service provider section: implementation report

RNI Real Estate Portal · updated 5 December 2026

Part A describes the section as it is now. Part B is the earlier report, kept for reference; it describes the code **before** these changes. The gap list that drove the work is in [SERVICE_PROVIDER_GAP_REPORT.md](SERVICE_PROVIDER_GAP_REPORT.md).

Nothing has been committed, pushed or deployed.

# Part A: current implementation

## A1. Architecture

The existing module was extended. Authentication, roles, the `User`, `ServiceProviderProfile`, `ServiceProviderDocument`, `ServiceOffering` and `Lead` models, the category rule engine, staff scoping, the audit log and the shared CRM are all reused.

| Concept | Where it lives |
|---|---|
| Account active or suspended | `User.status` |
| May publish | `User.approvalStatus` (written by the application decision) and not suspended |
| Verification application | `ServiceProviderProfile.lifecycleStatus`, `identityStatus`, `qualificationStatus` |
| Document state | `ServiceProviderDocument.status`; the newest upload of each type is "current" |
| Listing state | `ServiceOffering.status` |
| Enquiry state | `Lead.status` |
| Public "Verified provider" badge | Derived on each request: may publish, application approved, identity verified, and qualification verified where required |

`server/src/services/serviceProvider.js` answers the publishing, verification and document questions. `server/src/services/serviceListing.js` validates listings and builds each response field by field.

## A2. Provider workflow

- Registration is called only when there is no account. Signed-in applicants cannot return to the account steps. A duplicate registration shows a link to log in.
- Reloading or returning resumes at the first step that still needs something, with rejected sections first.
- One profile per account (atomic upsert plus unique index). The profession locks once saved. Emptied optional fields are cleared.
- Upload controls follow the business type (PAN, GST, incorporation or registration, partnership deed) and the profession.
- Submission needs a current identity document, every required qualification document, and a replacement for anything rejected in a required check.
- Changing a verified detail sends that check back for review.
- An approved provider can send a renewed document without losing approval while it waits.
- The verification page shows every upload with its status, reviewer note, dates, earlier versions and a private "View".

| Qualification requirement | Section shown | Upload required | Approval needs it |
|---|---|---|---|
| Required | Yes | Yes | Yes |
| Optional | Yes | No | No; rejection does not block approval |
| Not applicable | No | No | No |

## A3. Admin and employee review

- Queue tabs with counts: All, Submitted, Assigned, Under review, Resubmission required, Approved, Rejected, Drafts. Search, profession, reviewer and priority filters; pagination.
- Administrators assign a reviewer and priority. Staff can claim an unassigned application, release it and start the review. The first decision claims it automatically. Claiming is atomic, and another employee gets a conflict message.
- Decisions per check or per document. Rejection needs a reason, which the provider sees. Decisions are written to the documents with reviewer and time. Replaced uploads cannot be re-decided.
- Rejecting identity or a required qualification moves the application to "Resubmission required" and pauses approval, so listings go offline.
- Whole-application reject and reopen. Approval is blocked, with the reasons listed, until the required checks pass.
- Suspension remains an account action, separate from verification.
- Employees see only providers assigned to them. Assignments, decisions, document views, ID reveals, listing edits and deletions by staff are audited.

## A4. Provider dashboard and listing form

- Overview: total, active and inactive services; total, new, contacted and converted enquiries; verification state; latest enquiries.
- Sidebar: Overview, Verification, My Services, Add New Service, Enquiries / Leads, Profile & Business; existing links kept.
- My Services: cover, title, category, city, price, publication state, enquiry count, created and updated dates; View microsite, Edit, Activate or Deactivate, Share, Delete. Deactivate, publish and delete ask for confirmation.
- Form: title, category (limited by profession), city, tagline, description, price, unit and price note, price packages (4), included items (20), service areas (30), working hours, FAQs (10), cover, gallery (12), logo, brand colour, "Why choose us" points (12), process steps (8), business name, experience, public phone, WhatsApp, email, website, location, social links.
- Preview shows the unsaved form as a microsite. It saves nothing, claims no verification and has the enquiry form switched off.

Listing categories by profession:

| Profession | May list under |
|---|---|
| Architect | Architecture, Interior Design, Vaastu |
| Civil / structural engineer | Construction, Architecture, Surveying |
| Contractor | Construction, Home Services, Interior Design |
| Chartered accountant | Financial & Tax Services, Home Loan, Legal & Documentation |
| Advocate | Legal & Documentation |
| Surveyor | Surveying |
| Valuer | Valuation |
| Project management consultant | Project Management, Construction |
| Interior designer | Interior Design, Vaastu |
| Property management company | Property Management, Home Services |
| Facility management company | Home Services, Property Management, Packers & Movers |
| Other | Home Services, Packers & Movers, Vaastu, Home Loan |

**This mapping is a proposal. Please confirm it with whoever owns business rules.** It is in `server/src/config/serviceCategoryRules.js`.

## A5. Service microsite (`/service/:idOrSlug`)

Its own header and footer replace the site navigation. Old id links move to the readable address.

| Section | Data | Shown when |
|---|---|---|
| Header | Logo, business name, section links with the current one highlighted, phone, Enquire now, mobile menu | Always |
| Hero | Title, tagline, category, location, short description, badge, quote and call, and an "At a glance" card (price, location, hours, experience, areas, WhatsApp or enquiry) | Always; badge only when verified; each card line only if present |
| About | Provider's about, description, "What's included" list, profession, experience, location, verification, checked credentials | Always; profession and credentials only when verified |
| Services | The same provider's other public listings (up to 6) | There is at least one |
| Why choose us | `features`, numbered cards | Provider added some |
| Gallery | `gallery`, mosaic and keyboard lightbox | Provider added images |
| How it works | `process_steps`, timeline | Provider added steps |
| Pricing | Package cards with "Ask about this" (suggests an enquiry message, never replaces typed text), or starting price or "On request"; note and quote notice | Always |
| FAQ | `faqs`, expandable | Provider added questions |
| Contact | Location with map search link, phone, WhatsApp, email, website, working hours, areas served, enquiry form | Always; each line only if present |
| Closing call to action | Enquire and call buttons | Always |
| Footer | Logo, name, short text, section links, public contact, social links, copyright | Always |

There is no reviews section, because the platform stores no service reviews. The six fixed "What's included" chips, the default 4.5 rating and the stock fallback photo were removed. "What's included" now shows only what the provider entered.

**Responsive:** checked at 360, 768, 1024, 1180, 1366 and 1920 px with no sideways scroll; compact menu below 1100 px; Call and Enquire bar on phones; reduced-motion setting respected.

**Search and sharing:** the page sets title, description, canonical address, Open Graph tags and `Service` structured data (price only if entered, never ratings). Previews and unavailable listings are marked `noindex`. `GET /api/services/share/:idOrSlug` gives link-preview crawlers server-rendered tags and redirects people to the page; "Share" on My Services copies this link.

### Demo data

The eight sample listings of the two demo accounts have full page content in `server/src/db/serviceDemo.js`: business name, experience, hours, tagline, gallery, included items, "Why choose us" points, process, packages, price note, areas and FAQs. It is sample text with stock photos, and has no ratings, testimonials, websites, social links or verification badges.

- A fresh local seed (`node src/db/seed.js`) includes it. The seed clears data, so never run it against a live database.
- To add it to existing demo listings, run from `server/`: `node src/db/enrich-demo-services.js` (dry run), then add `--apply`. A non-local database also needs `--remote`. It touches only the demo accounts' listings with matching titles and fills only empty fields.
- It reads `server/.env`, which points at the live database. It has been run only against a local database.

## A6. Marketplace and enquiries

- Search, city, category, pagination and URL filters are kept. Cards show the business name, an accurate badge, price and city, and open the microsite. Results are newest first (previously by rating).
- Enquiries use the existing form and `POST /api/leads` with `source: 'service'`, the listing reference, the listing owner as receiver and the existing 24-hour duplicate protection. Consent is now required by the server for service enquiries.

## A7. API changes

| Route | Change |
|---|---|
| `GET /services`, `/services/meta/categories`, public profile, public stats | Only active listings of providers who may publish |
| `GET /services/:idOrSlug` | Public only if visible; `?preview=true` for the owner or managing staff. Provider account email no longer returned; no rating; related = same provider |
| `GET /services/mine/options`, `/services/mine/:id` | New |
| `GET /services/share/:idOrSlug` | New |
| `POST`, `PUT /services` | New microsite fields; URL, phone and colour validation; profession–category check; activation needs an approved owner |
| `POST /leads` | Service enquiries need consent and a visible listing |
| `GET /service-provider/dashboard` | New |
| `GET /service-provider/category-rules` | Also returns identity documents per business type |
| `PUT /service-provider/profile`, `POST /documents`, `POST /submit-for-review` | Format checks for PAN and GSTIN; stricter submission; uploads refused on rejected applications |
| `GET /admin/service-applications` | Views, search, filters, counts |
| `.../:id/reviewers`, `/assign`, `/claim`, `/release`, `/start`, `/reject`, `/reopen` | New |
| `PUT /admin/service-documents/:id/review` | New |
| `GET /admin/service-documents/:id/file` | Now audited |
| `PUT /admin/users/:id/verify` | A service provider can be marked verified only if their application supports it |

## A8. Database changes

All additive and optional; no migration script.

- `ServiceProviderProfile`: `assignedReviewer`, `assignedAt`, `priority`, `rejectionReason`; index on `assignedReviewer`.
- `ServiceOffering`: `tagline`, `gallery`, `features`, `processSteps`, `providerName`, `logo`, `experienceYears`, `pricingNote`, `brandColor`, `contact`, `social`, `inclusions`, `serviceAreas`, `workingHours`, `packages`, `faqs`. `rating` no longer has a default; stored values are kept but not shown.
- Demo seed: no invented ratings; clears provider profiles and documents.

## A9. Security and privacy

- Inactive listings and listings of suspended, pending or rejected providers are not public and take no enquiries.
- Public responses never include account email, PAN, GSTIN, registered address, registration numbers or documents.
- The account mobile is shown on a listing, as before, unless the provider enters another number or ticks "do not show".
- Uploaded cover, gallery and logo images are public. The form tells providers not to upload certificate scans there.
- All publishing, ownership and staff-scope rules are enforced on the server.

## A10. Test and build results

| Check | Result |
|---|---|
| Server tests (`server/`, `npm test`) | 284 of 284 passed, including 16 new service-provider tests |
| Client tests (`client/`, `npm test`) | 72 of 72 passed, including 10 new |
| Client production build | Succeeded |
| Lint (errors, excluding React hook rules) | 0 |
| Browser run on a local database, Chrome | 14 of 14 steps: registration, resume, rejection and resubmission, approval, listing with preview, microsite, gallery, enquiry, phone widths, marketplace, dashboard, deactivation |
| Browser run for the redesigned microsite and demo data | 6 of 6 steps: all demo microsites, no broken images, package buttons, FAQ and section highlighting, widths from 360 to 1920 px, editing the new fields with preview and save |

Three older server tests need something listening on `localhost:5173`. Not tested: other browsers, a screen reader, real production data, live link previews in WhatsApp or Facebook.

## A11. Remaining limitations

1. Providers approved before verification profiles existed can still publish under any category, but get no verified badge until they complete an application and are approved.
2. Providers approved before this change may not have the account's verified mark, which the public profile page uses. Their listing badge is correct.
3. Existing listings outside the new category mapping stay published; the check applies when the category changes or the listing is reactivated.
4. A profession chosen in error cannot be changed from any screen.
5. Documents do not expire automatically; the `verified`, `suspended` and `expired` application states remain unused.
6. Rejecting an approved provider's renewal upload pauses their approval, even though an older copy was accepted.
7. Search engines that do not run JavaScript see tags only through the share link. There is no sitemap or server rendering, and a missing listing returns the app page with `noindex`.
8. The map is a search link on the public location text; no coordinates are stored.
9. No service reviews.
10. The form preview omits the provider's other services and verification claims.
11. The admin "Reject application" and reviewer assignment paths are covered by server tests, not by the browser run.

## A12. Deployment checklist

1. Commit the work and back up the database.
2. Confirm `DOCUMENT_ENCRYPTION_KEY` is unchanged and backed up, and `CLIENT_URL` is the public site address.
3. Before releasing, list service accounts whose approval and application disagree (the old code could leave a rejected check on an approved account):

```js
const ids = db.serviceproviderprofiles.distinct('user', { $or: [{ lifecycleStatus: 'resubmission_required' }, { identityStatus: 'rejected' }] });
db.users.find({ _id: { $in: ids }, role: 'service', approvalStatus: 'approved' }, { name: 1, email: 1 });
```

   Decide for each: they can still publish after the release (without a badge) until a reviewer acts.
4. Expect listings of suspended, pending and rejected providers to disappear from public pages.
5. Confirm the category mapping in A4.
6. Deploy server and client together: the new screens need the new routes.
7. Smoke test: one provider application end to end, one microsite on a phone, one enquiry, one share link.

## A13. Files

**New:** `server/src/services/serviceProvider.js`, `server/src/services/serviceListing.js`, `server/src/routes/admin-service-providers.routes.js`, `server/test/service-provider.test.js`, `client/src/service-site/` (`ServiceSite.jsx`, `service-site.css`, `useSeo.js`), `client/src/pages/dashboard/ServiceOverview.jsx`, `client/src/utils/serviceProvider.js`, `client/src/utils/serviceSite.js`, `client/test/service-provider.test.js`, `server/src/db/serviceDemo.js`, `server/src/db/enrich-demo-services.js`, `docs/SERVICE_PROVIDER_GAP_REPORT.md`.

**Changed, server:** `config/serviceCategoryRules.js`, `models/ServiceOffering.js`, `models/ServiceProviderProfile.js`, `routes/service-provider.routes.js`, `routes/service.routes.js`, `routes/admin.routes.js`, `routes/lead.routes.js`, `routes/user.routes.js`, `routes/stats.routes.js`, `db/seed.js`.

**Changed, client:** `App.jsx`, `components/EnquiryForm.jsx`, `components/ServiceCard.jsx`, `components/dashboard/DashSidebar.jsx`, `pages/RegisterService.jsx`, `pages/ServiceDetail.jsx`, `pages/Services.jsx`, `pages/dashboard/Overview.jsx`, `MyServices.jsx`, `ServiceForm.jsx`, `ServiceProviderVerification.jsx`, `admin/AdminServiceApplications.jsx`, `admin/AdminServiceProviderDetail.jsx`, `admin/AdminServices.jsx`, `styles/globals.css`.

---

# Part B: earlier report (before these changes)


A technical and product report on the service-provider area of this repo — the six-step application wizard, the provider dashboard, the admin/employee verification queue, listing management, and the public discovery/enquiry path that connects them.

This is a documentation report. No application code was changed, committed, pushed or deployed. Statements below are taken from the current working tree.

**Scope:** `client/src/pages/RegisterService.jsx`, `client/src/pages/dashboard/ServiceProviderVerification.jsx`, `client/src/pages/dashboard/MyServices.jsx`, `client/src/pages/dashboard/ServiceForm.jsx`, the public `Services` / `ServiceDetail` pages, the admin/staff service review pages, `server/src/routes/service-provider.routes.js`, `server/src/routes/service.routes.js`, the service section of `server/src/routes/admin.routes.js`, the three service models, and `server/src/config/serviceCategoryRules.js`.

---

## 1. What the "service provider section" is

The feature is not one screen. It is a chain of four connected products that share one account and one verification state:

1. **Provider onboarding** at `/register/service` — a six-step wizard that creates the account, records the profession, collects identity/business details, uploads documents, and submits the application.
2. **Provider verification status** at `/dashboard/service/verification` — the provider's read-only view of identity/qualification review, document state, completion score and resubmission prompts.
3. **Provider dashboard** — "My Services" and "Add/Edit Service" screens where an approved provider publishes the services buyers can find and enquire about.
4. **Admin/employee review** at `/dashboard/admin/service-providers` (also `/staff/service-providers`) — the queue and detail page where staff verify the two tracks and approve or suspend the provider.

A fifth surface is the **public marketplace**: `/services`, `/service/:idOrSlug`, and the shared enquiry form that turns a service view into a lead.

The defining design idea is that **the checklist is data, not code**. A chartered accountant is asked for different documents than an interior designer, and a project-management consultant is asked for none at all, because `serviceCategoryRules.js` says so. Adding a profession is a data change, not a new branch in the wizard.

---

## 2. Roles and surfaces

| Surface | Who uses it | Entry point | Purpose |
|---|---|---|---|
| Onboarding wizard | Visitor, then signed-in `service` user | `/register/service` | Create account, choose category, upload documents, submit |
| Verification status | `service` | `/dashboard/service/verification` | See review progress, rejection notes, completion percentage |
| My Services | `service`, `admin` | `/dashboard/services` | List, view, edit, delete own offerings; see lead counts |
| Service form | `service`, `admin` (approved) | `/dashboard/service/new`, `/dashboard/service/:id/edit` | Draft/publish an offering |
| Provider leads | `service` (and all lister roles) | `/dashboard/leads` | Work enquiries received on services |
| Public directory | Anyone | `/services` | Search and filter active services |
| Public detail | Anyone | `/service/:idOrSlug` | Read the offering, call, enquire |
| Admin queue | `admin`, `employee` with service portal | `/dashboard/admin/service-providers`, `/staff/service-providers` | Filter applications, open one |
| Admin detail | `admin`, assigned `employee` | `/dashboard/admin/service-providers/:id` | Review documents, verify tracks, approve, suspend |
| Admin services | `admin`, employee in service portal | `/dashboard/admin/services` | Moderate listings (active/inactive/delete) |

The admin and staff portals deliberately render the **same review components**; `useStaffBase()` chooses the link prefix so navigation stays inside whichever shell opened the page.

---

## 3. Architecture and file map

### 3.1 Client

| Area | Files |
|---|---|
| Registration wizard | `client/src/pages/RegisterService.jsx` |
| Provider verification page | `client/src/pages/dashboard/ServiceProviderVerification.jsx` |
| Provider listings | `client/src/pages/dashboard/MyServices.jsx`, `ServiceForm.jsx` |
| Public directory / detail | `client/src/pages/Services.jsx`, `ServiceDetail.jsx`, `components/ServiceCard.jsx` |
| Enquiry form | `client/src/components/EnquiryForm.jsx` |
| Admin queue / detail | `client/src/pages/dashboard/admin/AdminServiceApplications.jsx`, `AdminServiceProviderDetail.jsx` |
| Admin listing moderation | `client/src/pages/dashboard/admin/AdminServices.jsx` |
| Dashboard shell / nav | `client/src/pages/dashboard/DashboardLayout.jsx`, `components/dashboard/DashSidebar.jsx` |
| Approval gate | `client/src/components/RequireApproved.jsx` |
| Routing | `client/src/App.jsx` |
| Session | `client/src/context/AuthContext.jsx` |

### 3.2 Server

| Area | Files |
|---|---|
| Provider endpoints | `server/src/routes/service-provider.routes.js` (mounted at `/api/service-provider`) |
| Public/listing endpoints | `server/src/routes/service.routes.js` (mounted at `/api/services`) |
| Admin review endpoints | `server/src/routes/admin.routes.js` (service section, ~lines 1309–1456) |
| Category rules | `server/src/config/serviceCategoryRules.js` |
| Profile model | `server/src/models/ServiceProviderProfile.js` |
| Document model | `server/src/models/ServiceProviderDocument.js` |
| Offering model | `server/src/models/ServiceOffering.js` |
| Lead model | `server/src/models/Lead.js` |
| Document crypto | `server/src/utils/fileCrypto.js`, `server/src/utils/fileSignature.js`, `server/src/utils/fileStore.js` |
| Approval/auth | `server/src/middleware/auth.js`, `server/src/routes/auth.routes.js` |
| Staff scoping | `server/src/services/staffScope.js` |

### 3.3 Routing

From `client/src/App.jsx`:

- `/register/service` → `RegisterService` (public, lazy-loaded)
- `/services` → `Services` (public)
- `/service/:idOrSlug` → `ServiceDetail` (public)
- `/dashboard/services` → `MyServices` (roles `service`, `admin`)
- `/dashboard/service/new` and `/dashboard/service/:id/edit` → `ServiceForm`, wrapped in `RequireApproved`
- `/dashboard/service/verification` → `ServiceProviderVerification` (role `service`)
- `/dashboard/admin/service-providers` and `/dashboard/admin/service-providers/:id` → admin/staff review
- `/staff/service-providers` and `/staff/service-providers/:id` → the same review pages inside the staff shell
- `/dashboard/admin/services` → `AdminServices`

---

## 4. Data model

### 4.1 `ServiceProviderProfile` — one application per provider

```js
user                 ObjectId ref User   // unique: one profile per account
category             enum(CATEGORY_KEYS)  // architect … other
entityType           'individual' | 'proprietorship' | 'partnership' | 'llp' | 'private_limited' | 'public_limited'
legalEntityName      String(200)
tradeName            String(160)
cin, llpin, pan, gstin, registeredAddress
degree, professionalRegistrationNumber, licenseNumber, membershipNumber
hasCertificateOfPractice  Boolean
issuingAuthority, registrationDate, expiryDate
identityStatus       'not_submitted' | 'submitted' | 'under_review' | 'verified' | 'rejected' | 'expired'
qualificationStatus  same enum
lifecycleStatus      'draft' | 'submitted' | 'under_review' | 'verified' | 'active'
                   | 'rejected' | 'resubmission_required' | 'suspended' | 'expired'
submittedAt, activatedAt
timestamps           true
```

Methods:

- `needsQualification()` → `qualificationRequired(this.category)` — true only when the category rule is **required**.
- `completionPct()` — six checks: category, legal name, entity type, PAN, identity not `not_submitted`, qualification not `not_submitted` (or not needed). Rounded to a percentage.

Indexes: `lifecycleStatus`, `category`.

### 4.2 `ServiceProviderDocument` — encrypted uploads

```js
provider      ObjectId ref User   // index
type          'pan' | 'coi_incorporation' | 'gst_certificate' | 'partnership_deed'
            | 'degree_certificate' | 'registration_certificate' | 'license_certificate'
            | 'membership_certificate' | 'cop_certificate' | 'other'
fileKey       String      // encrypted object key, not a public URL
iv, authTag   String      // AES-256-GCM metadata
originalName, mimeType, sizeBytes
idNumber      String(40)  // masked in list responses
status        'submitted' | 'reviewed' | 'verified' | 'rejected'
reviewedBy, reviewedAt, reviewNote
timestamps    true
```

Index: `{ provider, type }` (non-unique).

Files are never stored in a statically served directory. `saveDocument` encrypts with AES-256-GCM and writes to the private GridFS bucket; `sendDocument` decrypts only after the caller has authorised the request.

### 4.3 `ServiceOffering` — a published listing

```js
user          ObjectId ref User   // index
title         String(180) required
slug          String(220) required, unique
category      String(80) required
description   String
priceFrom     Number >= 0
priceUnit     String(40)
city          String(80)
coverImage    String(400)
rating        Number 0–5, default 4.5
status        'active' | 'inactive'
timestamps    true
```

Index: `{ category, status }`.

Note that the offering's `category` is a free-form display label from a fixed client list (`Interior Design`, `Legal & Documentation`, etc.), not the verification `category` key (`interior_designer`, `advocate`, …). The two are related in product intent but not joined in data.

### 4.4 `Lead` — the enquiry

A service enquiry is an ordinary `Lead` with `source: 'service'`, `service` pointing at the offering, and `receiver` set to the offering's owner. It inherits the CRM pipeline used by property and project leads.

### 4.5 `User` — account-level state

- `role` includes `service`.
- `approvalStatus`: `pending` | `approved` | `rejected` (default `approved` at schema level, but registration forces `pending` for every non-buyer).
- `status`: `active` | `suspended`.
- `isVerified`: separate boolean, used by public cards, not set by the service approval endpoint (see section 16).
- `serviceCategory`, `experienceYears`, `companyName`, `about`, `avatarUrl` are profile-level fields used on the public provider card.

### 4.6 Category rules — the dynamic checklist

`serviceCategoryRules.js` defines 12 categories. Each has `qualificationRequirement`, `authority`, `registrationLabel`, `docTypes`, `requiredDocTypes`, and an optional `note`.

| Category key | Label | Requirement | What the provider is asked for |
|---|---|---|---|
| `architect` | Architect | required | CoA registration; degree + registration certificate |
| `civil_engineer` | Civil / Structural Engineer | optional | Degree, registration certificate |
| `contractor` | Contractor | optional | GST certificate, licence certificate |
| `chartered_accountant` | Chartered Accountant | required | ICAI membership certificate (+ CoP optional) |
| `advocate` | Advocate / Legal Consultant | required | Degree, Bar Council registration |
| `surveyor` | Surveyor | optional | Registration certificate |
| `valuer` | Valuer | required | Registration + licence certificate |
| `pmc` | Project Management Consultant | not applicable | None — note explains firm-level licence does not exist |
| `interior_designer` | Interior Designer | optional | IIID membership certificate |
| `property_management` | Property Management Company | not applicable | None — RERA only if brokering, manual review |
| `facility_management` | Facility Management Company | not applicable | None |
| `other` | Other | optional | Registration / licence / membership / other |

The three requirements mean:

- **required** — submission is blocked without the qualification track; approval is blocked until it is verified.
- **optional** — the provider may upload; it never blocks submission or approval.
- **not_applicable** — no statutory qualification exists; the qualification step is skipped entirely.

---

## 5. API surface

All service-provider routes are behind `requireAuth` + `requireRole('service')`. Responses use the project envelope `{ data }` (with `meta` on paginated lists).

### 5.1 Provider routes (`/api/service-provider`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/category-rules` | Public-safe subset of the rule engine for the wizard |
| GET | `/profile` | Get or lazily create the caller's profile |
| PUT | `/profile` | Save wizard fields; only in `draft` / `resubmission_required` |
| POST | `/documents` | Multipart upload, max 8 MB, one file |
| GET | `/documents` | Caller's documents, newest first, ID numbers revealed to owner |
| GET | `/documents/:id/file` | Decrypted document, owner only |
| POST | `/submit-for-review` | Validate and move to `submitted`; notify reviewers |

### 5.2 Listing routes (`/api/services`)

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/` | Public | Active offerings, filters `category`, `city`, `provider`, `q`, paginated |
| GET | `/meta/categories` | Public | Active category counts |
| GET | `/mine/list` | `service`, `admin` | Caller's offerings plus lead counts |
| GET | `/:idOrSlug` | Public | One offering plus up to three related |
| POST | `/` | `service`, `admin`, approved | Create and publish |
| PUT | `/:id` | `service`, `admin` | Update; blocks `status: active` for unapproved accounts |
| DELETE | `/:id` | `service`, `admin` | Delete; owner or admin only |

### 5.3 Admin routes (`/api/admin`)

| Method | Path | Purpose |
|---|---|---|
| GET | `/service-applications` | Paginated, status-filtered, scoped to assigned users |
| GET | `/service-applications/:id` | Profile, user, documents, category rule, audit history |
| PUT | `/service-applications/:id/identity` | Verify / reject / mark under review |
| PUT | `/service-applications/:id/qualification` | Same, only for `required` categories |
| PUT | `/service-applications/:id/approve` | Set profile `active`, user `approved` |
| GET | `/service-documents/:id/file` | Decrypted file, scoped |
| GET | `/service-documents/:id/reveal` | Full ID number, audited |
| GET | `/services` | Moderate service listings, scoped |
| PUT | `/services/:id/status` | Active / inactive |
| DELETE | `/services/:id` | Delete listing |
| PUT | `/users/:id/status` | Suspend / reactivate the account |

### 5.4 Account and leads

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/register` | Creates a `service` user with `approvalStatus: pending` |
| POST | `/api/leads` | With `service_id`, resolves receiver to the offering owner, `source: 'service'` |
| GET | `/api/leads/mine` | Leads where the caller is receiver or assignee |

---

## 6. The provider onboarding wizard

### 6.1 Entry and resume behaviour

`/register/service` is public. The page starts in a `resuming` state and shows a loader while it decides what to do:

1. **No signed-in user** → show step 0 (Personal). A brand-new visitor can fill the account form.
2. **Signed-in, non-service role** → redirect to `/dashboard`.
3. **Signed-in service user** → fetch `category-rules` and `profile` together.
   - If `lifecycleStatus` is not `draft` or `resubmission_required`, toast "already submitted" and redirect to `/dashboard/service/verification`.
   - Otherwise jump to **step 2** (Category), prefilled from the saved profile, and load existing documents.

That makes the same URL serve both "first application" and "fix and resubmit" without a second page.

The step strip is clickable only backwards: a completed step can be revisited, a future step cannot be jumped to.

```
Personal → Contact → Category → Identity → Qualification → Review
  0          1          2          3            4            5
```

### 6.2 Step 0 — Personal

Fields: full name, email, mobile (10 digits), city, password, confirm password. Password visibility toggle. A local check blocks mismatched passwords before leaving the step.

The "Continue" button does not call the API — it only advances to step 1. This is deliberate: the account is not created until the contact details are confirmed.

### 6.3 Step 1 — Contact verification

Email and mobile are shown disabled for one last look. The screen states plainly that OTP verification is **not enabled** and that registration goes to manual admin review instead.

"Confirm & continue" calls `AuthContext.register({ role: 'service', ... })`. On success it persists the token, re-fetches rules and profile, toasts "Account created", and moves to step 2. On failure it returns the user to step 0 and maps server field errors onto the form.

The server sets `approvalStatus: 'pending'` for every non-buyer registration and notifies the reviewers (admins, employees managing the service portal, and employees explicitly assigned to the new user).

### 6.4 Step 2 — Category

A pill grid of the 12 professions. Selecting one shows an informational card driven by the rule:

- `not_applicable` → "has no statutory licence in India — you'll skip the qualification step."
- `optional` → "isn't legally mandatory … but you can add one — it strengthens your verified badge."
- `required` → "requires {registrationLabel} from {authority}."

"Continue" calls `PUT /profile` with `{ category }`. The server refuses to change a category once it is set (`409`), so the choice is effectively permanent for that application.

### 6.5 Step 3 — Identity and business

Entity type pills: individual, proprietorship, partnership, LLP, private limited, public limited. Then legal/full name, trade name, PAN, GSTIN, registered address.

`DocUploader` blocks progress until at least one identity document exists. The UI always offers the PAN card uploader and, for non-individual entities, an incorporation/registration uploader. Each uploader:

- accepts JPG, PNG, WEBP, PDF;
- sends `type` and an optional `id_number` as multipart;
- shows the existing document's status badge (`Uploaded`, `verified`, `rejected`);
- shows a rejection note and offers "Replace" when a document was rejected.

The "Continue" button is disabled until a legal name and an identity document are present. The server re-checks the identity track at submission time, so the client-side gate is a convenience rather than the only guard.

### 6.6 Step 4 — Qualification (conditional)

If the category rule is `not_applicable`, the step renders a single informational card and moves on — no fields, no uploads.

Otherwise it renders:

- a notice that an admin manually checks the document against the named authority, and that an upload alone is never "officially verified";
- registration number (label comes from the rule), issuing authority, registration date, expiry/renewal date;
- one `DocUploader` per `docTypes`, with `required` derived from `requiredDocTypes`.

The "Continue" button is disabled when the category is `required` and no required document has been uploaded. For `optional` categories it is enabled with or without a document.

### 6.7 Step 5 — Review and submit

A compact summary shows category, legal name, identity-document state, and qualification state (`Not applicable` / `Uploaded` / `Optional — not uploaded`).

"Submit for review" calls `POST /service-provider/submit-for-review`. On success: toast, then redirect to `/dashboard/service/verification`.

### 6.8 Server-side submission checks

`submit-for-review` re-validates everything the UI checked, and a little more:

- application must still be `draft` or `resubmission_required`;
- category must exist;
- legal entity name must exist;
- `identityStatus` must not be `not_submitted`;
- if the category is `required`, `qualificationStatus` must not be `not_submitted`.

On success it sets `lifecycleStatus = 'submitted'`, records `submittedAt`, moves `submitted` tracks to `under_review`, and creates a notification for every reviewer with a link to the admin queue.

---

## 7. The verification status page

`/dashboard/service/verification` loads `profile` and `documents` in parallel. It is the provider's single source of truth after submission.

It shows:

- **Header** — title, lifecycle explanation, and an "Verified Provider" badge when `lifecycleStatus === 'active'`.
- **Resubmit action** when the status is `draft` or `resubmission_required`; the label is "Complete application" or "Resubmit application".
- **Two track cards** — Identity verification and Qualification. Qualification is replaced by "Not required for this category" when `qualificationApplicable` is false.
- **Resubmission notice** when `lifecycleStatus === 'resubmission_required'`.
- **Profile completion bar** from `completionPct`.
- **Documents list** — label, review note (if any), status badge (`verified`, `rejected`, or clock for submitted).

`LIFECYCLE_META` supplies plain-language copy for every enum value, including states the server does not currently produce (see section 16).

---

## 8. The resubmission loop

When an admin rejects either track:

1. The track status becomes `rejected`.
2. `lifecycleStatus` becomes `resubmission_required`.
3. An audit entry records the previous and new status plus the reason.
4. A notification is sent to the provider with the reason and a link back to the verification page.

The provider then opens the verification page, sees the notice and the resubmit button, and returns to `/register/service`. The resume logic sends them to step 2 with existing values and documents loaded. `PUT /profile` is allowed again because the lifecycle is `resubmission_required`.

Category cannot be changed during resubmission; everything else can.

---

## 9. Admin and employee review workflow

### 9.1 The queue

`AdminServiceApplications` defaults to `status = 'submitted'`, so the first view is the actual work queue rather than all providers. Status pills cover `all`, `draft`, `submitted`, `under_review`, `verified`, `active`, `rejected`, `resubmission_required`.

Rows show provider name, email, phone, category label + legal entity name, identity badge, qualification badge (or `n/a`), lifecycle badge, relative submitted time, and a "Review" button.

The list is scoped: `scopedUserIds(req, 'service')` returns only users the staff member manages. A plain admin sees all; an employee sees their assigned users/portals.

### 9.2 The detail page

`AdminServiceProviderDetail` loads profile, user, documents, category rule, and audit history. Its layout:

1. **Header** — provider name, contact, join date, "Verified Provider" badge when active, Suspend/Reactivate, Approve provider (disabled until eligible).
2. **Eligibility notice** — explains that identity (and qualification, if required) must be verified before approval. It explicitly says qualification is optional and does not block approval when the category is optional.
3. **Category rule card** — what this profession requires, the authority, and whether it is required or optional.
4. **Identity & business card** — entity type, legal name, trade name, PAN, GSTIN, address, plus registration number/authority/dates when qualification applies.
5. **Track cards** — Identity and Qualification, each with Verify, Reject, and Mark under review. Reject prompts for a reason and refuses to submit without one.
6. **Documents table** — type, masked ID number with a Reveal action, status, note, upload time, and View (fetches the decrypted blob and opens it in a new tab).
7. **Verification history** — audit actions with previous → new status, reason, admin name, and relative time.

### 9.3 Approval gate

The Approve button is enabled only when:

- `identityStatus === 'verified'`;
- if the category is `required`, `qualificationStatus === 'verified'`;
- the profile is not already `active`.

Approval does three things atomically enough for this codebase:

- profile `lifecycleStatus = 'active'`, `activatedAt = now`;
- user `approvalStatus = 'approved'`, `approvedBy`, `approvedAt`, `approvalNote = null`;
- audit entry and a notification telling the provider they can post listings.

### 9.4 Suspension

Suspend/Reactivate calls the generic user status endpoint. It changes `user.status` between `active` and `suspended`. `authenticate` refuses a suspended account on every subsequent request, so suspension takes effect immediately at the session level.

### 9.5 Listing moderation

`AdminServices` lists offerings scoped to the service portal and allows active/inactive toggling or permanent deletion. A listing cannot be set active if its owner's account is not approved; the server writes a refusal audit entry instead.

---

## 10. Listing management UI

### 10.1 My Services

`/dashboard/services` loads `/services/mine/list`, which returns the provider's offerings plus a `lead_count` per offering.

The empty state explains the value proposition and offers "Add your first service". The table shows cover image, title, city, category, price (or "Free"), rating, status badge, lead count, and actions: view public page, edit, delete.

Delete opens a confirmation modal and then calls `DELETE /services/:id`; the row disappears and a toast confirms.

### 10.2 Add / Edit Service

`ServiceForm` is one card with:

- title (required, at least 5 characters server-side);
- category (required, from a fixed nine-label list);
- city;
- price from, with a live rupee hint;
- price unit (`starting`, `per home`, `per property`, `per visit`, `per deed`, `per sq.ft`, `free consultation`);
- status (`active` or `inactive`);
- description;
- one cover image via `ImagePicker`.

On create it calls `POST /services` and toasts "Service published". On edit it loads the public service, merges it over a blank form, and calls `PUT /services/:id`. Empty fields are stripped from the payload so they are not sent as blank strings.

### 10.3 The approval gate

The route is wrapped in `RequireApproved`, and the sidebar shows a clock icon on "Add Service" while `approval_status === 'pending'`. If a pending provider reaches the URL directly, they see a clear "Your account is under verification" screen instead of a form that would fail on submit.

The server enforces the same rule independently: `POST /services` uses `requireApproved`, and `PUT /services/:id` refuses to set `status: 'active'` when the account is pending or rejected.

---

## 11. Public discovery and enquiry workflow

### 11.1 Directory

`/services` fetches `/services` with `limit: 12` and keeps filters in the URL (`q`, `city`, `category`, `page`). Category pills come from `/services/meta/categories`, which aggregates only active offerings, so empty categories do not appear.

The page shows a skeleton grid while loading, an empty state with "Clear filters", a total count, a four-column card grid, and pagination.

### 11.2 Card

`ServiceCard` shows cover image (with an Unsplash fallback on error), category badge, title, description, star rating, price/unit, and provider identity. The whole card links to `/service/:slug`.

### 11.3 Detail

`ServiceDetail` loads one offering plus related services. It renders:

- breadcrumb and header with category, title, rating, city;
- cover image;
- "What's included" description plus six static amenity chips;
- a sticky price box with price, unit, provider avatar/name/company/experience, a "Verified" badge when `provider_verified`, and a "Call Now" link;
- `EnquiryForm` titled "Request a quote";
- related services in the same category.

### 11.4 Enquiry to lead

`EnquiryForm` posts to `/api/leads` with `service_id`, name, phone, email, message, and consent. The server resolves the offering, uses its owner as `receiver`, sets `source: 'service'`, and stores the service reference. A unique `dedupeKey` prevents duplicate open enquiries on the same listing within the dedupe window.

The form's success state thanks the buyer and offers a call link. A failed send shows field errors and a notice; the form is not cleared.

### 11.5 Provider lead handling

`/dashboard/leads` loads `/leads/mine` and renders the shared CRM board: stages, temperature, follow-up notes, booking, and a detail drawer. A service lead carries `service_title` into the card so the provider knows which offering it came from.

---

## 12. State machines

### 12.1 Application lifecycle

```
draft ──submit-for-review──► submitted ──admin reject track──► resubmission_required
  ▲                              │                                   │
  └──────────── resubmit ────────┘                                   │
                                                                     │
submitted ──admin approve──► active ◄────────────────────────────────┘
                               │
                               └──suspend──► (user.status = suspended)
```

The enum also contains `under_review`, `verified`, `rejected`, `suspended`, `expired`, but the service code only ever writes `draft`, `submitted`, `resubmission_required`, and `active`. The extra values exist for the shared formula and future flows.

### 12.2 Per-track status

```
not_submitted ──upload──► submitted ──submit-for-review──► under_review
                               ▲                                │
                               │                                ├─verify──► verified
                               │                                └─reject──► rejected
                               └────────── resubmission ─────────┘
```

Identity and qualification advance independently. Identity is always required; qualification is only required for `required` categories.

### 12.3 Account approval

```
registration ──► pending ──service approval──► approved
                    │
                    └──► (generic approve endpoint refuses service accounts)
```

### 12.4 Listing status

`active` ⇄ `inactive`, with deletion as a separate terminal action. Only active listings appear in the public directory and detail lookup.

---

## 13. UI feedback and state handling

| Situation | What the UI does |
|---|---|
| Resuming an application | Full-page `PageLoader` with "Loading your application…" |
| Rules/profile still missing at step ≥ 2 | Full-page loader, not a broken form |
| Field-level server error | `errFields` maps to `Field` errors |
| General API error | `Notice type="err"` at the top of the wizard |
| Upload in progress | Button spinner, disabled until complete |
| Save in progress | "Saving…" with spinner |
| Submit in progress | "Submitting…" with spinner |
| Listing save | "Saving…"/"Publishing…" and toast on success |
| Empty services | Friendly empty state with a primary action |
| Failed service load | `Notice` with a browse-all fallback |
| Pending account hitting a posting route | `RequireApproved` verification screen |
| Admin reject without reason | Browser prompt; empty reason aborts the request |
| Admin approval not yet eligible | Disabled button plus an explanatory notice |

Badges are consistent across provider and admin views: green for verified/active, amber for under review, red for rejected/expired, blue for submitted, outline for not submitted/inactive.

---

## 14. Security and privacy

### 14.1 Authentication and role checks

- All provider endpoints require a valid token and `role === 'service'`.
- Listing create/update/delete require `service` or `admin`; ownership is re-checked server-side for update and delete.
- Admin endpoints require `admin` or `employee` and are scoped through `assertManages` / `scopedUserIds`.

### 14.2 Document handling

- Upload limit: **8 MB**, exactly **one** file.
- MIME filter: JPEG, PNG, WEBP, PDF only.
- `assertSignature` verifies the actual bytes and overrides the browser-supplied MIME type, so a renamed executable is rejected.
- Files are AES-256-GCM encrypted before storage in the private bucket; the database holds only `fileKey`, `iv`, `authTag`.
- Legacy files in `secure-storage/` are still readable.
- List responses mask ID numbers to the last four characters.
- Full numbers are only returned by the audited admin `reveal` endpoint.
- Owners can fetch their own files; staff can fetch files only for users they manage.
- `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` are set on file responses.

### 14.3 Workflow integrity

- Category is immutable once set.
- Profile edits are refused after submission (`409`).
- Submission is refused outside `draft` / `resubmission_required`.
- Approval is refused until the required tracks are verified.
- Qualification review is refused for categories that do not require it.
- A suspended account cannot authenticate, so it cannot use any provider endpoint.
- Listing activation is refused for unapproved accounts, including at the admin moderation layer.

### 14.4 Auditability

Every meaningful admin action writes to `AuditLog`:

- `service_identity_review`
- `service_qualification_review`
- `service_provider_approve`
- `service_status`
- `document_reveal`
- `user_status` / `user_verify`

The provider detail page surfaces the audit history with actor, previous/new status, reason and time.

---

## 15. Category-specific UI decisions

The wizard's branch points are all derived from the rule, not hard-coded per profession:

| Rule value | Wizard effect | Admin effect |
|---|---|---|
| `required` | Qualification step has required fields/documents; submit blocked without them | Qualification card is shown and must be verified before approval |
| `optional` | Qualification step is shown but nothing blocks submission | Qualification card is shown, but approval does not depend on it |
| `not_applicable` | Qualification step is a single explanatory card | Qualification card is hidden; only identity is reviewed |

This is the strongest part of the design: the same two pages cover twelve professions with different legal realities.

---

## 16. Limitations and edge cases

These are observations from reading the current code, not changes made by this report.

1. **Lifecycle states that are never written.** `under_review`, `verified`, `rejected`, `suspended`, `expired` appear in the model enum and in `LIFECYCLE_META`, but the service routes never assign them. The provider can therefore see copy for states the backend does not produce. Admin rejection goes straight to `resubmission_required`.

2. **Per-document status is not updated on review.** `reviewServiceTrack` updates `profile.identityStatus` / `qualificationStatus` and writes an audit entry, but it does not update the individual `ServiceProviderDocument.status` or `reviewNote`. The provider's document list will keep showing `submitted`, and rejection notes stored on documents are never populated for service documents. The rejection reason is delivered through the notification and audit log instead.

3. **Optional qualification cannot be reviewed.** The admin detail page shows Verify/Reject buttons whenever `qualificationRequirement !== 'not_applicable'`, including `optional`. The server rejects any qualification review for a category that is not `required` with a `409`. For an `optional` category the buttons are therefore present but always fail.

4. **Two different definitions of "qualification applies".** The wizard treats `optional` as applicable (`!== 'not_applicable'`) and lets the provider upload. The provider verification page uses `profile.qualificationApplicable`, which is `needsQualification()` → `qualificationRequired()` and is true only for `required`. An optional-category provider who uploaded documents will see "Not required for this category" on their own status page. Completion percentage also ignores optional qualification.

5. **Public "Verified" badge is keyed to the wrong flag.** `ServiceDetail` shows the verified badge from `provider_verified`, which `shapeService` fills from `User.isVerified`. The service approval endpoint sets `approvalStatus: 'approved'` but not `isVerified`. The generic approval endpoint that does set `isVerified` explicitly refuses service accounts. Unless staff separately use the user-level verify action, an approved provider can be active in the verification page but not show a public verified badge.

6. **Listing category is not the verification category.** `ServiceForm` uses display labels (`Interior Design`, `Legal & Documentation`, …), while verification uses keys (`interior_designer`, `advocate`, …). There is no server-side check that an offering's category matches the provider's verified profession. A verified architect can publish a "Packers & Movers" listing.

7. **Duplicate/ambiguous document uploads.** `DocUploader` labels the action "Replace" when a document exists, but it always inserts a new `ServiceProviderDocument` row; the index is not unique. `docFor(type)` picks the first match, so which version is treated as current depends on array order after uploads. There is also no UI to delete an old document.

8. **GST and partnership documents are accepted by the server but not offered by the wizard.** `IDENTITY_DOC_TYPES` includes `gst_certificate` and `partnership_deed`, and the document upload schema accepts them, but step 3 only renders PAN and (for non-individuals) incorporation. No category rule lists them either. They are effectively unreachable through the UI.

9. **Wizard back-navigation can re-trigger registration.** Completed steps are clickable. A registered user can step back to 0, continue to 1, and press "Confirm & continue" again, which calls `/auth/register` and returns a duplicate-account error. The resume path normally starts at step 2, so this only happens through deliberate back-navigation.

10. **`PUT /services/:id` does not use `requireApproved`.** It only blocks setting `status: 'active'` for pending/rejected accounts. A provider who already owns a listing can still edit its other fields. This is probably intentional (editing should not be lost), but it differs from the create path and the client-side gate.

11. **Static "What's included" chips.** `ServiceDetail` renders the same six amenity chips for every service; they are not stored on `ServiceOffering` and cannot be edited by the provider.

12. **No dedicated public provider page.** The public surface is the offering detail page with a provider card. There is no `/provider/:id` page listing all of a provider's services, reviews, or verification details.

13. **Admin list default hides other statuses.** The queue defaults to `submitted`, which is good for triage, but `under_review` is never set, so a staff member who opens an application does not move it out of the default queue until they approve or reject. There is no "claim" state.

14. **No automated tests for service-provider flows.** A search of test/spec files found no service-provider coverage. The shared auth, approval and document-crypto utilities are exercised indirectly by other suites, but the wizard, track review and approval gates are not.

---

## 17. Test and build status

No application code was changed for this report, and the service-provider flow has no dedicated automated tests.

- `client/npm test` — **passes** (55 tests, 17 suites, 0 failures). None of the suites exercise the service-provider section; they cover the property form, microsite builder, plot-map geometry, search and related client logic.
- `client/npm run build` — not re-run for this report.
- `server/test/**` — no service-provider suite exists; adjacent suites (auth, phase 1, microsites) cover shared middleware and patterns but not this wizard.

A useful future test set would cover: submit blocked without required documents, category immutability, approval blocked until both required tracks are verified, rejection producing `resubmission_required`, document decryption authorisation, and the public listing filter excluding inactive offerings.

---

## 18. Key file index

| File | Why it matters |
|---|---|
| `client/src/pages/RegisterService.jsx` | Six-step wizard, resume logic, conditional qualification, document uploader |
| `client/src/pages/dashboard/ServiceProviderVerification.jsx` | Provider status page, track cards, completion bar, resubmission entry |
| `client/src/pages/dashboard/MyServices.jsx` | Provider listing table, lead counts, delete confirmation |
| `client/src/pages/dashboard/ServiceForm.jsx` | Create/edit offering, cover image, price/unit/status |
| `client/src/pages/Services.jsx` | Public directory, URL-backed filters, pagination |
| `client/src/pages/ServiceDetail.jsx` | Public detail, provider card, call action, enquiry form |
| `client/src/components/ServiceCard.jsx` | Public card and fallback image |
| `client/src/components/EnquiryForm.jsx` | Shared enquiry form that creates the service lead |
| `client/src/pages/dashboard/admin/AdminServiceApplications.jsx` | Review queue and status filters |
| `client/src/pages/dashboard/admin/AdminServiceProviderDetail.jsx` | Track review, document view/reveal, approval, suspension, history |
| `client/src/pages/dashboard/admin/AdminServices.jsx` | Listing moderation |
| `client/src/components/dashboard/DashSidebar.jsx` | Provider menu, pending lock icon, verification link |
| `client/src/components/RequireApproved.jsx` | "Under verification" gate for posting routes |
| `server/src/routes/service-provider.routes.js` | Profile, documents, submission, reviewer notifications |
| `server/src/routes/service.routes.js` | Public listing, own listings with lead counts, ownership checks |
| `server/src/routes/admin.routes.js` | Service application review, approval, document access, moderation |
| `server/src/config/serviceCategoryRules.js` | The 12-category rule engine that drives the whole flow |
| `server/src/models/ServiceProviderProfile.js` | Profile fields, status enums, completion percentage |
| `server/src/models/ServiceProviderDocument.js` | Encrypted document metadata and review fields |
| `server/src/models/ServiceOffering.js` | Published listing schema |
| `server/src/models/Lead.js` | Service enquiry target and CRM pipeline |
| `server/src/utils/fileCrypto.js` | AES-256-GCM document storage/read/masking |
| `server/src/utils/fileSignature.js` | Byte-level file-type verification |
| `server/src/middleware/auth.js` | Session, role, suspension and approval middleware |

---

## 19. One-paragraph summary

The service-provider section is a verification-first marketplace flow. A visitor creates a `service` account through a six-step wizard that asks for a profession, then changes the rest of the checklist based on a data-driven category rule: architects and advocates must supply a registration document, interior designers and contractors may, and project managers are asked for nothing. Documents are encrypted at rest, masked in lists, and opened only through audited staff endpoints. Submission locks the profile, notifies the right reviewers, and moves the application into an admin/employee queue. Staff verify identity and (where legally required) qualification, then approve; approval flips the profile to `active` and the account to `approved`, which unlocks the listing forms. From there the provider publishes offerings, sees lead counts, and works enquiries through the shared CRM, while buyers discover the same listings in the public directory and convert them into leads. The strongest design choice is the rule engine; the main gaps are that per-document review state is not written back, optional qualification is inconsistently treated, the public verified badge is keyed to a separate flag, and no automated tests cover the flow.
