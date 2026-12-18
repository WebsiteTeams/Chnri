# Video Studio: Deployment Checklist

Nothing here has been run against production.

## Before
- [ ] Back up the database.
- [ ] Check database storage headroom (videos are about 1 to 2 MB per 45 s of simple footage; photographs make them larger).
- [ ] Check the host allows the `ffmpeg-static` / `ffprobe-static` binaries and has at least 512 MB free memory and temporary disk space.
- [ ] Set the variables in `RNI_VIDEO_STUDIO_PROVIDER_CONFIGURATION.md` (no `mock`, no `VIDEO_STUDIO_SCALE`).
- [ ] `CLIENT_URL` includes the site address (previews are POST requests and are refused from other origins).
- [ ] `npm install` in `server/` and `client/`; `npm test`; `npm run build` in `client/`.

## Deploy
- [ ] Server first, then client. New collections and indexes are created on start; no migration of existing data.

## After
- [ ] Admin > Video Studio > Providers: voices listed.
- [ ] Review Limits (free allowance, retention, concurrency).
- [ ] Upload licensed music (the library starts empty).
- [ ] Make one video for a normal property and one for an auction; check Tamil text, sound and download.
- [ ] Watch server memory and response times during a render.

## Rollback
Redeploy the previous build. The new collections and the `studio_media` bucket can stay; nothing else depends on them.
