# Visuals & Animation V2

Repository: Wanderer. The required Creative Studio V2 handoff is [PR #17](https://github.com/jeromeongcz/Wanderer/pull/17). At audit, main is `1cec33b` and does not contain it; the local Visuals working branch uses the verified PR #17 tree. Do not publish a PR to a different base or merge without explicit approval.

## Baseline
Reuse the existing approved creative plan and stable scene mapping, requirement list, SDXL/Animagine ComfyUI queue, targeted cancel/reattach, native heavy-job lock, local procedural artwork, PNG matte, deduplicating library, current motion/audio and HyperFrames pipeline. Baseline requirements were name/scene based; there was no shot composition store or independent visual approval. Existing motion implementation is unchanged until the separate approval gate.

## Visuals on feature/visual-production-v2
- [x] V-01 Assets Needed and approved-plan handoff
- [ ] V-02 Reusable Asset Library
- [ ] V-03 Advanced ComfyUI generation and capability detection
- [ ] V-04 Non-destructive refinement
- [ ] V-05 Layered Scene Builder
- [ ] V-06 Visual Review and Approval

## Animation on feature/animation-v2 (not started; requires approval)
- [ ] A-01 Motion Editor
- [ ] A-02 Character and Object Animation
- [ ] A-03 Camera and Environmental Effects
- [ ] A-04 Voice and Audio
- [ ] A-05 Scene Preview and Motion Inspection
- [ ] A-06 Animation Review and Approval

## Shared
- [x] VA-01 Shared Scene and Shot Management
- [ ] VA-02 Dependency-aware production
- [ ] VA-03 Jobs, progress and notifications
- [ ] VA-04 Non-destructive versioning
- [ ] VA-05 Local-first performance
- [x] VA-06 AI token optimization
- [ ] VA-07 UX and accessibility
- [ ] VA-08 Compatibility and real visual verification

Stop after Visuals review; do not start Animation V2 before approval.

## Visuals implementation and evidence

| Item | Implemented and wired | Still open |
|---|---|---|
| V-01 | Deterministic approved-plan analysis; stable scene/shot/identity links, filtered requirement view, explicit library matching, compatible-asset reuse, outdated checks, selected/missing generation via the existing batch queue and targeted retries | Confirm live complex multi-scene batches; finer animation-specific requirements |
| V-02 | Shared library with project/global scope, direct deduplicating project imports, approved identity references, archive protection, metadata and locking, derived version comparison and explicit scene/shot assignment | Full metadata/history for every source type, bulk/version-family tools and destructive deletion are not shipped |
| V-03 | Existing local SDXL/Animagine graph retained; Draft/Standard/High, custom size, prompt-guided categories, shot and identity prompt context, optional fixed SDXL Plus ViT-H reference graph, local dependency probes, isolated temp references and persistent existing queue | Real IP-Adapter quality, compatibility and timings on the M1 Mac mini are unverified. OpenPose/ControlNet and inpainting are detection only, not active workflows. No semantic segmentation or additional models installed |
| V-04 | Non-destructive local FFmpeg crop/resize/brightness/contrast/saturation, plain-backdrop matte, draft versions and comparison, originals untouched | Manual mask painting, neural upscale, inpaint/outpaint/depth, semantic extraction and fine edge tools |
| V-05 | Editable per-scene/per-shot image layers; browser canvas, pointer drag, positions/transforms/opacity/crop, ellipse mask, shadow/brightness, blend, depth and stable IDs, grouping metadata, lock, undo/redo, optional autosave and history | Group transforms, reusable composition templates and advanced mask/lighting tools; no implicit flattening and no new animation/export execution |
| V-06 | Server validation and version-specific per-scene/per-shot approval, missing/outdated source checks, manual artistic review, early gate before approving legacy motion for scenes using V2; unchanged old projects keep the existing workflow | Automatic dimension/transparency claims for arbitrary imported formats, bulk approval and assisted artistic comparison are not implemented |
| VA-01/02/03/04/05/06/07/08 | Two internal workspace shells, six tabs each, shared selectors, scoped dependencies, existing Jobs, local image work, visual versioning and real browser verification without provider calls | Animation workspace still uses the existing legacy tools. Scene-tree-based native composition/motion, hardware validation and remaining shared acceptance are pending Animation V2 approval |

### Verification

- TypeScript and production build passed. The build reports a non-blocking bundle size advisory.
- Full API/logic suite passed (80 tests) and new Visuals tests cover stable scene/shot plan handoff, approval, isolated image import, asset assignment, dependency revisions, actual PNG refinement with FFmpeg, and a fixture ComfyUI reference upload and submit. Live ComfyUI was not available to this environment.
- Existing browser workflow passed. A separate Chromium desktop/390 px test generated two real procedural PNGs, including a transparent foreground, composed them in Scene Builder, verified saved pixel differences and identical desktop/mobile canvas output, switched workspaces without losing the edit, and approved that shot. It produces an optional actual canvas PNG, not a mocked screenshot.
- No live LLM, paid API, external image generator or Mac inference was run. No Animation V2 engine work was started. The existing scene-based rendering pipeline was regression tested; it does not yet consume Visuals V2 shot layers.
