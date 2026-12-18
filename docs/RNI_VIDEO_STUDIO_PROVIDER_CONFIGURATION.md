# Video Studio: Provider Configuration

Keys are set only as server environment variables. No API returns them.

| Variable | Purpose | Default |
|---|---|---|
| `TTS_PROVIDER` | `google` (or `mock` for tests: it only makes a tone). Empty turns AI voice off | empty |
| `GOOGLE_TTS_API_KEY` | Google Cloud Text-to-Speech key | empty |
| `ANTHROPIC_API_KEY` | Optional AI wording for script drafts; without it a plain draft is used | empty |
| `VIDEO_STUDIO_AI_MODEL` | Model for that draft | `claude-sonnet-5-5` |
| `VIDEO_STUDIO_FPS` | Frames per second | 24 |
| `VIDEO_STUDIO_REQUESTS_PER_10_MIN` / `_RENDERS_` / `_SOUND_` | Per-account request limits | 600 / 10 / 30 |

Never set `mock` or `VIDEO_STUDIO_SCALE` (a test-only size reduction) in production.

## Google Cloud Text-to-Speech
1. Create a Google Cloud project, enable billing and the "Cloud Text-to-Speech API".
2. Create an API key and restrict it to that API (and to the server's IP if possible).
3. Set `TTS_PROVIDER=google` and `GOOGLE_TTS_API_KEY=...`, then restart the server.
4. Check Admin > Video Studio > Providers & usage: it lists the Tamil and English voices the account really has.

Voices used: `ta-IN`, then `en-IN`, `en-GB`, `en-US`, preferring higher-quality voice families. Only the narration text is sent, after the user consents. For an estimated cost, enter Google's current price per million characters under Limits; no price is assumed.

## Another provider
Implement `name`, `configured()`, `voices()` and `synthesize({text, voiceId, lang, speed})` in `services/videoStudio/tts.js` and add it to `PROVIDERS`.

## Rendering
Built in: `ffmpeg-static` and `ffprobe-static` (downloaded at `npm install`) and `@napi-rs/canvas`. Fonts are in `server/assets/fonts` (Noto, SIL OFL).
