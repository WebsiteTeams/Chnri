# Interactive Mapping — Data Model

All geometry is stored in **normalised image coordinates** (x, y in 0..1, six decimals). The uploaded image is
never modified; mapping lives in separate documents, so a display size change never moves a shape.

## PlotMap (one per listing)
| Field | Notes |
|---|---|
| `property` | unique ref to the listing |
| `type` | `LAND` (plots) or `APARTMENT` (flats), follows the listing type until something is mapped |
| `layoutImage` `{url, publicId}` | the ONE image all shapes are drawn on |
| `floors[]` | `{ floorName, floorNumber, order, tower }` — **`tower` is new**, optional, default `''` |
| `mapStyle`, `publishStatus`, `hasUnpublishedChanges`, `publishedAt` | draft/publish state |

Rule (route level): a floor number is unique within a tower; empty tower is its own group. Maps saved before
this change read back with `tower: ''` and behave exactly as before (no tower tabs shown).

## PlotMapUnit (one plot or flat)
`map`, `floorId`, `floorNumber/Name` (copied from floor), `type` PLOT|FLAT, `propertyNumber` (unique per map+floor),
`dimensions`, `area` + `areaUnit` (sq.ft, cent, ground, acre, sq.m), `flatType`, `bhk`, `facing`, `price` +
`priceType` (TOTAL, PER_SQFT, PER_CENT, PER_SQM, ON_REQUEST), `status` (AVAILABLE, RESERVED, BOOKED, SOLD),
`description`, contact fields, `images[]`, `polygon[]` (3–500 points).

Rectangles and circles are saved as polygons: rectangle = 4 points, circle = 32 points. After drawing they can be
refined with the normal polygon Edit tool.

## PublishedMap (snapshot)
`{ project, floors[], properties[], version }` taken at Publish. Public reads use only this. Floors in the snapshot
now carry `tower`. Prices/availability in it are those of the units at publish time (re-publish to refresh).

## Microsite `imageMap` section — room hotspots
`sectionData: { image, heading, subheading, hotspots: [...] }`, section size ≤ 20 KB.

| Hotspot field | Rule |
|---|---|
| `x`, `y` | number, 0–100 (% of the image) |
| `label` | ≤ 80 chars |
| `description` | ≤ 600 chars |
| `category` (new) | `''`, living, bedroom, kitchen, balcony, bathroom, dining, study, amenity, other |
| `images` (new) | ≤ 4 URLs, safe-URL checked |
| count | ≤ 12 per section |

Older points (only x/y/label/description) remain valid; the client reads missing `category`/`images` as empty.

## Filters (client only, derived)
Total price = price (TOTAL) or rate × area converted to sq.ft/cent/sqm (other price types and missing data give
"unknown"). A unit with unknown price/area never matches a price/size filter; it is dimmed, not deleted.
