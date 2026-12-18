# RNI Community — Architecture Analysis (Phase 1)

Status: analysis only. No community code has been written. Findings come from reading the repository as it stands on branch `jobs-marketplace` (including its uncommitted Jobs/FAIRA work).

## 1. Existing architecture

| Layer | What exists |
|---|---|
| Server | Express 4 (CommonJS), Mongoose 8, zod 4 for validation, multer 2, express-rate-limit. Entry `server/src/app.js`; routes in `server/src/routes/*.routes.js`; business rules in `server/src/services/`; schemas in `server/src/models/`. |
| Client | React 18 + Vite, react-router 7 (all pages `lazy()` in `client/src/App.jsx`), axios wrapper `client/src/api/client.js`, plain CSS files in `client/src/styles` plus Tailwind. Auth in `context/AuthContext.jsx`. No state library. |
| Auth | Bearer JWT (HS256, 7 days, per-token `jti` that logout revokes), `middleware/auth.js`. `requireAuth` reloads the user on every request and refuses `status !== 'active'`, tokens older than the last password change, and temporary passwords. Telecaller accounts are refused everywhere except `/api/auth`, `/api/telecalling`, `/api/bots/notifications`. |
| Roles | `User.role`: `owner, buyer, agent, builder, service, admin, employee, telecaller`. There is **no permission table**. Authorization is `requireRole(...)` plus ownership checks (`{_id, ownerId: caller}` lookups so other people's records "do not exist"). `employee` is staff scoped to assigned users; `admin` is the only super role. |
| Account verification | `User.approvalStatus` (`pending / approved / rejected`) and `User.status` (`active / suspended`). `requireApproved` blocks `pending` and `rejected`. Admin decisions are written by `admin.routes.js` and `admin-service-providers.routes.js`, with `approvedBy/approvedAt/approvalNote`. |
| Dashboards | One shared `DashboardLayout` + `DashSidebar`; the sidebar builds its links from `user.role`. Admin pages live under `/dashboard/admin/*`. |
| Uploads | `POST /api/upload`: images only (JPEG/PNG/WEBP/AVIF/GIF), 5 MB, 15 files, magic-byte check (`utils/fileSignature.js`), random names, hourly/daily quota (`UploadLog`), stored in GridFS bucket `public_images`, served unauthenticated at `/uploads/<name>`. Private documents use encrypted GridFS bucket `private_documents` (`utils/fileCrypto.js`). **No video support anywhere.** |
| Notifications | `Notification` model (`user, kind, title, body, link, property, readAt`); `services/notify.notify()` creates one; `GET /api/bots/notifications` (last 60 + unread count) and `POST /api/bots/notifications/read` (mark **all** read); `NotificationBell.jsx`. Email/WhatsApp go through an `Outbox` queue — **not to be used** (email is on hold). No per-user notification preferences exist. |
| Messaging / chat | None. (`Outbox` is a delivery queue for lead follow-ups, not chat.) |
| Audit | `AuditLog` (`admin, targetUser, action, previousStatus, newStatus, reason, project, changes`) via `services/audit.writeAudit`; `recordRefusal` logs denied calls. |
| FAIRA | `User.fairaMembership` (`select:false`), `services/faira.js`, `routes/faira.routes.js`, `routes/admin-faira.routes.js`. Manual admin verification. `faira.badgesFor(ids)` / `publicBadge()` already return a badge **only** when `status === 'verified'` and reveal designation/board **only** when `showPublicly`. Applies to agent and builder only. |
| SEO | `services/seo.js` `DISALLOWED` list drives robots.txt; client `seo/RouteSeo.jsx` sets `noindex` for private paths. |
| Tests | Server: `node:test`, `npm test` in `server/`, real app on a random port against a throwaway local Mongo (`test/helpers.js`; refuses non-local DB). Client: `node --test`, plus Playwright e2e in `client/tests/e2e`. |
| Closest precedent | The Jobs module (`routes/jobs.routes.js`, `admin-jobs.routes.js`, `services/jobs.js`, `models/Job*.js`, `test/jobs.test.js`) — same roles, same ownership pattern, zod helper, paginated `{data,page,limit,total,pages}` responses, admin moderation and reports. Community should copy its structure, not its content. |

## 2. Reusable pieces

- `User` (identity, name, companyName, city, locality, about, avatarUrl, experienceYears, serviceCategory) — referenced, **not** modified.
- `Notification` + `notify()` + `NotificationBell` — reused; needs one additive enum value (see §6).
- `AuditLog` — reused for account-level actions (community suspension). Content moderation needs its own log (§5).
- `faira.badgesFor` / `publicBadge` — the only way the badge is computed.
- `utils/fileSignature.detectType`, `utils/fileStore`, multer/quota pattern from `upload.routes.js`.
- `utils/helpers`: `asyncHandler, HttpError, paginate, escapeRegex`; `utils/safeUrl.js` for links.
- `middleware/rateLimits.js` `limiter()` factory; `ProtectedRoute`, `RequireApproved`, `DashSidebar`, `ui.jsx` primitives, `Icons.jsx`.
- Error and response conventions in `app.js` (422 with `fields`, 404 for foreign ids).

## 3. Permission structure and the eligibility rule

**Single source of truth** (no second verification system):

```
eligible  =  role ∈ {agent, builder, owner, service}
          && user.status === 'active'
          && user.approvalStatus === 'approved'
```

Findings that affect this:

1. `approvalStatus` **defaults to `approved`**, so property-owner accounts are approved at registration without review, whereas agents/builders/service providers start `pending`. "Verified" for owners therefore means "registered and not suspended". This is the existing behaviour; I will not change it, but you should know Community will be open to every owner.
2. `User.isVerified` is a separate display flag, not the access gate. Not used.
3. There is no "deactivated" state in the schema — only `status: suspended`. Deactivated is treated as suspended.
4. **Community suspension must not touch `User.status`.** There is nothing to hold it today, so it lives in the new `CommunityMember` record (§5).
5. Buyers, employees, telecallers: not eligible. Admin is not a "member"; admin reaches moderation routes and may publish official announcements.

Permissions named in the brief (`community_post_create`, …) have no home in a role-only system. Plan: derive them in one server function `communityPermissions(user, memberState)` and return the list from `GET /api/community/access`, so the frontend and backend read the same answer. Regular members get only the member permissions; `community_content_moderate`, `community_member_manage`, `community_announcement_manage` resolve to `admin` only.

**Open decision (moderators):** the schema has no moderator role. `employee` is staff scoped to assigned *users*, which is the wrong scope for content. Recommendation: v1 is admin-only; add a `community_moderator` flag later if needed.

## 4. Recommended implementation architecture

Server (new, all under `/api/community`, mounted in `app.js` before the 404; admin routes under `/api/admin/community`, mounted before the generic `/api/admin`, like Jobs/FAIRA):

```
middleware/community.js          requireCommunityMember (auth + eligibility + not community-suspended), requireCommunityAdmin
services/community/              access.js, shape.js (what each audience may see), moderation.js, notifications.js, media.js, text.js
routes/community.*.routes.js     feed, interactions, members, connections, discussions, opportunities, announcements, media
routes/admin-community.routes.js
```

Rules baked in:
- `authorId`, `reviewerId`, role are always taken from `req.user`; bodies are parsed with strict zod schemas (unknown keys rejected).
- Lookups use `{_id, authorId: caller}`; others get 404.
- Public-to-members queries always filter `status: 'approved'` in one shared helper, so no route can forget it.
- Status changes only through the moderation service; there is no generic "PUT status" for authors beyond permitted transitions (draft→pending, changes_requested→pending, approved→closed/paused for opportunities).
- Counters (`likeCount`, `commentCount`) maintained with `$inc` guarded by unique-index inserts. **No transactions**: local test Mongo is standalone, so transactions would not run in tests. Idempotency comes from unique indexes instead.
- Every response `Cache-Control: no-store`.

Client (new): `/community/*` routes outside the dashboard layout with their own `CommunityLayout` (left nav, right rail), guarded by `RequireCommunity` that calls `GET /api/community/access` and shows the verification-needed message with a link to the existing flow (`/dashboard/agent/verification`, `/builder/verification`, `/service/verification`, otherwise the dashboard). New `client/src/community/` folder and `styles/community.css`. Admin pages under `/dashboard/admin/community/*`. Navbar and `DashSidebar` show **Community** only to eligible roles.

## 5. Data models (new collections; no change to `User`)

`CommunityMember` (one per user: consent flags for phone/email/board, designation, state, district, intro, expertise, posting suspension `{active, until, reason, by}`, counts) · `CommunityPost` · `CommunityComment` · `CommunityLike` (unique `post+user`) · `CommunityFollow` (unique `follower+following`) · `CommunityConnection` (unique on the ordered pair, status enum from brief) · `CommunityBookmark` · `CommunityDiscussion` · `CommunityOpportunity` · `CommunityOpportunityInterest` (unique `opportunity+user`) · `CommunityAnnouncement` · `CommunityCategory` (admin-managed, `kind: discussion|opportunity|post`) · `CommunityReport` · `CommunityModerationLog` (contentType, contentId, action, actor, from/to status, reason, snapshot of reviewed text).

Why a separate `CommunityMember` instead of new `User` fields: `User` is returned by many endpoints (`select('-passwordHash')`), so community consent/suspension fields there would leak into unrelated responses; the FAIRA fields already needed `select:false` to avoid exactly that.

Content statuses: `draft, pending_approval, changes_requested, approved, rejected, removed` (+ `closed, paused, expired, archived` for opportunities). Edits to approved opportunities create a pending revision rather than overwriting live text (so the live version stays visible until re-approved — brief 8.5 says "return it to pending approval before the updated version is published").

Indexes: feed `{status, publishedAt:-1, _id:-1}`, `{status, category, publishedAt}`, `{status, hashtags}`, author lists, moderation queue `{status, submittedAt}`, comments `{postId, parentCommentId, createdAt}`, text index for search on post/discussion title+content (members are few; regex on bounded fields is the fallback, as Jobs does with `escapeRegex`).

Account deletion/suspension: content stays for audit; shaping hides authors who are no longer eligible (suspended/rejected) from member-facing lists.

## 6. Files that need modification (existing)

| File | Change | Note |
|---|---|---|
| `server/src/app.js` | mount 2 routers | **already modified (uncommitted)** |
| `server/src/models/Notification.js` | add `'community'` to `kind` enum; optional `dedupeKey` (sparse unique) for duplicate-free notices | **already modified (uncommitted)** |
| `server/src/middleware/rateLimits.js` | add `COMMUNITY_POST/COMMENT/REACT/CONNECT/REPORT/MEDIA` | **already modified (uncommitted)** |
| `server/test/helpers.js` | add the new limiter names to the "set to 100000" list | **already modified (uncommitted)** |
| `server/src/services/seo.js` | add `/community` to `DISALLOWED` | **already modified (uncommitted)** |
| `client/src/App.jsx`, `Navbar.jsx`, `DashSidebar.jsx` | routes + links | **all already modified (uncommitted)** |
| `client/src/seo/` private-path check | `/community` → noindex | |
| `server/src/routes/bot.routes.js` | notification list + "mark all read" already work; add single mark-read | only if needed |

## 7. New files

Server: the models in §5, `middleware/community.js`, `services/community/*`, six route files, `admin-community.routes.js`, `test/community-*.test.js` (access, moderation, social, discussions, opportunities, security).
Client: `client/src/community/` (layout, feed, composer, post card, comments, members, profile, connections, discussions, opportunities, announcements, my-activity, shared hooks), `client/src/pages/dashboard/admin/community/*`, `styles/community.css`, `client/test/community.test.js`, `client/tests/e2e/community.spec.ts`.
Docs: the six files listed in the brief.

## 8. Conflicts and risks

1. **Uncommitted work in every file I must touch.** The working tree holds the unfinished Jobs and FAIRA modules (≈30 modified, ≈30 untracked paths). Community edits would be interleaved with those in the same files, making the diff hard to review and a partial revert hazardous. Recommend you commit (or stash) Jobs/FAIRA first, then I work on a `community` branch. I have not committed or switched branches.
2. **Media is the biggest design problem.** Existing uploads go to a public bucket served at an unauthenticated URL. Using that for community images would make "private" community media publicly fetchable by anyone holding the link, and would let a pending/rejected post's images be viewed. Plan: new bucket `community_media`, served only through an authenticated route that checks (a) the viewer is an eligible member and (b) the owning content is approved, or the viewer is the author/admin. Because `<img>` cannot send a bearer header, use short-lived HMAC-signed URLs issued with the content response. **Video is not supported by the existing infrastructure**; the brief allows video "if supported", so v1 ships images only and records video as a known limitation (adding video means size/streaming/transcoding decisions and storage cost).
3. **Notification gaps:** "mark all read" exists but single-item read, de-duplication and preferences do not. I will add single read and a `dedupeKey`; preferences are "where supported" — not supported today, so skipped.
4. **Rate limits are per-process memory.** Fine for one Render instance; with more, the effective limit multiplies. Cooldowns that must be exact (duplicate likes, follows, interests) use unique indexes, not limiters.
5. **No `state`/`district`/`designation` on `User`.** Directory filters for those come from `CommunityMember` (self-declared, consented). Members who have not filled it in simply do not match those filters. FAIRA state/district/board is used only when `showPublicly` is true.
6. **Existing public profile (`GET /api/users/:id`) already selects `phone` and `email`.** Community will not reuse that shaping; it has its own whitelist `shape.js`. I have not audited whether `shapePublicUser` redacts them — outside this task, flag for a separate check.
7. **Telecaller guard** only allows listed prefixes, so `/api/community` is automatically closed to telecallers (good); verify with a test.
8. **Test environment:** tests need local Mongo on 27017 and never the Atlas DB in `.env`. Antivirus on this machine blocks realistic attack payloads to 127.0.0.1, so XSS tests will use harmless strings (`<b>`, `<img src=x>`-style markers) and assert they are stored as text and escaped, not live exploit strings.
9. **Spam/XSS:** content stored as plain text, never rendered with `dangerouslySetInnerHTML`; hashtags restricted to `[A-Za-z0-9_]`; links validated with `utils/safeUrl.js`; control characters stripped; duplicate-content check (same author, same hash, 10 min).
10. **Feature scale:** this is 14 collections and roughly 60 endpoints. It must ship in the milestones below, not as one change.

## 9. Migration requirements

- No changes to existing documents; no backfill. `CommunityMember` is created lazily on first access.
- New indexes are created on app start via Mongoose `autoIndex` (as the other models do); production `npm run db:migrate` is not required, but a one-off `Model.syncIndexes()` step goes in the deployment checklist.
- Seed the default discussion/opportunity categories idempotently (upsert by slug) at server start or via a small script.
- No environment variables are required; optional `COMMUNITY_MEDIA_SIGNING_SECRET` falls back to a key derived from `JWT_SECRET`.
- Nothing touches production; deployment stays your explicit action.

## 10. Proposed milestones (from the brief's Phase 19)

| # | Scope | Verifiable by |
|---|---|---|
| M1 | Permission middleware, `CommunityMember`, `/access` endpoint, all models + indexes, tests 1–9 | server tests |
| M2 | Layout/nav, feed, post create/draft/submit, admin queue approve/reject/changes, notifications for those, tests 10–19 | server tests + browser check |
| M3 | Likes, comments, bookmarks, reports, rate limiting, tests 20–27, 44–45 | server tests |
| M4 | Member directory, follow, connections, tests 24–26, 41–43 | server tests |
| M5 | Discussions + opportunities + interest, tests 28–40 | server tests |
| M6 | Announcements, remaining admin screens, responsive pass (375–1920), full regression run, docs | full `npm test`, Playwright |

## 11. Decisions I need from you before M1

1. **Moderators:** admin-only for v1? (recommended)
2. **Owners:** accept that all active `owner` accounts are eligible because they are auto-approved? (recommended: yes, follow existing source of truth)
3. **Video:** images only in v1? (recommended)
4. **Git:** commit/stash the Jobs + FAIRA work first so Community lands on a clean `community` branch? (recommended)
5. **Admin as member:** admins moderate and publish announcements but do not post/comment as members? (recommended)
