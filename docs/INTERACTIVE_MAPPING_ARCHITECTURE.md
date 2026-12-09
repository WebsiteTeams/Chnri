# Interactive Mapping — Architecture

## Phase 1 finding: the engine already existed

The platform already had a complete interactive mapping engine ("PlotMapper", ported into NRI). The brief
asked not to build a duplicate, so this work **extends** it. Nothing was rebuilt.

| Concern | Where it lives (unchanged unless noted) |
|---|---|
| Models | `server/src/models/PlotMap.js` (one per listing: image, type, floors), `PlotMapUnit.js` (one plot/flat + polygon), `PublishedMap.js` (frozen snapshot) |
| Editor API | `server/src/routes/plotmap.routes.js` (owner/admin guarded via `loadOwnedMap` / `loadOwnedListing`) |
| Publish / snapshot / public shape | `server/src/services/plotMap.js` |
| Editor UI | `client/src/plotmap/components/mapping/ImageMapper.jsx` + `useMappingEditor.js` (undo/redo, draft, recovery) |
| Canvas (zoom / pan / pinch, normalised coordinates) | `PolygonCanvas.jsx`, `hooks/useViewport.js`, `utils/geometry.js` |
| Public viewer | `client/src/plotmap/components/map/MapViewer.jsx` (+ `PropertyDetails` side panel / bottom sheet, `PropertyPopup`, `FloorSelector`) |
| Microsite integration | `client/src/microsite/property/sections/ImageMap.jsx` — shows the listing's plot map if one exists, otherwise hand-placed room hotspots |
| Section validation | `server/src/services/micrositeSchema.js` |

Already present and kept as is: polygon drawing/editing, undo/redo, preview as a buyer, save draft, publish /
unpublish, unsaved-work recovery, availability legend filter, "find a plot" box, fit/zoom/full-screen, mobile
bottom sheet, status colours, overlap/self-intersection checks, image-replacement guard (409 unless
`keepShapes`), published snapshots (drafts never reach the public API), contact hiding when the lister is not
cleared.

## What this change added

| Brief item | Implementation |
|---|---|
| Rectangle and circle hotspots | Editor tools **Draw rectangle (R)** / **Draw circle (C)**. One drag produces the outline (`utils/mapFilters.js` → `rectPolygon`, `circlePolygon`). Stored as ordinary polygons (4 / 32 points), so the server's validation, snapshots and old data need no new shape type. Circle keeps its roundness on non-square images. |
| Hierarchy Project → Tower → Floor → Flat | Optional `tower` label on each floor (`PlotMap.floors[].tower`). Floor numbers are unique **per tower**. Viewer shows tower tabs when any floor has a tower; floor manager has a Tower field. No new collection. |
| Map filters (size, price, facing, type) + number search | `MapFilters.jsx`, `utils/mapFilters.js` (pure). Non-matching shapes step back (`data-muted`), nothing is hidden; match count shown; Enter jumps to the first match. Availability filter already existed (legend). |
| Room hotspots with detail panel | `ImageMap.jsx` → `HotspotPanel` (area chip, caption, description, up to 4 photos, enquiry link) docked beside / under the image instead of a hover popup. |
| Room-point editing | Builder `ImageMapEditor`: **drag points to reposition**, area category, per-point photos from the listing. |
| Server validation of mapping payloads | `micrositeSchema.js`: hotspot count ≤ 12, x/y 0–100, label ≤ 80, description ≤ 600, category from a fixed list, ≤ 4 photos, URLs through the existing safe-URL check. Floor tower ≤ 60 chars. |

## Security model (unchanged, verified)
* Editor endpoints require auth and ownership/admin (`loadOwnedMap`); tests assert 401/403 for anonymous and other users, including the new tower endpoints.
* Public endpoint returns only the published snapshot; the property status is re-checked on every read.
* Availability and price shown publicly come from the stored units at publish time; the client never supplies them to the public view.

## Not done (see `MICROSITE_UPGRADE_TEST_REPORT.md`)
Per-template visual identity beyond the existing theme tokens, a restyle of the three-pane builder, a separate
Building/Floor "floor plan per tower" image (all floors still share the one building image), automatic
re-publish when availability changes, polygon *dragging* (moving a whole plot) in the editor, public gallery
lightbox changes, and the suggested file split under `microsite/mapping/` (existing `plotmap/` folder reused).
