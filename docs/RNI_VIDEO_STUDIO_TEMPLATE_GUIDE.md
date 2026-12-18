# Video Studio: Template Guide

Ten templates, each with its own scene order, type system, layout, motion and transitions. Defined in `server/src/services/videoStudio/templates.js`; drawn by `draw.js`; laid out by `scenes.js`.

| # | Template (key) | For | Formats (first is default) | About | Layout | Scene order |
|---|---|---|---|---|---|---|
| 1 | Luxury Estate (`luxury-estate`) | Villas, premium homes | 16:9, 9:16, 1:1 | 48 s | lower third, serif, thin gold frame | opening, intro, highlights, gallery ×2, price, details, contact, closing |
| 2 | Modern Living (`modern-living`) | Apartments, houses | 16:9, 9:16, 1:1 | 40 s | split screen | opening, intro, highlights, gallery ×2, price, contact, closing |
| 3 | Elegant Minimal (`elegant-minimal`) | Any property, quiet style | 16:9, 1:1, 9:16 | 32 s | caption below, matte | opening, gallery, highlights, gallery, price, contact |
| 4 | Corporate Commercial (`corporate-commercial`) | Office, shop, warehouse | 16:9, 1:1, 9:16 | 40 s | information cards, side bar | opening, intro, details, gallery, highlights, price, contact, closing |
| 5 | Social Reel (`social-reel`) | Social media | 9:16, 1:1, 16:9 | 22 s | full-bleed headline | opening, highlights, gallery, price, contact |
| 6 | Land & Plot (`land-plot`) | Plots, farmhouses (sale, lease) | 16:9, 1:1, 9:16 | 36 s | location badge | opening, location, plot size, gallery, highlights, price, contact, closing |
| 7 | Cinematic Showcase (`cinematic-showcase`) | Premium presentation | 16:9, 9:16, 1:1 | 52 s | letterbox, typewriter titles | opening, intro, gallery ×2, highlights, gallery, price, contact, closing |
| 8 | Rental Spotlight (`rental-spotlight`) | Rent, PG, lease | 9:16, 1:1, 16:9 | 30 s | rent badge | opening, price, highlights, gallery, contact |
| 9 | Bank Auction Pro (`bank-auction-pro`) | Bank auction listings only | 16:9, 1:1, 9:16 | 44 s | notice sheet | opening, bank, gallery, reserve/EMD, dates, location, how to check, disclaimer, closing |
| 10 | Signature Premium (`signature-premium`) | Anything, RNI house style | 16:9, 9:16, 1:1 | 40 s | brand bar | opening, intro, highlights, gallery, price, details, contact, closing |

An auction listing on any template also gets the bank, reserve price and EMD, auction date, official notice and disclaimer scenes (those it has facts for), and cannot be rendered without the disclaimer.

## Rules
- A scene whose fact is missing from the listing is left out. Nothing is invented.
- Auctions use "Reserve price", never "price", and carry a disclaimer that RNI does not conduct auctions or accept bids. Auction listings can use only templates 9 and 10.
- Names, bank names and notice numbers are never translated.
- Only photos uploaded to this site are used. External image addresses are never fetched.
- Durations are approximate: scenes lengthen to fit narration, and the longest video is 180 s.

## Administration
Admin > Video Studio > Templates switches a template off (no new videos or renders with it) or keeps it for holders of a plan with Video Studio.

## Adding or changing a template
Add an entry in `templates.js` with a new `layout`, draw it in `draw.js`, and run `npm test` (the tests require ten distinct looks, scene orders and layouts, so update the test if the count changes).
