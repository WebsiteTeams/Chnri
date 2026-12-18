# Video Studio: Voice and Audio

## Voice modes
| Mode | Notes |
|---|---|
| None | Text and music only |
| AI voice (male or female) | Needs a configured provider and the user's consent to send the script to it. Speed 0.7 to 1.3, volume 0 to 1 |
| Own recording | Whole video, or per scene. MP3, WAV, M4A or AAC, checked by content and with ffprobe (audio only). Default limits 10 MB and 180 s, at most 40 saved recordings. Consent is required. Never sent to a provider, never used for voice cloning |

The picker shows only the languages and genders the provider really returns. For bilingual videos each paragraph is spoken in its own language (detected by Tamil script). Narration is cached per account by provider, voice, speed and text, so unchanged lines cost nothing again. Each account has a monthly AI-character limit (Admin > Video Studio > Limits), counted before anything is sent and returned if the provider fails.

## Script
Paste it, upload a `.txt` (DOCX is not supported), or take a draft. A user's script is never silently replaced. It is compared with the listing (amounts, BHK, area, places, auction date, bank, notice number, amenities, promises); conflicts must be fixed or explicitly confirmed.

## Music
Only tracks an administrator added, each with a note of where the right to use it comes from. No music is bundled, so the library starts empty. Categories: luxury cinematic, corporate, modern lifestyle, elegant piano, ambient, energetic, minimal. Users choose a track, set its volume, mute it, or use none.

## Mixing (FFmpeg, `services/videoStudio/audio.js`)
Voice clips are placed at their scene start; music loops with a 1.5 s fade in and 2 s fade out, and is lowered by sidechain compression while someone speaks; a limiter prevents clipping; loudness is normalised (EBU R128, -16 LUFS target) when the voice is AI. Scenes only ever get longer to fit narration.

## Not done
- Recording in the browser.
- The amount of ducking has not been measured in dB; tests check that sound exists and does not clip.
- Google TTS has not been run against the real service (no key was available).
