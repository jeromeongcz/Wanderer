# Wanderer V6 — Full-Frame Only

V6 supersedes V5/V5.1 where they conflict. The prior roadmap is preserved in [ROADMAP-PRODUCTION-SIMPLIFICATION-V5.1.md](ROADMAP-PRODUCTION-SIMPLIFICATION-V5.1.md); implementation and historical test evidence remain in `PROGRESS.md`.

## Project and governance

- Repository: `jeromeongcz/Wanderer`
- Base: `main` at `d048187a0e250eef043b508d10ffd917fe8a7c01` (verified 2026-12-05)
- Implementation branch: `feature/super-simple`
- PR target: `develop`; compare with `main` before opening a PR.
- Source archive: `backup/legacy-production` points to the exact baseline above and is pushed to `origin`.
- Do not merge to `main` without explicit authorization. Leave Wander Studio untouched.
- User authorizes cleanup of legacy project records because no projects are approved. Preserve global settings and credentials. The cleanup must be confined to Wanderer's configured data root. No project database or default `workspace/` directory is mounted in this Cloud checkout, so no database cleanup has been run here.
- Follow repository phase gates. Do not claim unverified production or artistic results.

## Product direction

One active production method for new projects:

`Project → Scene → Shot → Complete Visual States → Animation → Composition → Export`

A Still Shot uses one complete image held for its duration. An Animated Shot uses ordered complete images for meaningful visual changes. Both use the existing artwork planner, asset storage, timing evaluator, preview, composition and HyperFrames renderer. Separate layers, isolated subjects and transparency preparation are not standard production requirements.

The versioned creative plan remains authoritative for creative intent. Retain an executable representation or adapter only where required by timing, rendering, audio/effects, or code being safely retired. Keep creative approval separate from generation, animation and export readiness.

## Phase 0 — Source archive and data boundary

### 0A Source baseline — complete

- `main`, local `work`, `feature/production-simplification`, and `backup/legacy-production` resolve to `d048187a0e250eef043b508d10ffd917fe8a7c01`.
- `develop` is at `fab32af01a453158d5075b7a0e4e36d5f7fd3a98` and must be reconciled with `main` before PR creation.
- Implementation checkout was clean at `89f15b736d8868e8fda45772e5894b034b3ef4af` before V6 documentation edits.
- The database reports `PRAGMA user_version` migrations through v3; creative plans use schema v2 and structured actions schema v1.
- Current source has full-frame support inside the sequence representation (`fullFrame`); legacy scene-picture and layer workflows are also still active. Do not assume these are independent render engines.
- Existing relevant authorities: `app/shared/production-capabilities.ts`, `app/shared/sequence-readiness.ts`, `app/server/sequence/assets.mjs`, `app/server/sequence/assemble.mjs`, and the shared timing/playback evaluators.
- The source archive branch preserves code and lockfiles only; it is not a project-data backup.

### 0B Project-data cleanup — pending target availability

The user has authorized removing legacy project records and project-bound media. Preserve global provider, ComfyUI, and application settings. Inspect the configured data root and schema before cleanup; remove database rows and files together without touching paths outside that root. No database was found in this checkout, `WANDERER_DATA_DIR` is unset, and `/workspace/Wanderer/workspace` is absent. No production data was modified.

**Phase 0 gate:** source baseline and source backup are verified. The project-data cleanup has no mounted target in this environment; do not infer that a separate Mac workspace was cleaned.

## Phase 1 — Full-frame contract and shared code — substantially implemented

1. Reuse the creative plan and existing executable production representation; do not create a second engine.
2. Recognize one approved complete image as full-duration Still Shot coverage.
3. Validate ordered Animated Shot states, initial coverage, valid timestamps, final-state hold, frame visibility, and gaps using the existing evaluator.
4. Keep legacy coverage behavior only until its active path is removed; do not bypass readiness checks.
5. Keep creative intent open-ended. Technical operation checks remain authoritative for actual generation and rendering.
6. Consolidate only proven duplicate logic; preserve shared asset reuse, jobs, audio, effects, preview, and HyperFrames functions.

Existing V5.1 implementation and regression tests cover full-frame coverage/timing, legacy-layer coverage, prompt inheritance, and creative approval boundaries. Source review found no confirmed duplicate planner, asset manager, timing evaluator, or renderer to consolidate. Phase 1 is technically verified on the implementation branch; the V6 retirement scope has not begun.

**Gate:** full-frame coverage passes tests, missing coverage blocks production readiness, creative movement is not rejected for lacking action records, and shared render/timing paths remain intact.

## Phase 2 — Retire active legacy production — in progress

The new-project production selector has been removed. Create Video and the project creation API now pin full-frame shots when a brief is submitted, even if browser-local settings or submitted config contain an old production-format value. Projects whose saved config selects the retired scene/layer path are routed to an archive notice; the legacy source remains on `backup/legacy-production`. The active studio shell no longer mounts the scene-picture editor, layer-based Motion Editor, legacy animation tabs, scene approval, or scene timeline/composition editors. Orphaned legacy client components were removed. The full-frame production and reference workspaces no longer expose cutout editing/refinement, layer attachment, or face/hand overlay controls; shared artwork history, preparation, approval, jobs, native export and publishing remain. Legacy-only server routes, stored state, modules, dependencies and project records are not yet retired or cleaned up. Continue by tracing those paths without touching shared artwork history, ComfyUI, timing, effects, audio, jobs, security or HyperFrames.

The user authorized cleanup of legacy project records while preserving global settings and credentials. The Cloud checkout has no configured project database or mounted `workspace/` directory, so no data cleanup has been performed.

**Gate:** new projects cannot enter the retired path; full-frame production works; legacy-only functionality is removed; shared functionality and project-data cleanup are verified.

## Phase 3 — Creative Studio

Retain Research & Ideas, Script Writing, Scene & Shot Planning, Visual Identity and Review & Approval. Shots are primary. Generate a unified plan where practical; preserve factual source verification. Display Still/Animated classification and required visual changes without requiring technical sequence editing. Do not reject creative intent because artwork is missing or a movement has no predefined implementation.

## Phase 4 — Identity and continuity

Carry character, environment, object, art direction, camera, lighting and continuity into full-frame prompts. Subsequent visual-state prompts inherit the base shot specification and add only intended changes. Reuse available conditioning; do not promise that references or fixed seeds guarantee consistency. Keep artistic results subject to user review during ordinary production; create no benchmark art/video.

## Phase 5 — Full-frame artwork

Standard artwork types are references, complete still images, and complete animated visual states. Use the authoritative planner, ComfyUI integration, fingerprints, version history, selective generation, cancellation and retry. Do not require layers, background removal, alpha refinement, or isolated character/object art.

## Phase 6 — Unified animation

Use one shared timing/playback path for Still and Animated Shots, preview, scrubbing, scene/composition preview, and HyperFrames export. Preserve final-state holds and coverage. Retain compatible camera/effects. Do not describe flat translation as articulated movement or add a new interpolation engine.

## Phase 7 — Interface

Retain the four workflow stages and five Creative Studio workspaces. Organize artwork and animation by shot and visual state. Remove layer-specific controls from the active standard workflow; retain accurate jobs/progress, mobile usability, and targeted corrections.

## Phase 8 — Compose & Refine

Retain the existing composition engine and essential timeline, narration, dialogue, captions, music, ambience, effects, transitions, trim/reorder, and undo/redo where supported. Do not regenerate unrelated artwork or build a professional multitrack editor.

## Phase 9 — Export & Publish

Retain native HyperFrames and supported export options, MP4/SRT, cancellation/retry, output validation, freshness and publishing-kit functionality. Rendering must remain deterministic and require no language-model request.

## Phase 10 — Cleanup and integration

Remove only proven unused legacy modules and dependencies. Run targeted unit/integration/browser tests, typecheck, build and diff checks. Preserve truthful distinctions between automated verification and actual artistic quality. No benchmark/sample artwork or video is required.

## Verification limits

The current branch has fixture and automated evidence for full-frame coverage, sequence timing, missing artwork, prompt inheritance, approval boundaries, legacy coverage, and browser workflows. It does not establish live ComfyUI behavior, a Mac project cleanup, or newly generated artistic consistency. Record tests and removed code in `PROGRESS.md`; do not claim the V6 completion criteria until every applicable phase gate passes.

## Deferred scope

No Three.js, Blender, text-to-3D, skeletal rigs, motion capture, advanced physics, professional multitrack editing, new GPU-heavy engines, mandatory paid APIs, sample video, live generation benchmark, or artistic scoring.
