# Video Studio: API

All routes need a signed-in user (`Authorization: Bearer`). Validation errors are 422, limits 403 with a message, rate limits 429. Another account's project, version or recording is 404.

## User: `/api/video-studio`
Roles: owner, agent, builder, service, admin; the account must be approved.

| Method and path | Purpose |
|---|---|
| GET `/usage` | Videos left, daily and AI-voice limits, formats |
| GET `/properties?q=&kind=` | Your listings and auction listings |
| GET `/facts/:kind/:id` | The facts a video may state (`kind`: `property`, `bankAuction`) |
| GET `/templates?kind=&id=` | Templates with `suitable`, `recommended`, `enabled`, `needsPlan` |
| GET `/templates/:key/sample` | Sample PNG |
| POST `/projects` `{kind,id,template,language,aspect?}` | New project (`language`: `en`, `ta`, `ta-en`) |
| GET `/projects`, GET/PATCH/DELETE `/projects/:id` | List, read, edit, delete (delete removes its videos) |
| POST `/projects/:id/rebuild` `{template?,language?}` | Scenes again from the template |
| POST `/projects/:id/script/check`, `/script/file`, `/script/draft`; PUT `/script` | Script; PUT answers 409 on conflicts unless `acknowledge: true` |
| POST `/projects/:id/frame` | Draft preview PNG |
| POST `/projects/:id/render` `{force?,acknowledge?}` | Queue a video: 202 new, 200 if the same content exists. 409 `{changed, issues}` when the listing changed or scene text disagrees with it, until `acknowledge: true` |
| GET `/projects/:id/versions`, GET `/versions/:vid` | Versions and progress |
| POST `/versions/:vid/cancel`, `/versions/:vid/retry`; DELETE `/versions/:vid` | Manage a version |
| GET `/versions/:vid/video` (`?download=1`, Range), `/versions/:vid/thumb` | The private files |
| GET `/voice/capabilities`; POST `/voice/sample` | AI voices |
| POST/DELETE `/projects/:id/voice` (multipart `file`, `consent=true`, `scene?`) | Own recording |
| POST `/projects/:id/narration`; GET `/projects/:id/audio-plan`; POST `/projects/:id/audio/fit` | Narration and timing |
| GET `/assets/:aid/audio`, `/music`, `/music/:mid/audio` | Sound |

Version status: `queued`, `processing`, `completed`, `failed`, `cancelled`, `removed`. `outdated: true` means the listing changed after it was made.

## Admin: `/api/admin/video-studio` (admin only)
| Method and path | Purpose |
|---|---|
| GET `/videos?status=&page=`; GET `/videos/:id/video`; POST `/videos/:id/remove` `{reason}` | Requests, errors, review, removal |
| GET `/overview` | Counts, storage, AI characters, estimated cost |
| GET `/templates`; GET/PUT `/settings` | Templates and limits |
| GET `/providers` | What is configured (never keys) |
| GET `/audit` | Video Studio audit entries |
| GET/POST `/music`, PATCH/DELETE `/music/:id` | Music library (POST needs `title`, `category`, `licence`, `file`) |

Plans (`/api/admin/subscriptions/plans`) accept `videoStudio` (boolean) and `videoQuota`.

## Quota rules
One version is charged once, however often it is retried; it is given back once if it fails for good or is cancelled. Asking again for identical content is free. A plan with Video Studio replaces the free monthly allowance. Administrators are not limited.
