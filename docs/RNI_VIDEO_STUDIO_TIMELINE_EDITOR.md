# Video Studio: Timeline Editor

Screen: `/dashboard/video-studio/:id`, step "Scenes" (`client/src/components/videoStudio/TimelineEditor.jsx`).

## What it does
- Scene list with drag to reorder (pointer and keyboard), add, copy and delete (at least one scene, at most 30).
- Per scene: title, on-screen text, narration, duration (1.5 to 30 s), photo (only photos of the listing), transition (cut, fade, dissolve, slide, zoom, wipe), text animation, picture movement, and an optional own recording for that scene.
- Preview picture of the selected scene at any second. It is drawn by the same code that renders the final MP4, and is labelled as a draft.
- Picture, voice and music tracks under the editor; narration longer than its scene is marked "cut off", with a button to lengthen scenes.
- "Reset to template layout" rebuilds the scenes from the template (edits are lost, after a confirmation).

## Saving
Changes are saved automatically about 1.2 s after you stop editing. A project cannot be edited while its video is being made.

## Draft preview versus final video
The "Preview" step plays frames at reduced size with the narration and music (with ducking) in the browser. It is an approximation of timing. Only "Generate" produces the MP4.

## Scene model
`{ id, kind, title, duration, image, displayText, narration, voiceAsset, transition, textAnim, imageAnim }`

On screens up to 1024 px the scene list is horizontal.
