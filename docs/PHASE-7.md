# Phase 7: Compose & Refine

The Compose & Refine step now has a non-destructive scene timeline. Drag scene cards to reorder (or use the accessible move buttons), rename, set a duration, trim the start of a source video, add or duplicate a scene, and remove it from the timeline without deleting its media. The scene player observes saved trim boundaries. Links open the Visuals motion/sound tools or Creative Studio's selective refinement.

Timeline history records scene order, title, membership, and timing. Undo, redo and restore preserve original photos, clips, approvals, sound and working files. A duplicated scene reuses source bytes and copies linked visual and sound settings. A render from an older timeline is labeled; an exactly matching export can be reused after undo.

24 tests, typecheck, build and Chromium desktop/390px checks passed. A real native trim of B02 used a 0.75-second source offset and produced exactly 1.75s, 42 frames, 1280×720 at 24fps. It decoded fully; the first frame matched the resized offset reference with SSIM 0.977. No model or image calls.

Use the [app benchmark](../benchmarks/production/render.mjs) with `--trim` and the existing B02 video. Timeline history is not yet a full restore of all creative or asset settings. Full multitrack editing and arbitrary natural-language media edits remain outside this phase.
