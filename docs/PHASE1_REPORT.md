# RNI Real Estate Portal: Phase 1 report

Critical bug fixes and security hardening. Changes are in the working tree on `main`. Nothing has been committed, pushed or deployed, and the live database was not used for testing.

## A. Issue summary

| # | Issue | Status |
|---|---|---|
| 1 | Site visits and feedback | Fixed and tested |
| 2 | Builder project re-verification | Fixed and tested |
| 3 | Employee account security | Fixed and tested |
| 4 | Contact details of unapproved listings | Fixed and tested |
| 5 | Persistent file storage | Fixed, not tested on Render. Existing files need a manual step (section H) |

## B. Root causes

1. **Visits.** `VisitFeedback` was never imported, so listing and feedback crashed. The page expected `visit_on`, `host_id` and `property_title`, which the API did not send, and showed any failure as "no visits". The feedback route did not require sign-in and could mark a lead lost. Buyers had no page for their visits.
2. **Projects.** Editing never touched `verificationStatus`. Document upload had no status check, so a new RERA certificate could be added to a verified project. The builder's verification panel read camelCase fields from a snake_case response, so it could not be used.
3. **Employees.** One password was written in the source. The forced change was only a banner. The property "status" action skipped the checks made by "review".
4. **Contact details.** The contact route had no visibility check. Sold, rented and paused listings also gave out phone numbers through the detail page, microsites and plot maps.
5. **Storage.** Images and encrypted documents were written to the API server's own disk, which Render discards on redeploy unless a persistent disk is attached.

## C. Files modified

### Server: new

| File | Purpose |
|---|---|
| `server/src/utils/passwords.js` | Random temporary passwords, expiry, staff password rules |
| `server/src/services/audit.js` | Audit entries, including refused operations |
| `server/src/services/projectReview.js` | Material fields, change detection, return to review |
| `server/src/services/listingAccess.js` | The one rule for when contact details may be shown |
| `server/src/utils/fileStore.js` | GridFS storage, separate public and private buckets |
| `server/src/routes/images.routes.js` | Serves stored images at `/uploads/<name>` |
| `server/src/db/migrate-files.js` | Copies old disk files into the database and reports missing ones |
| `server/test/phase1.test.js` | 48 tests for the five issues |

### Server: changed

| File | Change |
|---|---|
| `middleware/auth.js` | Blocks accounts holding a temporary password; refuses expired ones |
| `routes/auth.routes.js` | Expiry check at sign-in, staff password rules, audit, builder rename triggers review |
| `routes/admin.routes.js` | One-time passwords; property status, flag, service and project checks; audit; refusal logging |
| `routes/bot.routes.js` | Visits, feedback and contact routes rewritten |
| `routes/project.routes.js` | Material edits, verification details and documents return a project to review |
| `routes/property.routes.js` | Hides contact details on closed listings; unapproved owners cannot reactivate |
| `routes/service.routes.js` | Unapproved providers cannot reactivate a service |
| `routes/microsite.routes.js`, `services/plotMap.js` | Hide contact details on closed listings |
| `routes/upload.routes.js`, `app.js` | Images stored in and served from the database |
| `routes/agent.routes.js`, `builder.routes.js`, `service-provider.routes.js` | Documents stored in and read from the database |
| `utils/fileCrypto.js` | Same AES-256-GCM encryption over GridFS, with fallback to old disk files |
| `services/staffScope.js` | Shared password removed |
| `models/User.js`, `Project.js`, `AuditLog.js` | New fields (section D) |
| `db/seed.js` | Refuses to run against any database that is not local |
| `package.json`, `.env.example` | `files:migrate` script; MongoDB and expiry variables |
| `test/api.test.js`, `test/helpers.js` | Reset-password test now uses the one-time password; test encryption key |

### Client (`client/src/`)

| File | Change |
|---|---|
| `pages/dashboard/Visits.jsx` | New response shape, error and retry, status tabs, feedback shown |
| `App.jsx`, `components/Navbar.jsx` | "My Site Visits" page for buyers (`/account/visits`) |
| `pages/dashboard/ProjectForm.jsx`, `MyProjects.jsx`, `pages/ProjectDetail.jsx` | Working verification panel, pending state, no badge while unverified |
| `pages/dashboard/admin/AdminProjectVerification.jsx` | Shows old and new values; approves the version on screen |
| `pages/dashboard/admin/AdminEmployees.jsx` | Shows the temporary password once |
| `staff/StaffLayout.jsx`, `StaffProfile.jsx`, `StaffLogin.jsx`, `components/ProtectedRoute.jsx` | Forced password change |
| `pages/dashboard/Profile.jsx` | Admin password rules |
| `pages/dashboard/admin/AdminAuditLog.jsx` | "All activity" view for admins |
| `pages/PropertyDetail.jsx`, `components/bots/ContactBot.jsx` | No call button without a number; clear message |
| `pages/Login.jsx` | Demo logins, including admin, shown only in local development |

## D. Database changes

| Change | Notes |
|---|---|
| `User.tempPasswordExpiresAt` | New, optional |
| `Project.materialChangedAt` | New, optional |
| `AuditLog.project`, `AuditLog.changes` | New, optional; `changes` holds old and new values |
| `public_images.files`, `public_images.chunks` | Created on first image upload, with GridFS indexes |
| `private_documents.files`, `private_documents.chunks` | Created on first document upload |

No schema backfill is needed. Existing image addresses and document records are unchanged.

## E. Security and behaviour changes

**Employees**
- Each new or reset account gets a random 16-character password, shown to the admin once, stored only as a bcrypt hash, valid for 72 hours.
- Until it is changed the API allows only `GET /auth/me` and `PUT /auth/password`.
- Staff passwords need 10 or more characters with upper case, lower case, a number and a symbol. Customer rules are unchanged.
- **Employees still on the old shared password can no longer sign in. Reset each one after deploying.**

**Approval rules**
- A pending or rejected property can only go live through Review. This applies to admins too.
- Unapproved accounts cannot have a property or service reactivated, a user marked verified, or a project verified.

**Projects**
- Changes to name, type, city, locality, address, RERA number, configuration, price, area, units, towers, possession date, verification details, documents or builder trading name hide a verified project until approved again.
- Description, tagline, amenities, photos and construction stage do not.
- Admin edits do not reset verification.
- After a material change, approval must include `reviewed_version`; the admin page sends it.

**Visits**
- Only the signed-in person who booked a completed visit can leave feedback, once.
- Feedback no longer changes the lead's status, score or temperature.
- Status moves are limited: requested to confirmed or cancelled; confirmed to completed, cancelled or no-show.
- Cancelling the last open visit returns a "visit scheduled" lead to "contacted".

**Contact details**
- Shown to the public only for an active listing from a non-suspended advertiser. The advertiser and responsible staff still see their own.
- The contact route answers 404 for unapproved or missing listings and 409 for closed ones.

**Audit log** records employee creation, update, reset and removal, password changes, property status, flag and delete actions, verification decisions, project changes and refused staff operations.

## F. Testing results

| Check | Result |
|---|---|
| Backend tests (`npm test`) | 138 passed, 0 failed (90 existing, 48 new) |
| Frontend production build | Succeeded |
| Undefined-name lint, run ad hoc (the project has no lint setup) | 0 errors |
| Demo password in production bundle | Not present |
| Browser checks against a temporary local database | Passed |

One existing test was changed: it signed in with the shared password and expected full staff access. It now uses the one-time password and expects a block until the change.

**Browser checks:** advertiser confirms and completes a visit; buyer submits feedback; failed visit list shows an error and retries; builder edits a verified project and it is hidden; builder uploads a document; admin sees the changes and approves; admin creates an employee; employee is held until the password changes; sold listing shows no advertiser phone; image upload displays; admin sees all audit activity.

**Security scenarios covered by tests:** direct API access by visitors, buyers, other listers and employees; cross-user visit, feedback and document access; malformed and unknown IDs; forged verification status; stale approval; temporary-password bypass through other routes and optional sign-in; employee changes to own or admin accounts; contact details across pending, rejected, active, sold, rented, paused and deleted listings; concurrent duplicate feedback.

**Not tested:** Render, Vercel, MongoDB Atlas, a real redeploy, live AI, email and WhatsApp delivery, large upload volume, and screen layout on phones.

## G. Environment configuration

No new storage account or credential is required.

| Variable | Required | Notes |
|---|---|---|
| `MONGODB_URI`, `MONGODB_DB` | Yes (already used) | Files are now stored here too |
| `DOCUMENT_ENCRYPTION_KEY` | Yes (already used) | 64 hex characters. **Do not change it**, or stored documents become unreadable |
| `JWT_SECRET` | Yes (already used) | Unchanged |
| `TEMP_PASSWORD_HOURS` | No | Default 72 |

### Why GridFS and not Cloudinary or S3

GridFS uses the database you already run, needs no new dependency or account, and keeps private documents off any public address. The trade-offs: files count against your Atlas storage limit, images are served through the Render API without a CDN, and backups grow. If volume becomes large, move public images to object storage; `utils/fileStore.js` is the only module that would change.

## H. Deployment checklist

**Before deploying**
1. Check in Render whether the API service has a persistent disk covering `server/uploads` and `server/secure-storage`.
2. **If it has none, copy both folders off the running instance before you deploy.** Deploying replaces the instance, and any file not copied first is lost. Files lost in earlier redeploys cannot be recovered by this change.
3. Back up the database.
4. Check your Atlas storage limit against current file volume.
5. Check the live database for demo accounts (`admin@demo.com` and the other `@demo.com` users). If present, change their passwords or suspend them: their password is published in the repository.

**Deploy**

6. Deploy the API (Render) and the frontend (Vercel) together. The visits and employee screens depend on the new API.

**Migrate files**

7. From `server/`, with `MONGODB_URI` and `MONGODB_DB` pointing at the live database, report first:
   `npm run files:migrate -- --uploads-dir <copy>/uploads --documents-dir <copy>/secure-storage`
8. Repeat with `--apply`. It copies and verifies, and never deletes or edits anything.
9. Re-upload anything listed as "stored nowhere". Keep the folder copies until you have spot-checked images and documents.

With a persistent disk, steps 7 to 9 can be run in the Render shell without the directory options; old files also keep working without migrating while the disk stays attached.

**After deploying**

10. Reset every employee password and share each one privately.
11. Upload a test image and a test verification document, redeploy the API, and confirm both still open.
12. Confirm a private document cannot be opened at `/uploads/<fileKey>`.
13. Book, confirm and complete a test visit, then submit feedback from the buyer account.
14. Check `GET /api/health`.

**Backups and recovery.** Enable Atlas backups (availability depends on your plan) or schedule `mongodump`; either includes the files. Store `DOCUMENT_ENCRYPTION_KEY` separately from the backups. Test a restore once.

**Rollback.** The previous code cannot read files uploaded after this change, because it looks only on disk.

## I. Remaining issues

**Needs your action**
- Section H steps 1, 2, 5 and 10.
- The old shared employee password remains in Git history. It stops working for flagged accounts after deployment.

**Known limits of these fixes**
- Visits booked without signing in cannot receive feedback, since there is no account to verify.
- Service detail pages still return a provider's phone and email when the service is inactive.
- Public lister profiles still show an approved lister's phone and email.
- Multi-document updates use conditional writes, not transactions; an audit entry is written just after the change it describes.
- Uploaded files are not scanned for malware.

**Outside Phase 1, still broken** (from the earlier feature review)
- AI property summaries receive the wrong field names.
- The price-drop alert job crashes and stops the scheduled bot run.
- Personalised recommendations always show the popular list, and their cards receive mismatched fields.
- No password recovery.
- `README.md` still describes MySQL.

## J. Completion status

| Issue | Classification |
|---|---|
| 1. Site visits and feedback | FIXED AND TESTED |
| 2. Project re-verification | FIXED AND TESTED |
| 3. Employee security | FIXED AND TESTED |
| 4. Contact protection | FIXED AND TESTED |
| 5. Persistent storage | FIXED BUT NOT FULLY TESTED (no Render redeploy; existing files need section H) |
