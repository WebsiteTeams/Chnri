# Interactive image mapping (PlotMapper): feature, animation and UI workflow report

A technical and product report on the interactive image-mapping feature in this repo — the plot/flat layout editor, the public map viewer, the microsite “Image Mapping” section, and every animation and UI step around them.

This is a documentation report. No application code was changed, committed, pushed or deployed. Statements below are taken from the current working tree.

**Scope:** `client/src/plotmap/**`, `server/src/routes/plotmap.routes.js`, `server/src/services/plotMap.js`, `server/src/config/plotMapConstants.js`, the three plot-map models, and the microsite `imageMap` section/editor that consumes them.

---

## 1. What “image mapping” means in this codebase

The repository has no directory named `imagemapping`. The feature is the **PlotMapper-derived interactive map**, stored under `plotmap` and exposed to users as:

1. **The mapping editor** at `/dashboard/property/:id/mapping` — an owner draws plots (land) or flats (apartments) on one layout image, gives each shape details and a status, then publishes.
2. **The public map viewer** — the same map, read-only, with hover cards, floor switching, status colours, zoom/pan and an optional detail dialog. It appears in:
   - the listing’s microsite **Image Mapping** section (`imageMap`),
   - the standalone iframe embed `/embed/map/:propertyId`.

There is also a **fallback mode** of the microsite section for listings that do not have a plot map: a plain image with up to 12 hand-placed numbered points (“hotspots”). That fallback is part of the same feature family and is covered in section 7.

The two layers can be summarised as:

| Layer | Owner | Data source | Purpose |
|---|---|---|---|
| **Plot map** (PlotMapper port) | Listing owner / staff | `PlotMap`, `PlotMapUnit`, `PublishedMap` | Real plots/flats with polygons, status, price, area, contact and unit photos |
| **Image Mapping section** | Microsite builder | `plot_map` snapshot, or `sectionData.hotspots` | Shows the plot map when one exists; otherwise a manually annotated image |

---

## 2. Architecture and file map

### 2.1 Client

| Area | Files |
|---|---|
| Entry page | `client/src/plotmap/pages/PropertyMappingPage.jsx` |
| Editor shell | `components/mapping/ImageMapper.jsx` |
| Canvas / gestures | `components/mapping/PolygonCanvas.jsx` |
| Shape rendering | `components/mapping/PolygonLayer.jsx`, `PolygonEditor.jsx`, `PolygonPoint.jsx` |
| Toolbar | `components/mapping/MappingToolbar.jsx` |
| Shape form / list | `components/mapping/PropertyForm.jsx`, `PropertyListPanel.jsx` |
| State | `hooks/useMappingEditor.js` |
| Zoom / pan | `hooks/useViewport.js` |
| Viewer | `components/map/MapViewer.jsx`, `PropertyPopup.jsx`, `PropertyDetails.jsx`, `FloorSelector.jsx`, `MapPreview.jsx` |
| Embed | `components/embed/EmbedCodeGenerator.jsx`, `pages/EmbeddedMap.jsx` |
| Utilities | `utils/geometry.js`, `utils/statusConfig.js`, `utils/format.js`, `utils/constants.js`, `utils/config.js` |
| API layer | `services.js` |
| Styles / motion | `plotmap.css` |
| Microsite integration | `client/src/microsite/property/sections/ImageMap.jsx`, `media.js`, `registry.js` |
| Microsite editor | `client/src/pages/dashboard/microsite/MicrositeBuilder.jsx` (`ImageMapEditor`, ~line 688) |

### 2.2 Server

| Area | Files |
|---|---|
| Routes | `server/src/routes/plotmap.routes.js` (mounted at `/api/plot-maps`) |
| Publish / snapshot / views | `server/src/services/plotMap.js` |
| Constants | `server/src/config/plotMapConstants.js` |
| Models | `server/src/models/PlotMap.js`, `PlotMapUnit.js`, `PublishedMap.js` |
| Privacy | `server/src/services/listingAccess.js` (`contactAllowed`, `hideMapContact`) |
| Microsite sync | `server/src/routes/microsite.routes.js`, `server/src/services/microsites.js`, `server/src/models/Microsite.js` |
| Admin sync | `server/src/routes/admin.routes.js` |

### 2.3 Routing

`client/src/App.jsx`:

- `/dashboard/property/:id/mapping` → `PropertyMappingPage` (auth-protected dashboard route)
- `/embed/map/:propertyId` → `EmbeddedMap` (public, no navbar, no login)
- Microsite section registered as `imageMap` in `client/src/microsite/property/registry.js`, anchor `#ms-image-map`.

---

## 3. Data model

### 3.1 `PlotMap` — one map per listing

```js
property        ObjectId ref Property   // unique: one map per listing
createdBy       ObjectId ref User
type            'LAND' | 'APARTMENT'
layoutImage     { url, publicId } | null
floors          [{ floorName, floorNumber, order }]
mapStyle        'ALWAYS' | 'HOVER'
publishStatus   'DRAFT' | 'PUBLISHED'
hasUnpublishedChanges  Boolean
publishedAt     Date | null
timestamps      true
```

Important invariants:

- **One image per listing.** Unlike standalone PlotMapper, a floor has **no image of its own**. For an apartment, the single image is the building/floor layout and every floor’s flats are drawn on that same image.
- `type` is derived from the listing (`apartment` → `APARTMENT`, everything else → `LAND`) but **follows the listing type until something has been mapped**. Once units exist, changing the listing type does not silently flip the map.
- Switching a map to `LAND` clears `floors` (only when it has no units).
- `hasUnpublishedChanges` is the “draft differs from public” flag. It is set on every edit and cleared on publish.

### 3.2 `PlotMapUnit` — one polygon (plot or flat)

The model is called `PlotMapUnit`; PlotMapper called the same object a “property”. The UI calls it a **plot** (land) or **flat** (apartment).

```js
map              ObjectId ref PlotMap        // index
floorId          ObjectId | null             // null for LAND
floorNumber      Number | null               // copied from the floor on every save
floorName        String
type             'PLOT' | 'FLAT'
propertyNumber   String  required, max 30
name             String  max 120
dimensions       String  max 80              // free text, e.g. "30 × 40 ft"
area             Number | null
areaUnit         'sq.ft' | 'cent' | 'ground' | 'acre' | 'sq.m'
flatType         Apartment | Studio | Duplex | Penthouse | Villa | ''
bhk              1–5 BHK | null
facing           String max 30
price            Number | null
priceType        'TOTAL' | 'PER_SQFT' | 'PER_CENT' | 'PER_SQM' | 'ON_REQUEST'
status           'AVAILABLE' | 'RESERVED' | 'BOOKED' | 'SOLD'
description      String max 5000
contactName      String max 80
contactPhone     String max 30
images           [{ url, publicId }] max 10
polygon          [{ x, y }] 3–500 normalized points
```

Constraints:

- Unique index on `{ map, floorId, propertyNumber }` — a number is unique **inside one floor** (or one land layout) but may repeat on other floors.
- Polygon points are validated to `0 ≤ x,y ≤ 1` and rounded to 6 decimals.
- Every write copies the floor’s number/name onto the unit, so a published snapshot carries its own floor label.

### 3.3 `PublishedMap` — frozen public snapshot

```js
map          ObjectId ref PlotMap   // unique
property     ObjectId ref Property  // index
project      Mixed                  // public project shape
floors       [Mixed]                // [] for LAND
properties   [Mixed]                // public unit shapes
version      Number                 // incremented on every publish
publishedAt  Date
timestamps   true
```

The public API and microsite read **only** from `PublishedMap`. Editing a draft never changes what visitors see until the next publish.

### 3.4 Domain constants

`server/src/config/plotMapConstants.js`:

- Map types: `LAND`, `APARTMENT`
- Map styles: `ALWAYS`, `HOVER`
- Unit types: `PLOT`, `FLAT`
- Statuses: `AVAILABLE`, `RESERVED`, `BOOKED`, `SOLD`
- `MIN_POLYGON_POINTS = 3`, `MAX_POLYGON_POINTS = 500`
- `MAX_UNIT_IMAGES = 10`, `MAX_FLOORS = 200`
- `mapTypeFor(propertyType)`

Status colours live in `client/src/plotmap/utils/statusConfig.js`:

| Status | Colour | Fill opacity | Hover | Selected |
|---|---|---|---|---|
| AVAILABLE | `#16a34a` | 0.28 | 0.50 | 0.60 |
| RESERVED | `#f59e0b` | 0.30 | 0.52 | 0.62 |
| BOOKED | `#2563eb` | 0.28 | 0.50 | 0.60 |
| SOLD | `#dc2626` | 0.28 | 0.50 | 0.60 |
| Draft / unsaved | `#4f46e5` | — | — | — |

Counts are **never stored**. Both client and server derive them from the units (`countByStatus` / `countByStatus` + `toStatistics`), so the legend can never disagree with the shapes.

---

## 4. API surface

All routes are mounted at `/api/plot-maps`. Every response uses the repo’s `{ data }` envelope. The client (`client/src/plotmap/services.js`) unwraps `res.data.data`.

### 4.1 Access helpers

- `loadOwnedListing(req, propertyId)` — requires login, validates the ID, and allows:
  - the listing owner, or
  - an admin, or
  - an employee whose staff scope manages that owner (`managesUserId`).
- `loadOwnedMap` / `loadOwnedUnit` reuse the same check through the listing.
- Public routes require no login.

### 4.2 Endpoints

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| `GET` | `/public/property/:idOrSlug` | No | Published snapshot only; 404 for unknown / pending / rejected listings; `Cache-Control: public, max-age=30, stale-while-revalidate=30` |
| `GET` | `/property/:propertyId` | Yes | Editor view `{ project, floors }`; never creates a map |
| `PUT` | `/property/:propertyId` | Yes | Create/update the ONE image and `mapStyle`; accepts a URL string or `{ url, publicId }`; requires `http(s)` and ≤ 600 chars |
| `DELETE` | `/property/:propertyId` | Yes | Deletes the published snapshot first, then units, then the map |
| `POST` | `/:mapId/publish` | Yes | Freezes a snapshot; returns `publishedAt`, `version`, `propertyCount` |
| `POST` | `/:mapId/unpublish` | Yes | DRAFT + delete snapshot |
| `POST` | `/:mapId/floors` | Yes | One floor `{ floorName, floorNumber }` or `{ floors: [...] }`; apartments only; max 200 total; duplicate floor numbers rejected |
| `PUT` | `/:mapId/floors/:floorId` | Yes | Rename/renumber; also updates every flat’s copied `floorNumber` / `floorName` |
| `DELETE` | `/:mapId/floors/:floorId` | Yes | Deletes the floor **and its flats**; returns `deletedFlats` |
| `GET` | `/:mapId/units?floorId=&status=` | Yes | Numeric-aware sort (`Plot 2` before `Plot 10`) |
| `POST` | `/:mapId/units` | Yes | Creates a plot/flat; copies floor; sets `type` from map type |
| `PUT` | `/units/:id` | Yes | Partial update (e.g. only `{ status }` or only `{ polygon }`) |
| `DELETE` | `/units/:id` | Yes | Deletes one shape |
| `POST` | `/microsites/:id/publish` | Yes | Publishes microsite, then calls `syncForProperty` (non-explicit) |
| `POST` | `/microsites/:id/sync-map` | Yes | Retries map publication with `{ explicit: true }` |

### 4.3 Write safety

- Unit writes are filtered through `EDITABLE_FIELDS`, preventing mass assignment.
- Numbers are validated (`area`, `price` ≥ 0), enums are checked against the constants, image arrays are capped and normalised.
- `propertyNumber` is trimmed and required.
- Polygon validation rejects out-of-range points and wrong counts.
- Duplicate `propertyNumber` is mapped to a friendly `409` (“That number is already used on this floor / layout”).
- Changing a unit’s floor is resolved through `resolveFloor`, and the unit’s stored floor name/number are updated.

---

## 5. Geometry and coordinate system

This is the core design decision that makes the feature work at every screen size.

### 5.1 Normalized coordinates

- Every polygon point is stored as `{ x, y }` in **0..1** relative to the image.
- `utils/geometry.js` converts normalized data to natural image pixels (`toPixels`), to SVG points (`toSvgPoints`), and back.
- The server rounds points to 6 decimals, which is sub-pixel accurate even on a 10,000 px image.
- Clamping keeps new points inside the image (`clampPoint`).

### 5.2 The stage transform

`PolygonCanvas` renders the image at its **natural pixel size** inside a stage; the stage is moved and scaled with a CSS transform:

```
translate(view.x, view.y) scale(view.scale)
```

The SVG overlays the image with the same `viewBox`, so polygons pan and zoom with it. Stroke widths use `vector-effect: non-scaling-stroke`, so outlines stay a constant on-screen width at every zoom.

### 5.3 Viewport math (`useViewport`)

- `fit()` — fits the whole image in the container and centres it; stores the fit scale.
- `minZoom` / `maxZoom` are multiples of the fit scale (editor `0.5–16`; viewer `1–10`).
- `zoomAt(factor, clientX, clientY)` — keeps the point under the cursor fixed.
- `zoomBy`, `zoomIn` (1.4×), `zoomOut` (÷1.4).
- `resetZoom()` — 100%, i.e. one image pixel = one screen pixel, centred.
- `focusBounds(bounds, padding)` — zooms to a polygon (used when selecting from the list).
- `clientToNormalized` / `normalizedToClient` — exact screen ↔ image conversion at any pan/zoom.
- Re-fits on image load and on container resize **only if the user has not zoomed manually**.
- Wheel handling is registered manually (`{ passive: false }`), because React’s wheel listener is passive.

### 5.4 Label placement

`getLabelPosition` puts the number at the point “deepest inside” the polygon:

- centroid first, if it lies inside;
- otherwise a 12×12 grid search inside the bounding box, choosing the point with the greatest distance to the nearest edge.

`getLabelFontSize` scales the font to fit the polygon’s width, its depth, and the image height, with a minimum readable size. `PolygonLayer` hides labels below `7 px` on screen so tiny zoomed-out shapes do not turn into mush.

### 5.5 Gestures (`PolygonCanvas`)

- **Tap vs drag:** a pointer may move up to **5 px** and still count as a tap/click (`TAP_MOVE_TOLERANCE`).
- **Pan:** left-drag on empty canvas, or middle-mouse drag anywhere.
- **Pinch:** second finger switches to pinch-zoom and cancels any drag in progress; one remaining finger is ignored until lifted.
- **Drag takeover:** `onDragStart` can return `{ move, end }` to drag a vertex/midpoint instead of panning.
- **Closing a shape:** in draw mode, clicking within **12 px** of the first point (`CLOSE_SNAP_DISTANCE`) or clicking its halo closes the polygon.
- Double-click / right-click on a vertex deletes it (edit mode); the handler is disabled on the rest of the canvas.

---

## 6. Editor UI workflow

### 6.1 Entry points

The mapping editor is reachable from:

- `MyProperties` — a “Map” button per listing;
- `PropertyStatus` — a “Map” button;
- `PropertyForm` — “Open the mapping editor →” once a map image is saved;
- the microsite builder’s Image Mapping settings — “Open the mapping editor” / “Map plots / flats with status”.

The listing form also has an optional map-image picker. Saving there calls `mapService.save(property.id, { layoutImage })`, which is what makes the editor link appear.

### 6.2 Step 1 — upload the one map image

`PropertyMappingPage` shows `LayoutUpload` when the map has no image:

- drag-and-drop or click to choose;
- JPG / PNG / WEBP, max 5 MB (the `/api/upload` limit);
- or paste a full `http(s)` image URL;
- upload progress is shown;
- copy differs for land (“Upload the land layout… every plot is drawn on top of it”) and apartment (“One image for the complete building / floor layout…”).

There is a dedicated “Replace the map image” flow later. Its confirmation warns that shapes are stored relative to the image size, so they stay aligned only if the new image has the **same framing** (e.g. a sharper version of the same layout).

### 6.3 Step 2 — floors (apartments only)

If the listing is an apartment and has no floors, the page becomes a single “Add the building’s floors” card:

- floor number (`0` = ground, negatives = basement);
- optional “Up to” to add a run in one go;
- optional custom name for a single floor;
- defaults: `Ground Floor`, `Floor N`, `Basement N`;
- max **100 floors per submission**, **200 per map** (server);
- duplicate floor numbers rejected.

Once floors exist, the header gains a floor selector, add/rename/delete controls, and a per-floor status summary. Deleting a floor warns that its flats will be deleted too. Switching floors with unsaved shapes asks for confirmation.

The floor selector is the only “which image” control for apartments — there is no per-floor image, by design.

### 6.4 Step 3 — draw and edit shapes

`ImageMapper` is the editor shell. It holds four modes (`MappingToolbar` / keyboard):

| Mode | Key | What it does | Hint shown |
|---|---|---|---|
| Select | `V` | Click a shape to view its details; drag to pan; scroll to zoom | “Click a shape to view its details…” |
| Draw | `D` | Click each corner; click the first point or press Enter to finish; Esc cancels | “Click each corner…” |
| Edit | `E` | Drag corners; click a `+` midpoint to add a corner; double/right-click a corner to delete it | “Select a shape, then drag its corners…” |
| Delete | `X` | Click a shape to delete it | “Click a shape to delete it.” |

Drawing specifics:

- a draft needs **at least 3 points**; “Complete polygon” is disabled below that;
- the next shape number is guessed from the highest existing number (`A-402` → `A-403`, `07` → `08`), or seeded from the floor (`1201` for floor 12, `G01` for ground);
- new shapes get sensible defaults: `AVAILABLE`, `sq.ft`, `TOTAL` price for flats / `PER_SQFT` for plots, `FLAT`/`PLOT` type, current `floorId`;
- draft shapes are dashed and indigo (`DRAFT_COLOR`);
- “Undo point”, “Cancel”, and a live point count sit in a floating bar;
- the cursor preview draws a dashed line to the pointer and, once 3 points exist, a faint closing line;
- a first-point halo appears once the shape can close.

Editing specifics:

- corner handles are screen-sized (divided by the zoom scale), so they stay the same size at any zoom;
- midpoint `+` handles insert a vertex on click/drag;
- an edit overlay draws a dashed outline and dims the base shape underneath;
- deleting a vertex is blocked at 3 points (“A shape needs at least 3 corners”);
- “Reset shape” restores the last saved polygon;
- “Redraw” replaces the polygon of an existing shape without losing its details.

### 6.5 Step 4 — fill in the shape details

Selecting a shape opens `PropertyForm` (desktop side panel, mobile bottom sheet). Fields:

- status (four colour-coded buttons);
- floor (flats only);
- plot/flat number + optional name;
- flat type + BHK (flats only);
- area + area unit;
- free-text measurements + facing;
- price + price type (`ON_REQUEST` disables the price field);
- description;
- contact name + phone;
- up to 10 unit photos.

Actions: Save, Discard/Close, Delete, Edit shape, Redraw, Reset shape. A shape with unsaved polygon changes is marked dirty in the list.

`PropertyListPanel` (desktop right panel / mobile drawer) shows:

- search by number or name;
- four status counters;
- a scrollable list with status badge, area, price and a dirty dot;
- selecting an item focuses/zooms the map on its polygon and closes the mobile drawer.

### 6.6 Step 5 — save, preview, publish

Saving has two paths:

1. **Form save** — saves the full shape (new or existing) through `propertyService.create` / `.update`.
2. **Save all shapes** — `saveAllShapes()` sends only `{ polygon }` for each dirty existing shape via `Promise.allSettled`; it reports partial failures. New shapes cannot be bulk-saved because they still need details.

Publish:

- warns if new shapes are unsaved (“Publish anyway?”);
- saves dirty polygons first;
- calls `POST /:mapId/publish`;
- on success says “Published! The listing’s microsite now shows this version”;
- on failure, keeps the editor usable and shows the server message.

Preview (`MapPreview`) renders the **draft** with the same `MapViewer` visitors will see, plus “Save draft” and “Publish map”. The footer distinguishes “You have unsaved shape changes” from “Visitors see this only after you publish.”

### 6.7 Embed workflow

Once the map is published, the header’s “Embed” button opens `EmbedCodeGenerator`:

- live iframe preview;
- copyable iframe snippet;
- editable width / height, border, fullscreen, lazy loading;
- the embed URL (never changes; always loads the latest published version);
- the listing’s public page URL;
- step-by-step instructions for WordPress / Wix / Squarespace.

Before publication the modal instead shows “Publish the map to get the embed code.”

### 6.8 Keyboard shortcuts

Shortcuts are ignored while focus is inside an input, textarea, select, contenteditable, or a dialog.

| Shortcut | Action |
|---|---|
| `V` / `D` / `E` / `X` | Select / Draw / Edit / Delete mode |
| `Ctrl/⌘ + Z` | Undo |
| `Ctrl/⌘ + Shift + Z` or `Ctrl/⌘ + Y` | Redo |
| `Ctrl/⌘ + S` | Save all shape changes |
| `Esc` | Cancel draft → deselect shape → back to Select |
| `Enter` (draw) | Complete polygon |
| `Backspace` (draw) | Undo last point |
| `Delete` / `Backspace` | Delete selected vertex (if > 3 points) or selected shape |
| `+` / `=` | Zoom in |
| `-` | Zoom out |
| `0` | Fit image |
| `1` | Reset to 100% |

### 6.9 Undo, redo and dirty tracking

`useMappingEditor` is a `useReducer` state machine:

- `items`, `saved` polygons, `selectedId`, `selectedVertex`, `mode`, `draft`, `redrawId`, `past`, `future`;
- **history limit 100**;
- history snapshots store the draft plus every item’s polygon;
- entering/leaving draw mode clears history for draft points (they make no sense outside draw mode);
- `dirtyIds` = saved items whose polygon differs from the server copy (`pointsEqual`);
- `newItemIds` = unsaved shapes;
- `itemSaved` swaps the temporary `new-…` ID for the server ID.

Dirty state flows up to the page:

- `onDirtyChange` powers the floor-switch confirmation;
- a `beforeunload` guard warns before closing the tab with unsaved work;
- the `Save` button shows a count badge and is disabled when nothing is dirty.

### 6.10 Responsive layout

- **Desktop (≥ 1024 px):** left tool rail (`lg:w-52`), centre canvas, right details panel (`w-96`).
- **Mobile / tablet:** horizontal toolbar; details open in a right drawer that becomes a bottom sheet; the shape list opens in a second drawer. An edit-mode floating bar offers “Done”.
- The mode hint is a floating pill at the top; the zoom percentage sits bottom-left; drawing actions sit bottom-centre.
- The canvas owns touch gestures (`touch-none`), so browser scroll does not fight pan/pinch.

---

## 7. Public viewer workflow

### 7.1 The microsite Image Mapping section

`client/src/microsite/property/sections/ImageMap.jsx` has two distinct modes.

**Mode A — the listing has a plot map** (`p.plot_map?.project?.layoutImage`):

- renders `PlotMapSection`, which uses the same `MapViewer` as the embed;
- heading defaults to “Floor Plans & Availability” (apartment) or “Plot Layout & Availability” (land);
- lead text tells visitors to pick a floor/flat or a plot;
- during an owner preview of an unpublished draft, a chip says “Preview of your map draft — visitors see it once the map is published.”

**Mode B — no plot map** (plain listing or builder project):

- a hand-annotated image with numbered points;
- image precedence: builder-chosen image → `floor_plan_url` → first listing photo;
- up to **12 hotspots** (`HOTSPOT_LIMIT`);
- points are stored as percentages of the image, so they hold their place at any size;
- points can be added by clicking the image, captioned, and removed — there is no drag-to-reposition;
- each point opens a caption card, and a side list mirrors the points;
- the section renders **nothing** when there is no image at all, or when the only image comes from the listing and no hotspot was placed on it. A builder-chosen `data.image` always renders, even with zero points.

The microsite builder’s `ImageMapEditor` reflects the same rule:

- if a plot map exists, it replaces the hotspot editor with a short summary (“This section shows the listing’s interactive flat/plot map… Publishing this microsite also publishes the map”) and a link to the mapping editor;
- otherwise it shows the image chooser, URL field, click-to-add canvas and per-point label/description fields;
- it always offers the mapping-editor link for real property listings (“Map plots / flats with status”).

### 7.2 Viewer interactions (`MapViewer`)

- **Hover (mouse):** shows `PropertyPopup` at the polygon’s top edge, or below if there is no room. The popup is clamped to the window.
- **Click (mouse):** opens `PropertyDetails`.
- **Touch:** first tap shows the card, a second tap on the same shape opens details; tapping empty space clears.
- **Floor switching (apartment):** `FloorSelector` pills; only the active floor’s flats are drawn; the legend and counts update with the floor.
- **Zoom controls:** +, −, fit.
- **Wheel:** page scroll keeps working; **Ctrl/⌘ + wheel** zooms. Using plain wheel flashes “Hold Ctrl and scroll to zoom” for 1.2 s.
- **Legend:** four status dots; land maps also show per-status counts.
- **Details dialog:** photos (with thumbnails), floor, type, configuration, area, measurements, facing, price, status, description, contact, “Enquire now” / “Call”, and an optional “View full details” link.
- **Popup content:** title (“Plot 12” / “Flat A-402”), name, floor, BHK, area, measurements, facing, short price, status badge.

Contact resolution in the dialog: unit contact phone first, else the project contact phone; email from the project. Both come from the published snapshot, already privacy-filtered.

### 7.3 Rendering rules

`MapViewer` passes to `PolygonLayer`:

- `labelsOnly={!isApartment}` — land layouts show **only numbers** until hover/selection; in the default `ALWAYS` style, flats are filled with their status colour;
- `hideIdle={project.mapStyle === 'HOVER'}` — a “clean photo” style where shapes stay invisible until hovered/selected (this applies to flats too).

Selected shapes get a darker outline and 3 px stroke; hovered 2.5 px; idle 1.75 px. Unsaved shapes are dashed. Invisible shapes still receive the pointer because their fill is painted at 0 opacity.

### 7.4 Embed viewer

`/embed/map/:propertyId`:

- no navbar, dashboard or login;
- fetches only `GET /plot-maps/public/property/:idOrSlug`;
- fills the iframe (`100dvh` where supported);
- sets the document title to the project name;
- unpublished maps, unknown IDs and network errors all show the same neutral “This property map is currently unavailable.”;
- the iframe URL carries only the listing ID, so the same snippet keeps working after edits — it always loads the latest **published** snapshot.

### 7.5 Public page and microsite data

`hydrateProperty` in `microsite.routes.js` attaches:

- `plot_map = publishedView(propertyId)` for visitors;
- `plot_map = draftView(propertyId)` for the owner’s own previews (`draftMap`).

That is why the microsite can show a draft preview chip without ever exposing draft data publicly.

---

## 8. Publish, snapshot and sync lifecycle

### 8.1 Publishing a map

`publishMap(map)`:

1. `assertPublishable` — a layout image is required; an apartment also needs at least one floor.
2. Loads the listing and all units (numeric order).
3. Upserts `PublishedMap` with:
   - public project shape,
   - sorted floors (apartment only),
   - public unit shapes,
   - `publishedAt`,
   - `$inc: { version: 1 }`.
4. Sets the map `publishStatus = 'PUBLISHED'`, `hasUnpublishedChanges = false`, `publishedAt`.

An empty unit list is publishable as long as the image (and floors) exist.

### 8.2 Unpublishing

- `publishStatus = 'DRAFT'`, `hasUnpublishedChanges = true`, delete the `PublishedMap`.
- `publishedAt` is **kept** deliberately, so the system can remember that this map was once live.

### 8.3 Microsite integration (`syncForProperty`)

Publishing a microsite also tries to take the listing’s map live. It **never throws**, so a map problem cannot undo the microsite publication, but it is not silent either.

| Result | When | UI |
|---|---|---|
| `not_applicable` | Listing has no map | Hidden |
| `incomplete` | No image, or apartment with no floors | “Plot map not published: …” + “Try again” |
| `up_to_date` | Already live and unchanged | Hidden |
| `published` | Just published | Hidden (toast on manual retry) |
| `unpublished` | Map was taken offline on purpose and no `explicit` flag | Notice + **“Publish the map”** |
| `failed` | Any error | Error notice + “Try again” |

The explicit flag matters:

- publishing the **microsite** calls `syncForProperty` without `explicit`, so a map the owner deliberately took offline **stays offline**;
- the notice’s “Publish the map” calls `POST /microsites/:id/sync-map` with `{ explicit: true }`, which is the owner explicitly asking to put it back;
- the editor’s own “Publish map” calls `POST /plot-maps/:mapId/publish` directly, which is inherently explicit.

`Microsite.mapSync` stores `{ status, message, attemptedAt }`; `MapSyncNotice` hides the happy/irrelevant states.

### 8.4 Deletion

`DELETE /property/:propertyId` removes the published snapshot **first** (so the public map stops immediately), then all units, then the map. The editor returns to the “upload an image” state.

### 8.5 Caching

The public map response is cacheable for 30 seconds with a 30-second stale-while-revalidate window. Status changes therefore appear within about a minute even behind a CDN.

---

## 9. Animation and motion

The feature’s motion design is deliberately restrained. The canvas itself is **not** animated during pan/zoom — it uses a single CSS transform, which stays smooth and avoids per-frame React work. Animation is reserved for entrances and gestures.

### 9.1 Plot-map CSS (`client/src/plotmap/plotmap.css`)

| Element | Animation | Duration / easing | Trigger |
|---|---|---|---|
| Polygon fill | `fill-opacity` transition | 120 ms ease | Hover / selection (opacity only; status colour changes are instant) |
| Hover card (`role="tooltip"`) | `pm-pop` | 180 ms `cubic-bezier(.16, 1, .3, 1)` | Popup mounts on hover |
| Dialog (`role="dialog"`) | `pm-rise` | 320 ms `cubic-bezier(.16, 1, .3, 1)` | Details / preview / embed modal opens |
| Polygons (`map-polygon`) | `pm-fade` | 350 ms ease | Shapes mount (including floor switch) |

Keyframes:

```css
@keyframes pm-pop  { from { opacity: 0; transform: translateY(6px) scale(.97); } }
@keyframes pm-rise { from { opacity: 0; transform: translateY(18px) scale(.985); } }
@keyframes pm-fade { from { opacity: 0; } }
```

Notes:

- The tooltip selector is `.pm-root[role="tooltip"]` because the popup element itself carries the `pm-root` class (it is portalled into the page body or the preview iframe’s document).
- The dialog selector is `.pm-root > [role="dialog"]`, matching `Modal`’s direct dialog child.
- `pm-fade` runs whenever a polygon mounts. In an apartment, switching floors mounts a new set of flats, which is why the new floor visibly fades in; on a land map it plays once when the data loads.
- Stroke width uses `vector-effect: non-scaling-stroke`, so zooming does not animate or blur the outlines.

### 9.2 Reduced motion (plot map)

```css
@media (prefers-reduced-motion: reduce) {
  .pm-root, .pm-root * {
    animation-duration: .01ms !important;
    transition-duration: .01ms !important;
  }
}
```

This disables the pop, rise, fade and fill transition without changing layout or behaviour.

### 9.3 Microsite motion integration

The microsite wraps the whole page in `<MotionConfig reducedMotion="user">` in `MicrositeRenderer`. That drops movement but keeps opacity fades for every Framer Motion animation.

Around the map section:

- `PlotMapSection` wraps `MapViewer` in `<Reveal delay={0.1}>` — a 0.85 s rise-and-fade (`y: 28 → 0`, `EASE = [0.16, 1, 0.3, 1]`) that runs once when the section scrolls into view.
- The fallback hotspot image is also inside `<Reveal delay={0.1}>`.
- Hotspot buttons are `motion.button` with `animate={{ scale: on ? 1.18 : 1 }}`, spring `stiffness: 320, damping: 20` — the active point grows.
- Hotspot captions use `AnimatePresence` with a 0.25 s fade/rise/scale entrance and a matching exit.
- The hotspot side list uses `<Stagger gap={0.06}>`, and each card lifts on hover (`lift={-3}`).
- Inactive hotspots carry the `ms-pin` class, which adds the pulsing ring from `premium.css`:

```css
.msb .ms-pin::after {
  border: 2px solid var(--ms-secondary);
  opacity: 0;
  animation: ms-pulse 2.6s ease-out infinite;
}
@keyframes ms-pulse {
  0%       { transform: scale(.7); opacity: .7; }
  70%,100% { transform: scale(1.5); opacity: 0; }
}
```

- `premium.css` also disables its own CSS animations and transitions under reduced motion, complementing `MotionConfig`.

### 9.4 Gesture feedback (motion without keyframes)

- Cursor changes: crosshair (draw), not-allowed (delete), grab/grabbing (pan/select).
- The draft preview line follows the pointer in real time.
- Midpoint and corner handles scale inversely with zoom so they feel constant.
- The zoom percentage updates live.
- On the public viewer, the “Hold Ctrl and scroll to zoom” hint fades via opacity over 1.2 s.
- Map focus from the property list animates by changing the transform directly (no tween), which is instant but spatially clear.

### 9.5 Why this matters

The animation budget is spent on **state changes the user must notice**: a popup appeared, a dialog opened, a floor changed, a hotspot is active. It is not spent on the canvas, where continuous motion would compete with drawing accuracy and hurt performance on large layout images.

---

## 10. Security, privacy and access

### 10.1 Authentication and ownership

- Every editor endpoint requires `requireAuth`.
- Ownership is checked through the listing, not through who created the map.
- Admins always pass; employees pass only when the owner is in their staff scope (`managesUserId`).
- Invalid ObjectIds produce `400`; unknown records produce `404`; someone else’s listing produces `403`.

### 10.2 Mass assignment and validation

- `EDITABLE_FIELDS` is an explicit allow-list; unknown keys are dropped.
- Enums, numbers, image counts, string lengths and polygons are validated server-side.
- Image URLs must be `http(s)` and ≤ 600 characters.
- The embed generator sanitises width/height to `[0-9a-z%.]` before inserting them into HTML attributes.

### 10.3 Public exposure

The public route exposes only the published snapshot and only these project fields:

`_id`, `propertyId`, `name`, `slug`, `type`, `location` (locality + city), `layoutImage`, `contactPhone`, `contactEmail`, `address`, `mapStyle`.

Unit fields are similarly limited; raw drafts, internal IDs of other entities, and private listing data are not exposed.

### 10.4 Contact and address privacy

- `publishedView` always sets the street address to `''` — the exact address is never published through the map.
- `contactAllowed(listing, owner)` is true only when the listing is `active` **and** the advertiser’s account is not `suspended`.
- If contact is not allowed, `hideMapContact` blanks the project phone/email and every unit’s `contactName` / `contactPhone`.
- The decision is made **at read time**, not only at publish time, so a listing closed after publication stops leaking contact immediately.
- Listings with status `pending` or `rejected` return `404` from the public map route.

### 10.5 Embed safety

- The embed page only reads the public endpoint.
- Unpublished, unknown and errored states are indistinguishable to a visitor.
- The iframe URL contains only the listing ID; no token or private identifier.
- The iframe snippet uses a fixed origin from `VITE_PUBLIC_APP_URL`, falling back to the dashboard’s current origin — no hard-coded domain.

---

## 11. Performance notes

- **Normalized coordinates** mean no re-computation when the container resizes; the same data is valid at every size.
- **One transform** on the stage keeps pan/zoom off the React render path.
- **Memoised label placement** (`useMemo` per polygon array) avoids the heaviest geometry work on every render.
- **`PolygonLayer` is `memo`ised**.
- **No fetch on hover** — `MapViewer` receives all data once and looks up by ID.
- **Counts are derived**, not stored, so there is no extra write or consistency job.
- **Published snapshot** means the public read is a single indexed lookup plus one snapshot read, not a per-request aggregation over units.
- **30-second cache** absorbs traffic spikes on the embed.
- **Lazy iframe loading** is on by default in the generated embed code.
- **Floor filtering** keeps the rendered polygon count to one floor at a time in apartments.

---

## 12. Limitations and edge cases

- **One image per listing.** Replacing it can misalign existing shapes unless the framing matches; the UI warns but cannot detect a mismatch.
- **No per-floor images** (intentional simplification from PlotMapper).
- **Polygons only** — no curves, holes, multipolygons or rotation.
- **Draw mode requires precision on touch**, although pinch/pan and 5 px tap tolerance help.
- **Fallback hotspots cannot be dragged** after placement; they must be deleted and re-added. They are capped at 12.
- **Hotspots store percentages**, so they survive resizing but not a different image with different framing.
- **Publishing does not require a single unit**, so an image + floors can go live empty.
- **A deliberately unpublished map stays offline** when the microsite is republished; the owner must explicitly publish it.
- **Public cache** means a status change can take up to ~60 seconds to appear.
- **Contact details in the snapshot may be stale** if the owner edits their profile; access is re-checked live, but the values themselves update only on the next publish.
- **Server tests exist** for publication and privacy (`server/test/phase1.test.js`, `server/test/microsites.test.js`), but there are **no plot-map client tests** in `client/test`.
- **`MapPreview` uses local draft items**, so it can show unsaved polygons; the public route never does.
- **`hideIdle` / `labelsOnly`** trade discoverability for a clean photo; visitors must hover to see shapes on a `HOVER`-style map.

---

## 13. Test and build status

Run in this working tree during the report work:

- `client/npm test` (Node test runner) — **passes**.
- `client/npm run build` (Vite) — **completes successfully** (production bundle emitted; the map viewer is split into its own `MapViewer-*.css` asset, and the microsite renderer has its own chunk).

Relevant server coverage (not re-run as part of this report):

- `server/test/phase1.test.js` — hidden listing returns no public map; public map shows a published snapshot and hides contact.
- `server/test/microsites.test.js` — “plot map publication” suite: microsite publish syncs the map, offline maps stay offline, explicit retry works, sync failures are reported.

---

## 14. Key file index

| File | Why it matters |
|---|---|
| `client/src/plotmap/pages/PropertyMappingPage.jsx` | Upload/replace image, add floors, floor controls, embed modal |
| `client/src/plotmap/components/mapping/ImageMapper.jsx` | Editor shell, modes, save/publish, keyboard, responsive panels |
| `client/src/plotmap/hooks/useMappingEditor.js` | Undo/redo, draft, dirty tracking, temp IDs |
| `client/src/plotmap/components/mapping/PolygonCanvas.jsx` | Pointer/gesture engine, pinch/pan/tap, image stage |
| `client/src/plotmap/hooks/useViewport.js` | Fit/zoom/focus and normalized ↔ screen math |
| `client/src/plotmap/components/mapping/PolygonLayer.jsx` | Status fills, labels, hover/selection states |
| `client/src/plotmap/components/mapping/PolygonEditor.jsx` | Draft preview, corner and midpoint handles |
| `client/src/plotmap/components/mapping/PropertyForm.jsx` | All plot/flat detail fields |
| `client/src/plotmap/components/map/MapViewer.jsx` | Public read-only map, floors, legend, popup, details |
| `client/src/plotmap/components/map/PropertyPopup.jsx` | Hover card placement and content |
| `client/src/plotmap/components/map/PropertyDetails.jsx` | Detail dialog, photos, contact, enquiry |
| `client/src/plotmap/components/embed/EmbedCodeGenerator.jsx` | iframe snippet, live preview, URLs |
| `client/src/plotmap/pages/EmbeddedMap.jsx` | Public iframe route |
| `client/src/plotmap/plotmap.css` | Scoped styles and all map animations |
| `client/src/microsite/property/sections/ImageMap.jsx` | Plot-map section + hotspot fallback |
| `client/src/pages/dashboard/microsite/MicrositeBuilder.jsx` | Hotspot editor and plot-map summary |
| `server/src/routes/plotmap.routes.js` | Every map/floor/unit/publish endpoint and ownership check |
| `server/src/services/plotMap.js` | Snapshot publish, public/draft views, validation, sync |
| `server/src/services/listingAccess.js` | Contact hiding rules |
| `server/src/models/PlotMap.js` | One map per listing, one image |
| `server/src/models/PlotMapUnit.js` | Polygon unit schema and unique number index |
| `server/src/models/PublishedMap.js` | Frozen public snapshot and version |
| `server/src/config/plotMapConstants.js` | All enums and limits |

---

## 15. One-paragraph summary

Image mapping is a two-layer system: a full polygon editor that turns one listing image into an interactive plot/flat map, and a microsite/iframe viewer that renders the published snapshot. Data is normalized to the image, so shapes align at any size; edits are draft-only until a versioned publish freezes a snapshot; a microsite publish syncs the map without ever forcing a deliberately offline map back online. The editor is a four-mode canvas (select, draw, edit, delete) with undo/redo, keyboard shortcuts, responsive panels and a full shape form. The viewer adds hover cards, touch-first details, floor switching, a status legend, and a Ctrl/⌘-wheel zoom hint. Motion is intentionally small and purposeful — 180 ms popup pop, 320 ms dialog rise, 350 ms polygon fade, 120 ms fill transition, plus a scroll reveal and spring/pulse on microsite hotspots — with reduced-motion honoured in both CSS and Framer Motion. Privacy is enforced at read time: only published snapshots are public, street addresses are removed, and contact details are shown only for active listings whose advertiser is not suspended.
