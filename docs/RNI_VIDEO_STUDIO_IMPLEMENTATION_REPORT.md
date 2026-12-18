# Video Studio: Implementation Report

Status on branch `jobs-marketplace`: built and tested locally. Not committed, not deployed.

## Delivered
- Wizard: listing, template (10), language (English, Tamil, both), voice (none, AI, own), music, script, scene editor, draft preview, MP4 render, download. Formats 1080x1920, 1920x1080, 1080x1080.
- Normal properties and bank auction listings, with "Create Promotional Video" buttons on their pages.
- My Videos, Drafts and History; versions; outdated marking when the listing changes.
- Admin console: videos, review and removal, templates, music, limits, providers and cost, audit log.
- Plans and limits: monthly or plan quota, daily, regeneration, storage, retention, format, template and AI-voice limits.

## Where it is
Server: `models/VideoStudio.js`, `services/videoStudio/`, `routes/video-studio.routes.js`, `routes/admin-video-studio.routes.js`, `test/video-studio.test.js`. Client: `pages/dashboard/video/`, `components/videoStudio/`, `pages/dashboard/admin/AdminVideoStudio.jsx`. Changes to existing code are additive: route mounts, scheduler start, a `video` notification kind, optional ranged downloads, `videoStudio`/`videoQuota` on plans, sidebar and routes.

## Decisions to review
- Accounts without a video plan get a free allowance (10 a month, 10 a day) so the feature works before any plan exists. To require a plan, tick it under Admin > Video Studio > Limits.
- Public embedding of videos is not built. Every video is private to its maker (and administrators), so nothing can become public for an unapproved, rejected or suspended listing.

## Not done or limited
- DOCX script upload (no safe parser in the project; adding a dependency needs approval).
- Voice recording in the browser; voice cloning (excluded by design).
- Google TTS untested against the real service; the AI script draft tested only with a stand-in client.
- Rendering is CPU bound and runs inside the API process, one video at a time. About 18 s for a 21 s 1080p video (~200 MB memory) on the development PC; a small host will be slower, and renders compete with web requests.
- Videos are stored in MongoDB GridFS: watch database storage, and set a retention period if it grows.
