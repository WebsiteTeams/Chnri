# Microsite Premium UI Upgrade

## Done
| Area | What changed | Files |
|---|---|---|
| Published listing microsite (`/site/<slug>`, all five templates) | "Premium finish" layer: gold gradient accent, soft backdrops, cards with a gradient hairline, refined icons and buttons, glass hero panel, framed images, form card, footer, mobile tweaks. Template tokens (radius, button style, font, colours) are untouched, so each template keeps its own identity. | `client/src/microsite/property/premium.css` |
| Static brochure page (`/property-microsite`) | Every section redesigned: hero with glass facts bar, story, experience, architecture, floor plans, amenities, location, builder, pricing, closing CTA, sticky nav, mobile CTA bar. Two bugs fixed (duplicate `location` key crash; Tailwind spacing suppressed by a global reset — scoped fix for the brochure only). | `client/src/microsite/**` |
| Room hotspots | Detail panel with area, caption, description and photos replaces the hover popup; markers click-to-open (works on touch). | `sections/ImageMap.jsx`, `media.js` |
| Interactive plot/flat map (viewer) | Tower tabs, Filters panel, number search, muted non-matches. | `plotmap/components/map/` |
| Editor | Rectangle and circle tools, tower field on floors, draggable room points in the microsite builder, per-point category and photos. | `plotmap/components/mapping/`, `workflow/FloorManager.jsx`, `MicrositeBuilder.jsx` |

All 25 section types, the five templates, the public routes and the draft/publish workflow are unchanged.
Old microsites and old maps load as before (new fields default to empty).

## Download Brochure section
The section (`brochureCta`) now offers a **collection of up to 8 downloads** instead of only the floor plan. In the builder, each file has a name, a link and a kind (brochure, price sheet, floor plan, layout, specifications, other). The listing's floor plan is added automatically unless switched off. One file shows a single button; several show a row of buttons. With nothing to offer the section stays hidden. Old sections keep working. Server rules: `micrositeSchema.js`; display: `sections/CtaBlocks.jsx`; helper: `media.js` `brochureFiles`.

## Floating Call and WhatsApp icons
The **Call CTA** and **WhatsApp CTA** sections are still added from the builder's section list, but they no longer paint big panels. A microsite that has a Call CTA section gets a floating Call icon; one with a WhatsApp CTA section gets a floating WhatsApp icon; a microsite with neither shows no icons. On the live page the icons stack directly above the assistant (chatbot) button, on its right edge, and hide while the assistant's panel is open. In the builder canvas the same icons appear in the bottom-right corner of the preview, and each CTA section row on the canvas shows a one-line note instead of a panel. Template previews and other embeds keep the ordinary panels. The icons use the lister's own phone number; with no number nothing is shown. Files: `property/FloatingActions.jsx`, `MicrositeRenderer.jsx`, `premium.css`.

## Not done — be aware
* **Per-template redesign.** The premium layer is shared; no new per-template layouts were designed.
* **Builder restyle** (panel hierarchy, drag-and-drop feedback, device preview, save/publish indicators, full-screen preview): not touched. Existing undo/redo, autosave, recovery and conflict handling are unchanged.
* New navbar/hero/gallery-lightbox/smooth-scroll work beyond what already existed: not done.
* The suggested `microsite/mapping/` folder structure was not created; the existing `plotmap/` modules were reused.
