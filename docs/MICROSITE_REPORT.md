# RNI microsite system: delivery report

Critical fixes and builder improvements. Changes are in the working tree on `main`, on top of the uncommitted Phase 1 work. Nothing has been committed, pushed or deployed. Testing used local databases only.

**Scope delivered:** inspection, all five critical fixes, and the core builder improvements, with part of dashboard and admin management. Media library, SEO, enquiry tracking, project-specific sections and responsive per-device settings are **not implemented** (section 19).

## 1. Initial findings

- One renderer and section registry (25 types) serve template previews, the builder and public pages.
- Saving used two requests: sections were deleted then re-inserted, then theme and navbar were written.
- Saving a published microsite changed the public page immediately.
- Access was decided by who created the microsite.
- Phase 1 had already hidden contact details on closed property microsites and plot maps.
- No microsite tests existed.

## 2. Confirmed bugs

Reproduced against a local database before fixing:

| Bug | Effect |
|---|---|
| Section save deleted before inserting | A failed save left the microsite with **no sections** |
| `javascript:` accepted in button links and property video and floor-plan URLs | Stored script injection on public pages |
| Access followed the creator | An unassigned employee kept access; the listing owner was locked out of a staff-built microsite |

Found by reading the code:

| Bug | Effect |
|---|---|
| No revision check | Two editors silently overwrote each other |
| Admin list and moderation keyed on creator | Staff-built microsites were missing from admin lists |
| Admin delete removed only the microsite record | Sections left behind |
| Plot-map publish errors swallowed | Publishing looked successful when the map had failed |
| A map deliberately taken offline was republished by publishing the microsite | Unintended publication |
| Project pages gave out a suspended builder's contact details | Privacy |
| Failed list loads shown as "no microsites" | Errors hidden |
| Different messages for a draft and a missing microsite | Revealed that drafts exist |

## 3. Missing features (before this work)

Revisions, draft/published separation, autosave, recovery, undo/redo, section duplication, style copying, custom address at creation, publication dialog, map retry, admin filters, media library, SEO, enquiry source tracking, project-specific sections, per-device settings.

## 4. Existing features reused

Template picker with real listing data, section registry and renderer, drag and drop, desktop/tablet/mobile preview, theme and navbar editors, one microsite per listing, plot-map publishing, enquiry form into the lead CRM with its duplicate protection, staff scope, audit log, JWT and approval middleware.

## 5. Files created

| File | Purpose |
|---|---|
| `server/src/services/microsites.js` | Ownership, safe saving, revisions, publish and unpublish |
| `server/src/services/micrositeSchema.js` | Validation of sections, theme, navbar and addresses |
| `server/src/services/micrositePublic.js` | Public response shaping and contact-link removal |
| `server/src/utils/safeUrl.js`, `client/src/utils/safeUrl.js` | Allowed link schemes |
| `client/src/microsite/builder/document.js` | Section operations |
| `client/src/microsite/builder/history.js` | Undo and redo |
| `client/src/microsite/builder/autosave.js` | Debounced, one-at-a-time saving |
| `client/src/microsite/builder/backup.js` | Browser copy of unsaved edits |
| `client/src/microsite/builder/dialogs.jsx` | Publish, address and map-status dialogs |
| `server/test/microsites.test.js`, `client/test/builder.test.js` | Tests |

## 6. Files modified

| File | Change |
|---|---|
| `server/src/routes/microsite.routes.js` | Rewritten around the new service; listing hydration kept |
| `server/src/routes/admin.routes.js` | Owner-based moderation, filters, audit |
| `server/src/services/plotMap.js` | Map sync returns a result instead of hiding errors |
| `server/src/models/Microsite.js`, `MicrositeSection.js` | New fields (section 7) |
| `server/src/routes/property.routes.js`, `auth.routes.js` | Unsafe link schemes refused |
| `client/src/pages/dashboard/microsite/MicrositeBuilder.jsx` | New editor state and controls; settings panels kept |
| `client/src/pages/dashboard/microsite/ChooseTemplate.jsx` | Optional address with availability check; no double submit |
| `client/src/pages/dashboard/MyMicrosites.jsx`, `admin/AdminMicrosites.jsx` | More columns and actions, filters, error states |
| `client/src/pages/PublicMicrosite.jsx` | Preview marked `noindex` |
| `client/src/microsite/property/ThemedButton.jsx`, `components/TourEmbed.jsx` | Unsafe stored addresses not rendered |
| `client/src/styles/globals.css` | Builder layout for narrower screens |
| `client/package.json` | `npm test` |

## 7. Database changes

| Field or index | Notes |
|---|---|
| `Microsite.revision` | Default 0; documents without it count as 0 |
| `Microsite.sectionBatch` | Which saved set of sections is the draft |
| `Microsite.published` | Snapshot visitors see: section set, theme, navbar, revision |
| `Microsite.mapSync` | Result of the last plot-map publish |
| `MicrositeSection.batch` | Which saved set a section belongs to |
| Index `{ microsite, batch, sectionOrder }` | Created automatically |

**How saving is made safe.** A complete new set of sections is written beside the current one, then the microsite is switched to it in one atomic update that also checks the revision. If any step fails, the previous set is still in place. Transactions are not needed, so behaviour is the same on a single server and on Atlas.

## 8. API changes

| Endpoint | Change |
|---|---|
| `PUT /api/microsites/:id/draft` | **New.** Saves sections, theme and navbar as one revision; `revision` required |
| `PUT /api/microsites/:id`, `/:id/sections` | Kept; check `revision` when sent; change the draft only |
| `POST /api/microsites/:id/publish` | Publishes the saved draft; optional `revision`; requires an approved account; returns map result and why the page may still be hidden |
| `POST /api/microsites/:id/sync-map` | **New.** Retry plot-map publication |
| `GET /api/microsites/slug-check` | **New** |
| `POST /api/microsites` | Optional `slug` |
| Public routes | Return the published snapshot without creator or revision data; `?preview=1` needs sign-in (401); drafts and missing pages give the same 404 |
| Microsite routes for other people's listings | 404 instead of 403 |
| `GET /api/admin/microsites` | `status`, `type`, `q` filters; owner-based |
| Conflicts | HTTP 409 |

## 9. Frontend changes

- Save state shown (saved, unsaved, saving, failed, changed elsewhere), with autosave after a 1.5 second pause and manual Save Draft (also Ctrl+S).
- Failed saves retry on network and server errors. Unsaved edits are copied to the browser and offered back after a reload.
- Warning before closing the tab or following a link with unsaved edits.
- Undo and redo (buttons and Ctrl+Z, Ctrl+Shift+Z), up to 50 steps.
- Duplicate section, copy and paste style, keyboard reordering, confirmation before removing.
- Publish and unpublish confirmations, published link with copy, plot-map failure with retry.
- Full-screen preview, custom web address, "changes not published" indicator.

## 10. Security improvements

- Stored script injection closed on save and on render, including data stored earlier.
- Rights follow the current listing owner and current staff assignment.
- When contact details are withheld, phone, mail and WhatsApp links typed by the lister are removed from the public response too. **Numbers written as ordinary text in descriptions are not detected.**
- Preview rights are checked on the server.
- Theme colours, section types, sizes and addresses are validated.

## 11. Tests added

- **30 backend tests:** creation and duplicates, invalid payloads, link safety, ordering and visibility, three kinds of save failure, revision conflicts and simultaneous saves, draft versus published (including older documents), ownership, staff scope, preview rights, raw public JSON privacy, plot-map failure and retry, admin tools.
- **17 frontend unit tests:** document operations, duplication, style pasting, undo and redo, autosave (debounce, single request, retry, rejection, conflict), draft recovery, link safety.

## 12. Test results

| Check | Result |
|---|---|
| Backend | 168 passed, 0 failed (includes the 138 from earlier work) |
| Frontend unit | 17 passed, 0 failed |
| Browser flows (scripted, local) | 14 passed |
| Undefined-name lint, run ad hoc | 0 errors; the project has no lint setup |

**Browser flows:** create with custom address; add, duplicate, remove, undo, redo and persistence; keyboard reorder, hide and theme; publish while later edits stay private; failed save and recovery; conflict and reload; device widths, full screen and narrow builder; public and property page; mobile menu; enquiry creating a lead; preview rights and unpublish; dashboard and admin filters; project microsite and project page; old script links not rendered.

**Not covered:** React component tests (no framework is set up), the browser flows are not saved in the repository, real mobile devices, screen readers, load or performance testing, and the deployed environment.

## 13. Build

Production build succeeds.

## 14. Environment variables

None added or changed.

## 15. Migration and backfill

None required. Existing microsites are read as revision 0 and keep showing what they show today. The first new save of an already published microsite takes the snapshot before changing the draft.

## 16. Backward compatibility

Published URLs and existing content keep working. Behaviour that changes:

- **Saving no longer changes a published page. Listers must press Publish.**
- Pending or rejected accounts can no longer publish.
- A staff-built microsite is now managed by the listing owner, and staff lose access when unassigned.
- Stored data that fails the new rules (a script link, a non-hex colour or an unknown section type) still displays safely, but saving that microsite is refused until the value is corrected. Live data was not inspected for this.

**Rollback warning:** the previous code does not understand section sets. After any microsite has been saved or published with the new code, rolling back would show draft and published sections mixed together. Take a database backup before deploying.

## 17. Deployment

**Before the new code is deployed, do not save or publish microsites through a local server that points at the live database.** The deployed code cannot read the new section sets and would show mixed content.

1. Complete the Phase 1 checklist in [PHASE1_REPORT.md](PHASE1_REPORT.md), including copying uploaded files off the server first.
2. Back up the database.
3. Deploy the API and the frontend together.
4. Open a published microsite and confirm it is unchanged.
5. Edit it, confirm the public page does not change, publish, and confirm it does.
6. Tell listers that Publish is now needed after edits.

## 18. Remaining limitations

- The browser Back button inside the app is not intercepted; pending edits are sent as the builder closes and a browser copy remains.
- The active section is highlighted in the list, not outlined in the preview.
- Changing the address of a published page breaks old links; there are no redirects.
- Admin and dashboard lists are capped (60 and 500 rows) without page controls.
- The style clipboard lasts only while the builder is open.

## 19. Status of every requested feature

| Item | Status | Notes |
|---|---|---|
| 3.1 Safe section saving | COMPLETED | Atomic switch, not transactions |
| 3.2 Revision control | COMPLETED | |
| 3.3 Contact privacy | COMPLETED | Free-text numbers excepted |
| 3.4 Preview authorization | COMPLETED | |
| 3.5 Publishing and map sync | COMPLETED | |
| 4.1 Creation workflow | PARTIALLY COMPLETED | Address, checks and duplicates done; no step-by-step wizard, entity picker or branding step |
| 4.2 Autosave and recovery | COMPLETED | See Back-button limit |
| 4.3 Undo and redo | COMPLETED | |
| 4.4 Duplication and styles | COMPLETED | |
| 5 Builder UI | PARTIALLY COMPLETED | No mobile-specific settings or preview outline |
| 5.1 Per-device settings | NOT IMPLEMENTED | Needs renderer changes across sections |
| 5.2 Theme extensions | NOT IMPLEMENTED | Existing values are now validated |
| 6 Media library | NOT IMPLEMENTED | Separate stage; builder still uses listing photos or URLs |
| 7 SEO and sharing | NOT IMPLEMENTED | Only previews are marked `noindex` |
| 8 Enquiry and source tracking | NOT IMPLEMENTED | Existing form-to-CRM path verified |
| 9.1 Property microsite sections | COMPLETED | Already present |
| 9.2 Project-specific sections and inventory | NOT IMPLEMENTED | Needs a data design for towers and units; project microsites work with shared sections |
| 10 Dashboard | PARTIALLY COMPLETED | No design duplication or paging |
| 10 Admin | PARTIALLY COMPLETED | Filters, search, status, map status, audit done; no paging or listing links |
| 11 Testing | PARTIALLY COMPLETED | No component tests; browser flows not committed |
| 12 Performance and accessibility | PARTIALLY COMPLETED | Labels, keyboard use and error states in new controls; no performance pass or audit |
| 14 Design quality | PARTIALLY COMPLETED | Existing visual style kept; published pages not redesigned |

**Suggested next order:** SEO, then enquiry source tracking, then the media library, then project inventory (which needs your decisions on towers and units first).
