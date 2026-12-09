# Microsite & Interactive Mapping Upgrade — Test Report

Run locally against a throwaway MongoDB / the e2e database (`rni_e2e`); no production data.

## Results
| Suite | Result |
|---|---|
| Client unit (`npm test`, `client/test`) | **100 / 100 pass** (9 new: filters, price/area derivation, rectangle & circle geometry) |
| Server (`npm test`) | **343 pass, 0 fail, 6 todo** (todo = known notification defects documented earlier). 8 new tests: towers (4), hotspot validation (4). Needs something listening on `localhost:5173` (share-redirect tests); without it 6 unrelated tests fail with ECONNREFUSED — an environment issue |
| New browser tests (Chromium) | **6 / 6 pass** (one of them, OWNER-SITE-10 brochure collection, hit a local 20 s navigation stall on its first run and passed on rerun): OWNER-MAP-08 towers, OWNER-MAP-09 filters + search, OWNER-MAP-10 rectangle & circle drawing → saved polygons inside 0..1, OWNER-SITE-09 hotspot detail panel + API refusal of bad points, OWNER-MAP-11 width sweep |
| Existing Owner plot-map + microsite-editor specs (regression) | **15 / 15 pass** |
| `vite build` | succeeds |

## Brief checklist
| Item | Status |
|---|---|
| Plot polygon creation | Pass (existing OWNER-MAP-02/06) |
| Rectangle / circle creation | **Pass** (new) |
| Hotspot creation, move, panel | **Pass** (panel + validation tested; dragging a point in the builder is implemented but **not covered by an automated test**) |
| Coordinate accuracy | Pass — saved rectangle spans 0.1–0.3 of the image for a drag over 10–30 %; polygons validated 0..1; circle area ≈ πr² (unit test) |
| Zoom / pan | Existing behaviour, not re-tested here |
| Plot selection, floor/unit selection | Pass (OWNER-MAP-03/04, MAP-11 opens details at all widths) |
| Tower selection | Pass (OWNER-MAP-08) |
| Availability synchronisation | Units hold the status; the public map shows the **last published** snapshot. No automatic re-publish — **by design, not changed** |
| Mobile touch interaction | Not tested on real touch; at 375/390/430 px the details open as a bottom sheet and nothing overflows (Chromium emulation only) |
| Widths 375, 390, 430, 768, 1024, 1440, 1920 | **Pass for the public plot/flat map** (no sideways scroll, filters fit, details panel/sheet on-screen). Hotspot panel, editor and builder were **not** swept |
| Autosave & recovery, publish/unpublish | Existing tests pass; not changed |
| Unauthorised access | Pass — tower endpoints return 401/403 for anonymous and other users; bad hotspot payloads → 422 |
| Backward compatibility | Pass — pre-tower floors read back with empty tower; pre-category hotspots accepted; the 15 regression tests pass |
| All 5 templates / 25 section types rendering | Not re-run as a full matrix in this change |

## Not tested / not done
* Firefox and WebKit for the new tests.
* Real-device touch, screen readers.
* Builder UI redesign, per-template redesign (not implemented, see `MICROSITE_PREMIUM_UI_UPGRADE.md`).
* Dragging a room point and the filter panel on a physical phone.
* Image replacement keeping shapes: existing server behaviour (409 unless `keepShapes`) — not re-tested.

## Risks
* Hotspot saves are now stricter: a section with more than 12 points or out-of-range coordinates is refused (422). Existing data created by the builder and seed script satisfies the rules.
* The Filters price comparison skips units whose price cannot be turned into a total (ON_REQUEST, or a rate with no area).
* Test data created by the e2e runs lives in `rni_e2e` and uploaded images in `server/uploads`; the latter should be cleaned (see the earlier baseline list).

## Download Brochure collection (added later)
Server: 3 new tests (collection stored, old section still accepted, bad name/address/scheme/kind/count refused). Client unit: 3 new (`brochureFiles`). Browser: OWNER-SITE-10 builds the collection in the builder, saves, publishes and checks the public links. Files are **links** (http/https, safe-URL checked); uploading PDFs is not offered because the upload endpoint accepts images only.

## Floating Call / WhatsApp icons (added later)
Browser OWNER-SITE-11: a microsite with Call + WhatsApp sections shows both icons (correct `tel:+91…` / `wa.me` links, no panels) directly above the assistant button on the same right edge at 1280 px and on screen at 390 px; one with only WhatsApp shows only that icon; one with neither shows none; the icons hide while the assistant is open; the builder canvas shows them and the palette still offers both sections. Server: old Call/WhatsApp sections keep saving and loading. Chromium only; builder canvas checked visually. Not tested: the lift above the mobile action bar, Firefox/WebKit, template previews.
