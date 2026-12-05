# Interactive Image Mapping (PlotMapper): UI/UX and workflow upgrade

RNI Real Estate Portal · 5 December 2026

The existing mapping engine, data model and public snapshot design are unchanged. The work adds a guided workflow around them, restyles the screens in the portal's theme, improves the public map, and closes two server-side gaps. Nothing has been committed, pushed or deployed. All testing used a local MongoDB.

## 1. Files inspected

- Client: `plotmap/` (pages, mapping and map components, common components, hooks, utilities, services, styles), `microsite/property/sections/ImageMap.jsx`, `microsite/property/IframePreview.jsx`, `premium.css`, `pages/dashboard/PropertyForm.jsx`, `App.jsx`, `styles/globals.css`, `tailwind.config.js`.
- Server: `routes/plotmap.routes.js`, `services/plotMap.js`, `services/propertyLifecycle.js`, `models/PlotMap*.js`, `models/PublishedMap.js`, the plot-map callers in `microsite.routes.js` and `admin.routes.js`, and the existing tests.
- Documentation: `docs/IMAGEMAPPING_REPORT.md`.

## 2. Files modified

| Area | Files |
|---|---|
| Page and theme | `pages/PropertyMappingPage.jsx` (rewritten), `pages/EmbeddedMap.jsx`, `plotmap.css`, `utils/statusConfig.js`, `client/tailwind.config.js` |
| Editor | `ImageMapper.jsx`, `MappingToolbar.jsx`, `PropertyForm.jsx`, `PropertyListPanel.jsx`, `PolygonCanvas.jsx`, `PolygonEditor.jsx`, `PolygonLayer.jsx`, `PolygonPoint.jsx`, `hooks/useMappingEditor.js` |
| Public map and preview | `MapViewer.jsx`, `MapPreview.jsx`, `PropertyDetails.jsx`, `PropertyPopup.jsx`, `FloorSelector.jsx` |
| Shared | `Modal.jsx`, `Feedback.jsx`, `MultiImageUpload.jsx`, `StatusBadge.jsx`, `EmbedCodeGenerator.jsx`, `microsite/property/IframePreview.jsx` (optional frame title) |
| Replaced | `confirm.js` → `confirm.jsx` |
| New | `components/workflow/` (`MappingOverview`, `LayoutUpload`, `FloorManager`, `UnitManager`, `PublishReview`, `Guide`, `useAllUnits`), `utils/mapChecks.js` |
| Server | `routes/plotmap.routes.js`, `services/plotMap.js` |
| Tests | `server/test/plotmap.test.js`, `client/test/plotmap.test.js` (both new) |

## 3. UI changes

- **Theme:** the indigo palette is replaced by the portal's brand green for actions and navy for headings and drawing, with pill buttons as elsewhere in the portal. Availability keeps green (Available), yellow (Reserved), blue (Booked) and red (Sold), always with a text label.
- **Overview (new):** property name and reference, type, mapping and publish status, progress steps, floor and unit counts by availability, last saved time, published version, Start or Continue mapping, Preview, View published map, Help.
- **Editor:** top toolbar (back, name, floor, save state, undo, redo, zoom, fit, preview, save draft, publish); tool rail with a new Pan tool (H) and floor list; right panel with Unit details and unit list tabs.
- **Public map:** legend with counts that can highlight one status, a "Find a plot/flat" list, fit and full screen buttons, and unit details docked beside the map (a bottom sheet on narrow maps) in place of a window that covered it.
- **Dialogs:** styled confirmation dialogs replace browser pop-ups; floor renaming is inline.

## 4. Workflow changes

- **Upload:** drag and drop, browse or image address; preview with dimensions and file size before saving; progress; narrow-image warning.
- **Replace:** old and new images side by side, a warning that shapes may no longer line up, a proportion mismatch warning, and a required confirmation. An image can be removed only when nothing is drawn.
- **Floors:** add one or a range, rename, delete with confirmation, see mapped count and availability per floor.
- **Units:** search, filter by floor and availability, sort, quick and bulk availability change, edit, view on map, delete with confirmation. List and canvas selection stay in step.
- **Unsaved work:** typed details are kept while switching between shapes; leaving the editor or floor asks first; unsaved outlines are kept in the browser and offered back after a reload. Nothing is saved to the server automatically.
- **Save state:** saving, saved, unsaved or failed. Success is shown only after the server confirms.
- **Preview:** the same viewer buyers use, at desktop, tablet and mobile widths, with all floors.
- **Publish:** a review (approval, image, floors, units, missing details, crossed, tiny or overlapping shapes, unsaved items), a confirmation, then a result with the version number, View published map and Open microsite (when one is published).
- **Help:** a five-step first-visit guide that can be skipped and reopened.

## 5. Animation changes

CSS transitions on opacity and transform only: page and card entrances, staggered lists, dialogs, side panel and bottom sheet, hover cards, floor switching, handle appearance, button press and progress bars. The zoomed map layer is never animated, so drawing and dragging are not affected. `prefers-reduced-motion` turns the effects off.

## 6. Responsive improvements

- No sideways scrolling on the overview or editor at 320, 390, 768, 1024 and 1440 px.
- On phones the editor has a horizontal tool bar and details and lists open as bottom sheets.
- The public map decides between side panel and bottom sheet from its own width, so it behaves correctly inside a microsite or iframe.
- Fixed a styling fault where shared button and input styles overrode width, padding and hide-on-large-screen classes.

## 7. API and database changes

No database schema changes or migrations.

| Change | Behaviour |
|---|---|
| Publishing a pending or rejected listing's map | Refused with 409, for owners and staff alike. The last published version is not touched. Previously the publish succeeded, although the public address stayed hidden. Property approval and map publishing remain separate states. A microsite's map sync reports the refusal. |
| Replacing a layout image that has shapes | Refused with 409 unless the request carries `keepShapes: true`. Removing it is always refused while shapes exist. This also applies to the property posting form, which shows the message. |
| Owner map response | Adds `publishBlocked`, `lastSavedAt`, `publishedVersion`. These are not in public responses. |

Existing ownership checks, public snapshots and public data filtering are unchanged.

## 8. Tests executed and results

| Check | Result |
|---|---|
| Server tests (`npm test`) | 196 of 196 passed |
| Client tests (`npm test`) | 51 of 51 passed |
| Client build | Succeeded |
| Lint for undefined names | No real errors |
| Mapping browser checks (headless Chrome, local database) | 22 of 22 passed, no page errors |
| Earlier microsite browser checks | 42 of 42 passed |

The mapping browser checks ran before a last one-sentence wording change in the publish confirmation. Unit tests and the build were run again after it.

The browser checks covered: guide; upload and refusal of a wrong file type; drawing, saving, corner editing, undo, redo and shortcuts; a failed save; reload recovery; the leave warning; preview widths; unit management; image replacement; publish failure and success; draft privacy until republish; a listing awaiting approval; floors; the public embed and a microsite; touch viewing and touch drawing (emulated); layout widths; reduced motion.

Three existing contact-privacy tests follow a redirect to `http://localhost:5173` and fail with "fetch failed" when nothing is listening there. This is a property of those tests; they pass with any server on that port.

## 9. Known limitations

- Floors cannot be reordered; they sort by floor number.
- There is no mapping history. Only the current published version and its number are available.
- No server autosave. Browser recovery covers outlines only; typed details that were not saved are lost on a reload.
- The browser's Back button inside the editor does not show the leave warning.
- Overlap and invalid-shape checks are warnings in the browser. The server validates only point count (3 to 500) and coordinate range.
- `keepShapes` records the lister's statement; the system cannot verify that a new image is aligned.
- Contact names and numbers typed on a unit appear on the published map, as before. The publish confirmation says so.
- Tested in headless Chrome only. Physical touch devices, Safari, Firefox, screen readers, animation frame rates and maps with hundreds of units were not tested. The embed code generator and actual full-screen rendering were not checked beyond opening and toggling.

## 10. Remaining recommendations

1. Try drawing and viewing on a real Android phone and an iPhone before release.
2. Decide whether advertiser contact details should show on public maps and microsites (still open from earlier work).
3. Consider server-side rejection of self-crossing polygons.
4. If history or rollback is wanted, keep earlier published snapshots (needs a model and API addition).
5. Consider floor ordering, shareable unit links and per-unit enquiry tracking as separate changes; each needs API work.
6. Make the three redirect tests independent of port 5173.
