# Video Studio: Test Report

Run on a Windows 11 development PC against a local MongoDB, with the `mock` voice provider. Not run against production, Atlas or the real Google service.

## Automated server tests (`npm test` in `server/`)
746 tests: **740 pass, 6 fail**.

All Video Studio tests passed in that run (56; now 65 after later fixes, run on their own) (templates, listing data, timeline, projects, script check, rendering of all 10 templates in 3 formats, retry/cancel/stuck jobs, privacy, voice and music mixing, pictures, bilingual round trip, quotas, plans, admin, retention).

The 6 failures are in `phase1.test.js` (contact details of pending, rejected and deleted listings) and `service-provider.test.js` (inactive listings, suspension, re-verification). The same 6 fail on the last commit (`fc3185e`) without any of the uncommitted work, so this work did not cause them. They have not been investigated; several report `fetch failed`, which may be the machine issue below.

## Client
`npm run build` succeeds. No client unit tests or Playwright e2e suite were run for this feature.

## Browser checks (scripted Playwright, local)
- Full flow as an owner: list, listing, templates, language, AI voice, music, script, scenes, preview, generate, download, 390 px view: passed with no page errors.
- Widths 375, 390, 430, 768, 1024, 1440 and 1920: no horizontal overflow on the user screens or the admin console.

## Machine issue seen during QA
On this PC, local responses of roughly 100 KB or more sent with `Connection: close` are often cut short and hang, including from a bare Node server with no application code. Through the development proxy this appeared as previews or videos that never load. With the proxy reusing connections, the full flow passed (one other attempt, the first after starting the dev server, timed out and crashed the test browser). The likely cause is local security software; this is not confirmed. Check video loading on the staging server.

## Not tested
- Real Google Cloud Text-to-Speech, and the real AI script draft.
- Ducking level in dB.
- Rendering performance on the production host, or several users rendering at once.
- Firefox and Safari; real phones.
