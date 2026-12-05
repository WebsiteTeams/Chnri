# Property data, verification workflow and listing UI: delivery report

Changes are in the working tree on `main`, on top of the uncommitted Phase 1 and microsite work. Nothing has been committed, pushed or deployed. All testing used local databases.

**Statuses:** COMPLETED · PARTIALLY COMPLETED · NOT IMPLEMENTED · BLOCKED · REQUIRES MANUAL CONFIGURATION

## Behaviour changes to know before deploying

1. Full address and exact coordinates are **no longer public**, including on existing listings.
2. A microsite for a pending or rejected property **can no longer be published**.
3. New submissions need location, ownership, legal and document checks before approval. Only an admin can override, with a recorded reason. Listings submitted before this change are approved as before.
4. Editing reviewed facts on an approved listing hides it until it is verified again. Reordering photos or changing the cover among approved photos does not.
5. Buyers' "My enquiries" no longer receives the lister's notes, lead score, temperature, assignment or booking records. The old response included them.

## One decision needed

The field matrix says the owner's mobile is "enquiry relay only" and the owner's name "optional / masked". The owner details collected for verification are private. However, open approved listings still show the **advertiser account's** name and phone ("Call Now", WhatsApp), as they did before. Removing or masking these would remove a working feature, so it was left unchanged.

## 1. Fields added — COMPLETED, with exclusions

| Group | Added |
|---|---|
| Basic | availability, availability date, condition, RERA number, sq.m unit |
| Location | country, district, street (with show-publicly switch), door number, survey number, landmark, approximate pin |
| Specifications | total and plot area, road width, parking, water, electricity; residential, land, commercial, warehouse and PG groups shown by property type |
| Pricing | area basis, advance, security deposit, brokerage, payment terms, private minimum price |
| Media | category, caption and alt text per photo |
| Owner (private) | name, mobile, email, ownership type, address and joint owners (both encrypted), declaration time |
| Legal | private documents with type, status, expiry, reviewer remarks |
| Verification | checklist, status, reviewer, location/ownership/legal checks, information request, history, internal notes, override reason |
| Enquiry | consent time. Preferred visit date and time use the existing visit assistant |

- **NOT IMPLEMENTED:** Aadhaar and PAN collection (no defined legal requirement).
- **NOT IMPLEMENTED:** retention or deletion policy for sensitive data.
- **PARTIALLY COMPLETED:** 360° images are shown as flat photos (3D tour embeds work); video is a URL, not an upload.

## 2. Model changes — COMPLETED

- New: `PropertyFields` (grouped sub-records), `PropertyDocument`.
- `Property`: new fields and groups, `submissionKey`, `aiSummaryView`.
- `PropertyImage`: `category`, `caption`, `alt`. `Lead`: `consentAt`.
- New indexes: unique partial `{user, submissionKey}`, and `{verification.status, status}`.
- Existing field names are unchanged. The existing `status` field remains the only public-visibility switch.

## 3. Migration — COMPLETED (none required)

All new fields are optional. Lifecycle states for old records are derived from `status`. No data is rewritten or deleted. Indexes are created by the application.

## 4. Submission workflow — COMPLETED

- Seven-step form with type-dependent fields and the button **Submit Property for Verification**.
- Interactive steps: step tracker, tap-to-choose cards, counters and switches, live listing preview with a completeness guide, and a final review with edit links.
- Repeat or concurrent submissions create one listing. A failed photo save rolls the listing back.
- After submitting, the status page shows the required message with **View Property Status** and **Design Property Microsite**.
- Photos: drag and drop, progress, retry, reduction of large files, reorder, cover, delete, captions and alt text. Editing one photo does not recreate the others.
- **NOT IMPLEMENTED:** saving a property as a draft before submission.
- **PARTIALLY COMPLETED:** the owner declaration is required by the form only; the API does not enforce it.

## 5. Verification and publishing — COMPLETED, with exclusions

- Availability, verification, publishing and microsite states are separate; transitions are enforced by the API.
- Approval is an explicit server action, refused while mandatory checks are incomplete.
- A decision made on details that have since changed is refused.
- Rejection shows the reason and keeps media, documents and history; the owner can edit and resubmit.
- A material edit to an approved listing moves it to reverification.
- **NOT IMPLEMENTED:** automatic microsite publishing on approval (publishing stays owner-controlled, the stated default). The draft and archived listing states are not used.

## 6. Microsite integration — COMPLETED

- Design, edit, draft and preview work while verification is pending.
- Publishing is refused by the API. The builder shows the required message and disables Publish.
- After approval the owner publishes from the builder or from My Properties.
- Microsites and the plot map use the public view of the property.

## 7. Listing and detail pages — COMPLETED, with exclusions

| Item | Status |
|---|---|
| Hero search, filters, chips, Clear All, URL parameters, back/forward, debounced text, result count | COMPLETED |
| Mobile filter sheet with active count | COMPLETED |
| Cards: photo navigation, count, rate per unit, true-only badges, favourite, compare (up to 4), View details | COMPLETED |
| Grid and list views, server-side sorting | COMPLETED |
| Map results view | **NOT IMPLEMENTED**: the project has no geographic mapping library |
| Detail: full-screen viewer with keyboard, key facts, amenities, approximate map, plans, tour, video, pricing, review badge, similar listings, visit booking | COMPLETED |
| Skeletons, empty/error/retry states, toasts, reduced-motion support | COMPLETED |

Also fixed: "similar homes" cards received data in the wrong shape and showed no photo, type or area; a rent was described as "100% cheaper" than a sale; the photo picker nested one form inside another.

## 8. Owner and admin dashboards — COMPLETED

- Owner: states, timeline, views and enquiries, missing documents, information requests, rejection reason, microsite actions, availability.
- Admin and assigned employees: queue filters (Pending, In Review, Approved, Rejected, Reverification Required, Missing Documents, KYC Pending, Legal Review Pending), a review page with all sections, document decisions, checks, assignment, information requests, notes, approve, reject, reopen and override, with audit entries.

## 9. Security and visibility — COMPLETED

- Public responses are built from an explicit list of allowed fields.
- Door number, survey number, full address, exact coordinates, owner details, minimum price, reviewer data and rejection reasons are excluded from public listings, microsites, share pages, AI summary and assistant responses, and recommendations.
- Documents are encrypted in private storage, served only to the lister and their staff; opening one is logged. File contents are checked and uploads are rate limited.
- Owners cannot set verification, publishing or featured fields through request data.
- The "Verified" panel states what was checked and says it is not a guarantee of title.

Leaks found and fixed: public property responses, the share page, plot map and microsite exposed the full address; property responses also exposed exact coordinates, reviewer ID and rejection notes; buyer enquiries exposed lister notes.

## 10. Modified files for this work

Many of these also carry earlier uncommitted changes.

**Server**
- `server/src/models/`: `PropertyFields.js` (new), `PropertyDocument.js` (new), `Property.js`, `PropertyImage.js`, `Lead.js`
- `server/src/services/`: `propertyLifecycle.js` (new), `propertyView.js` (new), `propertyInput.js` (new), `propertyVerification.js` (new), `filterUtil.js`, `plotMap.js`, `recommend.js`
- `server/src/routes/`: `property.routes.js`, `property-documents.routes.js` (new), `admin-properties.routes.js` (new), `admin.routes.js`, `microsite.routes.js`, `lead.routes.js`
- `server/src/utils/fileCrypto.js`, `server/src/app.js`
- `server/test/property.test.js` (new), `server/test/microsites.test.js`

**Client**
- `client/src/pages/`: `Properties.jsx`, `PropertyDetail.jsx`
- `client/src/pages/dashboard/`: `PropertyForm.jsx`, `PropertyStatus.jsx` (new), `MyProperties.jsx`, `admin/AdminPropertyReview.jsx` (new), `admin/AdminProperties.jsx`, `microsite/MicrositeBuilder.jsx`
- `client/src/components/`: `PropertyCard.jsx`, `ImagePicker.jsx`, `EnquiryForm.jsx`, `PropertyBot.jsx`
- `client/src/components/property/` (all new): `MediaManager.jsx`, `documents.js`, `DocumentsPanel.jsx`, `lifecycle.js`, `Timeline.jsx`, `CompareTray.jsx`, `Lightbox.jsx`, `FormControls.jsx`, `ListingPreview.jsx`, `amenityIcons.js`
- `client/src/utils/` (all new): `propertyForm.js`, `listingQuery.js`, `compare.js`, `propertyFacts.js`
- `client/src/microsite/property/sections/`: `Location.jsx`, `Pricing.jsx`
- `client/src/App.jsx`, `client/src/styles/globals.css`, `client/test/property.test.js` (new)

## 11. Tests executed

| Check | Result |
|---|---|
| Server `npm test` (local MongoDB) | 188 of 188 passed |
| Client `npm test` | 26 of 26 passed |
| Client `npm run build` | succeeded |
| Undefined-name lint of client and server sources | no hits (run before the final enquiry change; no full lint setup exists) |
| Browser checks, headless Chrome, local seeded data | 14 of 14 passed (run before three small final changes: card tag spacing, the microsite price-per-area line and the enquiry response) |

Browser checks covered: submission; pending listing hidden; microsite design with publishing blocked; owner card; admin document verification and approval; owner publishing; private values absent from public data; filters with URL and back/forward; one request for debounced typing; card controls; compare; viewer keyboard use and visit button; mobile filter sheet; no horizontal overflow at 320, 390, 768, 1024 and 1440 px.

After the posting form was redesigned, the client tests, build and the 14 browser checks were run again and passed, plus 7 browser checks of the new form (validation focus, choices, preview, price reading, review and edit links, saved values, no overflow at the five widths).

One existing microsite test was updated: it expected a pending property's microsite to publish, which the new requirement forbids.

**Not tested:** real phones or other browsers; screen readers; performance; drag-and-drop and file uploads through the browser; rejection and resubmission through the browser (covered by API tests); the live database or production storage.

## 12. Known limitations

- Map results view, property drafts, microsite auto-publish, Aadhaar/PAN collection and retention policy are not implemented (above).
- 360° photos are flat; video is URL only.
- The advertiser contact decision above is open.

## 13. Environment and manual configuration — REQUIRES MANUAL CONFIGURATION

No new variables. `DOCUMENT_ENCRYPTION_KEY` must be set in production for legal documents and encrypted owner details. Keep a secure copy: without it those values cannot be read.

## 14. Deployment checklist

- [ ] Decide on public advertiser contact details.
- [ ] Review and commit the working tree (it also holds Phase 1 and microsite work).
- [ ] Follow the warnings in `PHASE1_REPORT.md` and `MICROSITE_REPORT.md`.
- [ ] Back up the database and stored files.
- [ ] Confirm `DOCUMENT_ENCRYPTION_KEY` in production.
- [ ] Do not run a local server with the new code against the live database before deploying.
- [ ] Deploy API and frontend together.
- [ ] Confirm the new indexes were created.
- [ ] Tell owners that pending microsites now publish only after approval.
- [ ] Tell reviewers about the new checklist and queues.
- [ ] Smoke test: submit, upload a document, review, approve, publish, search on a phone.
