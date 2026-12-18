# RNI Video Studio – Architecture Analysis

Status: **proposal, no code written yet.** Written before implementation as the brief requires. Items marked **DECISION** need the owner's answer before the work they affect starts.

## 1. What exists today (inspected)

| Area | Finding | Reuse |
|---|---|---|
| Stack | React 18 + Vite + Tailwind client, Express 4 + Mongoose 8 server, Node 22, `node:test` | Same stack, no new framework |
| Auth / roles | JWT, roles `owner, agent, builder, service, buyer, employee, admin`; `requireRole`, ownership checks per route | Reuse; every Video Studio route checks ownership server-side |
| Normal properties | `models/Property.js` (title, purpose sale/rent/pg/lease, propertyType, bhk, price, locality, city, amenities, `coverImage`, `PropertyImage`, `status` pending/approved/active…) | **Adapter** reads it; no duplicate model |
| Bank auctions | `models/BankAuction.js` (`bank.name/branchName`, `auction.referenceNumber/url/startAt`, `financial.reservePrice/emdAmount`, `legal.possessionStatus`, `property.images`; separate `verificationStatus`/`publicationStatus`/`auctionStatus`) | **Adapter** reads it |
| File storage | `utils/fileStore.js` – GridFS in Mongo (`public_images`, `private_documents`); disk is wiped on redeploy. `fileSignature.detectType` sniffs real bytes. `upload.routes` has quota + `UploadLog`. Multer 5 MB limit | Videos/voice go to a **new private bucket** (`studio_media`), never the public image route |
| Quota | `services/subscription.js`: idempotent ledger (`QuotaTransaction` unique key) + conditional `findOneAndUpdate`; plans carry `features.*` and counters, currently only `bankAuctionQuota` | Same pattern; add `videoQuota`/`videoUsed` + `features.videoStudio` to plans (copied into subscription at grant, like today) |
| Notifications | `Notification` model + `services/notify.js` + bell/toast | Notify on render done/failed |
| Audit | `services/audit.writeAudit` | Reuse |
| Background jobs | **No queue.** Only cron-style scripts in `src/jobs` and the `setImmediate` + DB-row-claim + heartbeat pattern I built for bank-auction bulk import | Reuse that pattern (claim row, heartbeat, `releaseStuck`) |
| AI | `@anthropic-ai/sdk` already used (`ANTHROPIC_API_KEY`, 503 when absent) | Script drafting and fact-check use it, with a deterministic fallback |
| Admin | existing `requireRole('admin')` routers + dashboard sidebar groups | New admin router + page |
| Email | none wanted | Not touched |

## 2. Hard blockers found (need your answer)

1. **FFmpeg is not installed** here and nothing in `package.json` provides it. The production host appears to be Render (`process.env.RENDER` is read). Real MP4 output needs an FFmpeg binary at runtime.
   - **DECISION A:** (a) add `ffmpeg-static` + `ffprobe-static` npm packages (works on Render without Docker; ~70 MB), or (b) you install FFmpeg on the host, or (c) a separate render worker/service. Recommended: **(a)** for dev and first deploy.
2. **Render CPU/RAM.** A 30–60 s 1080p render with motion/transitions on a small instance takes minutes and can OOM. Plan: one render at a time (global concurrency 1, configurable), 1080p cap, watchdog + retry, queue position shown to the user.
   - **DECISION B:** accept "one video at a time, may take a few minutes", or give a bigger instance / worker.
3. **No text-to-speech provider exists**, and the brief needs Tamil + English, male + female. Capabilities differ by provider (Google Cloud TTS, Azure Speech, ElevenLabs all have Tamil; availability of both genders varies per provider/voice and must be read from the provider's voice list at runtime, not assumed).
   - **DECISION C:** which provider, and you supply the key in `server/.env` (`TTS_PROVIDER`, `TTS_API_KEY`, never committed). I will build an adapter interface + a "capabilities" endpoint, and ship with **no provider enabled** until a key exists (AI voice options show "not configured"; uploaded-voice mode and silent/music-only still work). A **mock provider** (sine/silence of correct length) is used for tests only.
   - Note: sending script text to the TTS provider is a third-party transfer. The UI will show a one-time consent line before first AI narration.
4. **Music library.** I cannot download or ship licensed tracks. Plan: a `StudioMusic` collection + admin upload (with a "licence confirmed" field required), 7 categories, empty at first. Optionally I can **synthesise simple original ambient loops in code** so the feature is demonstrable; they will be basic, not studio-grade.
   - **DECISION D:** supply tracks (admin uploads them) vs. generated placeholders.
5. **Tamil text on video.** FFmpeg `drawtext` does not shape Tamil conjuncts reliably unless built with HarfBuzz/libraqm, and needs a Tamil font file.
   - Plan: **render each scene's text/graphics as an image frame layer using a headless-Chromium/Canvas path** rather than `drawtext`. Options: `@napi-rs/canvas` (Skia, shapes Tamil with a bundled Noto Sans Tamil font, no browser needed) – recommended. Same scene renderer drives both the browser preview (HTML canvas) and the server render, so preview == output.

## 3. Proposed architecture

```
Client (React)                         Server (Express)                       Storage
VideoStudio wizard + timeline  ──►  /api/video-studio/*  ──►  adapters (property | bankAuction)
 canvas preview (same scene           services/videoStudio/                    GridFS studio_media (private)
 renderer as server)                   ├─ adapters/  normalize facts            Mongo: StudioProject, StudioVersion,
                                       ├─ templates/ 10 definitions               StudioMusic, StudioTemplate, StudioAsset
                                       ├─ script/    draft + fact-check
                                       ├─ tts/       provider adapter
                                       ├─ audio/     mix (ffmpeg amix + sidechaincompress, loudnorm)
                                       ├─ scene/     canvas frame renderer
                                       └─ render/    job runner (claim/heartbeat/retry), ffmpeg
```

- **One scene model** (JSON): `{id,title,duration,image,displayText,narration,voiceAsset,transition,textAnim,imageAnim,music}`; templates produce it, the editor edits it, the preview and the renderer both read it.
- **Frames:** per scene, canvas draws background/photo (Ken-Burns via per-frame transform), typography and info cards for each frame at 30 fps → piped to FFmpeg stdin → H.264 `yuv420p` + AAC, `+faststart` (browser-compatible MP4). Transitions are cross-composited in the same renderer (no filter-graph fragility).
- **Audio:** narration per scene (TTS file or sliced/whole user recording) placed on a timeline; scene duration = `max(visual, narration + padding)` so narration is never cut off; music ducked with sidechain compression while narration plays, fade in/out, `loudnorm`, limiter against clipping.
- **Jobs:** `StudioVersion` row is the job (`queued → processing → completed|failed|cancelled`), claimed by conditional update, heartbeat, stale release, max 3 attempts, idempotency key per (project, content hash). Quota reserved once per version key and refunded once on permanent failure (same ledger pattern).
- **Outputs:** 9:16 1080×1920, 16:9 1920×1080, 1:1 1080×1080, safe margins 6 %.
- **Access:** video streamed through an authenticated route with Range support (owner or admin only); no public URL. Public embedding is a separate, later step that checks the property's own publication state (listing `active`, bank auction `publicationStatus=PUBLISHED`) and an admin-approval flag; default off.
- **Outdated:** a hash of the facts used (price, title, location, dates…) stored on each version; compared when the property changes → status `outdated`.
- **Bank auction rules:** adapter exposes `reservePrice` (labelled "Reserve price", never "price"), EMD, notice number, bank/branch, date, official URL; fixed disclaimer scene ("RNI does not conduct auctions or accept bids; verify with the bank's official notice"). Template 09 only offered for auctions.

## 4. Data model (new collections only)

`StudioProject` (owner, subject{kind,id}, template, language, aspect, voice{mode,provider,voiceId,speed,volume,assetId}, music{trackId,volume,muted}, scenes[], scriptSource, status, factsHash) · `StudioVersion` (project, number, scenesSnapshot, status, progress, attempts, heartbeat, file ref, duration, error, costs) · `StudioAsset` (owner, kind voice/narration/video/thumb, gridfs name, bytes, duration, consent) · `StudioMusic` · `StudioTemplate` (key, enabled, plan gate) · `StudioSettings` (limits, providers enabled). Existing `Property`/`BankAuction`/`User`/`Subscription` get **no changes** except additive plan fields.

## 5. Security

Ownership checked on property, project, asset and version in every route; voice recordings private and never sent to a provider (no cloning, only used as the narration track); MIME + magic-byte + size (10 MB) + duration (≤ 3 min, via ffprobe) validation; ffmpeg invoked with `spawn` argument arrays only (no shell), temp files in a per-job directory cleaned on exit; rate limits on create/render/tts/upload; audit log on render, delete, admin actions; provider keys only from env, never returned by any API.

## 6. Phasing (the brief is very large; proposed order)

1. **Foundation:** models, adapters (normal + auction), 10 template definitions, scene generator, project CRUD, ownership tests.
2. **Script & language:** paste/TXT/(DOCX only if a safe parser is already available – none today, so likely deferred), AI/deterministic draft, fact-check.
3. **Scene renderer + preview + render pipeline** (canvas + ffmpeg), 3 aspect ratios, job runner, download, versions.
4. **Audio:** TTS adapter, uploaded voice, music library, mixing.
5. **Wizard + timeline editor UI**, My Videos / Drafts / History, property-page action.
6. **Admin console, quota/plan fields, notifications, outdated detection.**
7. QA at the 7 widths, tests, the 8 remaining docs.

Each phase is runnable and tested before the next. Nothing is deployed, nothing touches the Atlas DB (local Mongo only), nothing is published automatically.

## 7. Out of scope / honest limits

DOCX upload (no existing safe parser; will add only with your OK for a dependency), voice cloning (explicitly excluded), email, production deploy, bundled commercial music, and TTS output quality that depends entirely on the provider you choose.
