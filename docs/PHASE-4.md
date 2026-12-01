# Phase 4: shape the motion

- Every scene can store a versioned, separately approved motion draft. The Canvas editor previews the same absolute-time motion used by the benchmark composition. Scrub, play/pause, drag the selected subject, and adjust position, size, speed, strength, entrance, exit and camera. Layered foregrounds and linked, approved character images are supported.
- The reusable koi rig has a flexing spine, tail and fins. Linked raster sprites can use breathing, hover, gesture, swimming, walking/running and awakening movement presets. For generic imported sprites these are whole-layer motions, not a claim of anatomically articulated walking, hand motion, cloth or hair. Up to six tracks per scene; up to 60 seconds.
- Preview signals center visibility, mid-shot framing and rough loop continuity. These are deterministic inspection aids, not anatomy, physics or pixel-perfect occlusion checks. A dependency change marks the prior approval stale without deleting the draft or any assets.
- Selection/placement and preview are entirely offline, with no AI calls.

## Verification
18 API/integration tests, typecheck, production build, and Chromium desktop and 390px checks passed. Browser checks include play/pause, different scrubbed frames, and approval. The native benchmark uses the same frame drawer and a Phase 3 seeded river plate, with no image/provider generation. The 4-second H.264 output decoded fully at 1920×1080, 30 fps, 120 frames.

To reproduce with the Phase 0 native HyperFrames CLI/GSAP installed, assign their absolute paths and a local Chromium executable:

```sh
HYPERFRAMES_BIN=/path/to/hyperframes GSAP_FILE=/path/to/gsap.min.js \
HYPERFRAMES_BROWSER_PATH=/path/to/chromium node benchmarks/motion-editor/render.mjs
```

## Remaining
General purpose skeletal tooling, full-body natural motion, cloth and environmental interaction, and live visual quality on the target Mac remain open. Motion is stored for still/layer scenes, not re-applied on top of imported video in this editor. Integrated composition/export and lip-sync authoring belong to later phases.
