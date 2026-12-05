# Wanderer: automated sequence-based production V3

Status: historical roadmap and evidence. V6 in [ROADMAP-PRODUCTION-SIMPLIFICATION.md](ROADMAP-PRODUCTION-SIMPLIFICATION.md) supersedes conflicting standard-workflow requirements and targets one full-frame-only active workflow. V6 retires legacy editing after phase gates; the current app still contains sequence/action execution and legacy layered paths during the transition.

The proposed user-facing simplification is tracked separately in [ROADMAP-PRODUCTION-SIMPLIFICATION.md](ROADMAP-PRODUCTION-SIMPLIFICATION.md). It extends this production path and preserves its existing sequence/action execution model; it does not replace the historical implementation or verification record below.

Goal: topic → approved creative plan → timed scenes, shots and parallel sequences → local asset generation and preparation → automatic animation and audio → review → native HyperFrames MP4. Manual layer placement, rigging and keyframes are not part of the supported default workflow.

## Baseline and compatibility
- Main audited at `270f63f`: its complete tracked tree matches retained Creative Studio V2 at `26ee2524`. Keep the five Creative Studio workspaces, structured plan, job/provider routing, approval and legacy production path.
- Backup `backup/visuals-animation-v2` verified at `fe81786`. Do not merge it wholesale. Preserve project/media storage; old shots need no new fields unless sequence planning is requested.
- Selectively evaluate the backup's library and versioned asset metadata, matte pipeline, IP-Adapter bridge, layer transforms, preset/pose playback, camera and parallax, dialogue and Rhubarb/Flite timing, output freshness and HyperFrames layers. Do not restore the previous editor hierarchy. Two-joint IK and attachments are optional; full-body rigging and mesh deformation are out of scope.
- Use existing ComfyUI jobs where supported; validate installed components before dispatch. No automatic model downloads, paid providers, or silent fallback. Use deterministic local planning/calculation and one heavy worker.

## Milestones and branch sequence
| Milestone | Branch | Acceptance |
|---|---|---|
| 0: baseline (P0-01–04) | feature/production-v3-foundation | Audit, compatibility and selective-reuse contract |
| 1: planning (CS-01–17) | feature/comprehensive-creative-planning | Preserve Creative Studio; edit and validate timed shot sequences; eight- and 60-second contracts |
| 2: assets (AP-01–06) | feature/sequence-asset-planning | Requirements, reusable sources, deterministic prompts, budgets, granular scopes |
| 3: proof | minimum Phase 3, 4, 5, 6 and 8 work | Real eight-second Forest Journey MP4; stop for user review |
| 4: visuals (VG-01–06, VP-01–05) | feature/visual-sequence-generation, feature/sequence-asset-preparation | Validate ComfyUI workflows, consistent ordered poses, transparency preparation, repair and versioning |
| 5: animation/audio (AN-01–07, AU-01–04) | feature/automatic-sequence-animation, feature/production-audio-sync | Automatic shot composition, deterministic playback, camera, FX and synchronized dialogue/audio |
| 6: interface/export (UI-01–05, EX-01–04) | feature/production-v3-interface, feature/sequence-composition-export | Simple Visuals/Animation paths, progress, native export, validation |
| 7: reliability (QA-01–06) | feature/production-v3-validation | M1 measurements, compatibility, recovery, version gates, and a representative 60-second playable production |

Integrate sequentially into `feature/prompt-driven-production`; final PR to main only after the review gate. Never self-merge. Preserve the Creative Studio V2 roadmap; the backed-up Visuals and Animation V2 roadmap is historical.

### Review gate
Forest Journey: 5s full-body tracking shot followed by a 3s upper-body close-up; same traveler/outfit, rightward gait and phase, lantern and forest lighting, multiple scrolling depth planes, procedural fog and continuous narration. Verify actual HyperFrames MP4, frame count/decode, visible gait and background motion, camera cut and identity continuity. Measure art and rendering latency separately. If a live ComfyUI host is unavailable, use real prepared artwork to test assembly; explicitly leave image generation unverified. Stop after delivering the sample. Feature acceptance and artistic sign-off are separate.

### Progress
- Verified main and backup trees, retained architecture and development boundaries. No project or media migration in this milestone.
- Local ComfyUI is not reachable on the current cloud host; Mac mini test remains open. No provider calls.
- Planning slice: added optional `Advanced production brief → Production → Production plan format → Shot sequences` and editable timed sequences inside Scene & Shot Planning. Existing plans remain on the standard path. Server tests validate eight- and 60-second fixtures, approval, and draft preservation when a provider response is incomplete. Live planning providers and bounded continuation for larger plans are not yet verified.
- Asset-planning slice: deterministic frame counts/prompts, approved-fingerprint matching, reuse by compatible perspective and guidance, and scope/failed-frame selection. These are local planning functions, not yet the app's ComfyUI generation controls.
- Review gate: [Forest Journey benchmark](benchmarks/sequence-v3/README.md) produced a verified eight-second HyperFrames MP4 using prepared transparent poses and authored layers. The benchmark composes and moves them without manual keyframes; production-agnostic placements, in-app generation/retry/assembly/export wiring, real ComfyUI generation, and M1 timing remain open. Stopped for user review; milestones 4–7 have not started.

## V3 application implementation and acceptance

The end-to-end path is available as **Shot sequences (V3 preview)** in the production brief. Standard Creative Studio V2 projects keep their existing workflow. Verify and approve the creative plan, then use Visuals → Generate Visuals → Prepare Assets → Review Artwork. In Animation, prepare audio, preview and approve the shots. Compose & Refine uses the approved creative order; approve the composition before native MP4 export.

| Milestone | Verified implementation | Acceptance still open |
|---|---|---|
| 0–2 | Retained Creative Studio V2; timed, structured sequences; editable shot sequence plans; deterministic scoped asset counts, prompt compilation and compatible reuse | Live creative-provider validation, bounded plan continuation, and additional planning UI refinements |
| 3 | Reproducible eight-second Forest Journey proof with prepared raster artwork and native export | Live ComfyUI proof and artistic review |
| 4 | Project/scene/shot/sequence/frame generation and missing-only retry through existing ComfyUI queue; prepared PNG import; alpha checks/crop versions; frame approval and old-version selection; reference-conditioned IP-Adapter graph with explicit preflight | Actual SDXL/Animagine/IP-Adapter on Mac; ControlNet/OpenPose and automatic segmentation for complex backgrounds; richer pose-consistency tools |
| 5 | Automatic layer placement, frame sequences and held images, compatible phase continuity, camera/2D parallax, local motion adjustments, procedural effects; timed English narration, identity-linked dialogue cues, caption timing, WAV/MP3 assignment and ducking | Independent character-specific synthesized voice profiles, live non-English phonetic detection, and production-quality automatic face/hand/object attachments. Three-shape speaker-matched phoneme binding exists when properly aligned assets are supplied; no verified facial-generation or lip-sync demo in V3 |
| 6 | Opt-in Visuals and Animation workspaces; playback and scrub; responsive preview; saved shot/composition approvals; native queued MP4 and SRT; stale exports distinguished from current versions | Further optional V3 timeline editing, advanced editors, and broader import/audio/device coverage |
| 7 | 60-second native app-path proof with six scenes, 12 shots, 11 shared prepared image assets, 1,440 frames, English local audio and captions. Automated regression suite, typecheck/build and desktop/mobile browser checks | Real topic-to-video run on live provider and ComfyUI, local M1 generation/render timing, and artistic sign-off |

The 60-second benchmark uses already authored artwork behind a test-only ComfyUI protocol fixture; it is real video, **not** a live diffusion or live text-provider run. It exercises the actual persistence, approvals, sequence compositor and HyperFrames queue. Exact output reuse, decode verification, and stale-result gating are part of the benchmark. Full requirements are not signed off while the hardware and capability rows above remain open. No paid API, provider fallback, or automatic model installation is introduced.

See [benchmark and operator instructions](benchmarks/sequence-v3/README.md).

## V3 follow-through (implementation pass; live acceptance deferred)

- **Planning:** Long opt-in sequence plans use at most three requests on the same selected AI route. Each batch has an exact duration/scene allocation; no draft is replaced until the whole result validates. The planning timeline exposes parallel track lanes and selectable timing controls.
- **Visuals:** A single character frame can use an imported pose map or extract a guide using OpenPose. The local SDXL ControlNet graph can run with the existing identity-conditioning branch. Candidate preparation can use an installed ComfyUI background-removal model for complex artwork. Technical frame comparison reports duplicate digests and large crop-height differences, not visual similarity.
- **Animation and audio:** Optional character-relative anchors for face, expression, mouth and prop layers, with per-pose overrides and preview/export parity. Characters can select individual installed English Flite voices. Imported dialogue can use optional offline Rhubarb phonetic recognition; supported aligned mouth art is still required.
- **Scope:** Timeline inspection and timing corrections are available without regenerating images. Landmark/hand tracking, automatic face and prop landmark extraction, language-independent speech accuracy, and a full nonlinear editor are not implemented. Nothing here establishes artistic quality or makes local tools or supported models available on a particular host.
- **Verification later:** Live Codex/Claude/OpenRouter and ComfyUI, model dependencies, hardware timings, desktop/mobile playback, full integration and real video/quality acceptance remain queued for a separate pass.

Local optional components: [ComfyUI ControlNet nodes](https://github.com/Comfy-Org/ComfyUI/blob/master/nodes.py), [OpenPose preprocessor](https://github.com/comfyorg/comfyui-controlnet-aux/blob/main/node_wrappers/openpose.py), [ComfyUI background removal](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_bg_removal.py). Use a compatible installed SDXL pose ControlNet whose filename identifies both OpenPose and SDXL; nothing is installed automatically. For local phonetic analysis, put Rhubarb on PATH or set `WANDERER_RHUBARB_PATH`.

## Local character performance follow-through
- **Tracking:** Analyze approved character frames with explicitly provisioned, offline MediaPipe Face, Hand or Pose Landmarker models. Face, mouth and hand attachments follow the selected parent frame. Missing points hide tracked overlays for that frame rather than jumping to an unrelated point. Frame changes make saved analysis stale. Manual anchors are retained as an alternative.
- **Mouth artwork:** The shared preview/export renderer draws aligned closed, open and rounded patches from face landmarks and sampled artwork colors. Supports timed speech and takes no LLM or image credits. This is a stylized procedural overlay, not generated realistic mouth textures; manually authored mouth layers take precedence.
- **Continuity:** Compare tracked joint positions and mouth anchors between frames, and facial proportions and sampled colors for the same character across analyzed shots. The report flags differences for review, not biometric identification or automatic artistic approval.
- **Multilingual speech:** Filipino, Cebuano, and Taglish can select a configured local Piper file or eSpeak NG voice. Which languages and voices actually work depends on the locally supplied model; nothing is bundled or automatically downloaded. eSpeak NG provides direct phoneme timing from the same audio synthesis pass. Piper can use optional Rhubarb analysis; imported recordings still work. No silent engine or language fallback.
- **Verification still deferred:** Live landmark model inference, voice pronunciation and mouth-art quality on generated assets, actual Mac setup/performance, and the full end-to-end run.

### Local setup (optional)
Use [MediaPipe Tasks](https://ai.google.dev/edge/mediapipe/solutions/guide) and Pillow in a local Python environment. Set `WANDERER_VISION_PYTHON` to that Python if needed, and set one or more of `WANDERER_FACE_MODEL`, `WANDERER_HAND_MODEL` and `WANDERER_POSE_MODEL` to local task-model paths. Use **Review Artwork → Analyze approved frames locally** or **Animation → Automatic face and hand tracking** on a selected character sequence. Generated mouth artwork needs the face model and a dialogue sequence for the same character. Occluded, small, or highly stylized features may not be detected.

Set `WANDERER_SPEECH_FILIPINO`, `WANDERER_SPEECH_CEBUANO`, or `WANDERER_SPEECH_TAGLISH` to `piper:/absolute/path/voice.onnx` (requires the matching `.onnx.json` file and [Piper](https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/CLI.md)), or to `espeak:<installed-voice>` if your [eSpeak NG build](https://github.com/espeak-ng/espeak-ng/blob/master/docs/languages.md) offers a suitable voice. For Piper's optional Rhubarb analysis set `WANDERER_PIPER_PHONETICS=1`. Set `WANDERER_SPEECH_PYTHON` to the local Piper environment's Python if needed. eSpeak uses its local dynamic library, optionally set by `WANDERER_ESPEAK_LIBRARY`. English continues to use Flite.


## Action-Driven Visual Production Enhancement — implementation pass

Implementation starts from requested base `feature/comprehensive-creative-planning` at `f8d91f5e56f5699c3043a5d957fad400f276fd49`. This continues V3 through the Visual Production review gate; it does not start Animation & Effects.

| Phase | Implementation in the existing V3 path | Evidence / remaining gate |
|---|---|---|
| 1. Action requirements | Added generation scopes for project, scene, shot, subject, sequence, action, requirement and individual action frame. Effective-spec fingerprints deduplicate compatible states without using action names or frame indexes; stable action/frame lineage remains available for version history and stale detection. Existing IDs, legacy sequences, retry and reusable assets remain supported. Unsupported articulated movement declared static is reported as unsupported. | Action, sequence-production and V3 regression tests; full suite. |
| 2. Artwork references and prompts | Deterministic action requirements inherit project, identity, style, scene, shot, sequence, action and asset guidance. Approved identity and style conditioning use existing local model paths. Accepted compatible preceding action frames are recorded separately from identity references as continuity sources. | Prompt and graph tests are local/mocked. No live model inference or artistic acceptance. There is no separate flattened shot-composition artifact; the existing shot preview is used for composition inspection. |
| 3. Transparency preparation | Action artwork uses existing preparation and approval/version services. Added bounded multi-item preparation results, persisted per-item outcomes and targeted retries; restart recovery reuses saved jobs. Original/prepared versions remain, requirement changes surface outdated candidates, and approval stays manual. Cutout editor audit found erase and undo; added restore brush, redo, restore-all and original/edit inspection. | Existing local preparation service and API tests; fixture path only. No live segmentation/model availability claim. Restoration uses the selected edit source as the baseline for that editing session. |
| 4. Gallery and workspace | Extended Scene Assets / Artwork & Assets with action navigation and filtering, multi-selection, batch correction/preparation, contact sheets, movement preview, original/prepared comparison and shot-composition inspection. Per-item progress and retry use existing jobs and the universal bottom progress bar. Automatic preparation remains default; corrections are optional. | Automated API and regression tests; live hands-on artistic review remains open. |
| 5. Fixture verification | Extended Forest Journey with three structured walking-state requirements and extended the 60-second six-scene/12-shot app-path benchmark. Both now exercise the deterministic action-state schedule; the application fixture uses approved local-protocol artwork. | Full suite: 185 passed, 2 skipped. Typecheck and production build pass. 8-second render and 60-second app-path fixture evidence are recorded in `PROGRESS.md`. |

### Evidence classes and open review gates

- Automated tests, local mocked-provider/image-job integration, and fixture benchmark output are separate evidence classes. No live inference, actual artwork generation, M1 performance benchmark, or artistic acceptance was performed.
- The eight-second render verifies technical native MP4 output with prepared fixture imagery and the shared 24 fps action-state scheduler. The 60-second app path uses the test-only local image protocol fixture and verifies persistence, preparation, approval, frame-rate revalidation, action-state preview and HyperFrames export, not live diffusion.
- Existing desktop/mobile browser regression suite passed using the installed `/usr/bin/chromium`, including Scene Assets filtering, exact draft review, cutout editor, and 390px/1280px sequence controls. This is automated UI evidence, not human artistic review.
- Stop here for Visual Production review. At this milestone, Animation & Effects execution, downstream action-frame composition, live providers, M1 measurement and artistic acceptance remained deferred.

## Animate Structured Actions in V3 — implementation pass

Implemented after Visual Production work on the existing V3 sequence path. The requested review is after implementation; the stopping point at the time was the action-animation review gate. No merge to `main` had yet been authorized at that checkpoint.

- Reused `actionOccurrences` as the only timing evaluator for authored timing, sequence speed, cycle phase and event boundaries. Millisecond rounding remains in the evaluator; output-frame mapping is half-open and never lengthens authored intervals. Action speed changes state cadence only within the evaluator's occurrence, avoiding double application.
- Final state holds are reserved inside each interval. States with no output frame at 24 or 30 fps produce warnings and block shot readiness. Output-rate changes persist, recompile timing, invalidate the matching shot fingerprints and revalidate readiness.
- Combined-pose requirements are sampled from actually overlapping scheduled states, then deterministically deduplicated by effective visual production specification. Combined prompts include the active underlying movement and attached object direction. Composite output overrides only its observed spans and retains parent movement phase/attachment anchors.
- Crossfades require matching crop bounds, alpha behavior and explicit alignment guidance; uncertain transitions cut. Preview, seek and native HyperFrames rendering share `sequenceFramesAt`/`drawSequence`.
- Shot fingerprints include output rate and the compiled action schedule, which references the selected approved action and combined-pose asset versions. Existing review tokens, approval rows, jobs and progress reporting remain the workflow.
- Fixture benchmarks now exercise scheduled action states. No live visual inference or artistic acceptance was performed. Automated results and the action-animation review gate are recorded in `PROGRESS.md`.

### Verification and stop point

- Required checks: targeted action scheduler and sequence V3 tests; full repository tests; `npm run typecheck`; production build; Forest Journey 8-second render; 60-second application fixture; desktop/mobile browser regressions.
- The Visual Production implementation is present, but human review was intentionally deferred until after this work per the latest user direction. Visual Production acceptance and action-animation acceptance remain open; this implementation stops before those reviews.

## Product workspace integration — 2026-12-03

Creative Studio and Visuals & Animation are presented as two panes within one Creative Studio workspace. The project stepper now shows three user-facing stages: Creative Studio, Compose and Refine, and Export & Publish. The combined workspace provides an internal Creative Plan / Visuals & Animation switch, gated by the existing plan approval.

This is a presentation integration on the existing V3 workflow. Persisted `Project.step` values, server gate behavior, sequence production, approval fingerprints, jobs, progress reporting and export remain unchanged. Existing projects resume in their prior plan or visual pane. Compose and export remain separate downstream stages; this does not cross the Visual Production or action-animation review gates.
- Remaining acceptance is human review of action pose visibility, combined poses, attachment continuity and cross-shot motion. Live model inference/artwork, artistic acceptance and M1 measurement remain deferred. Automated fixtures cannot establish those qualities.
- No Blender, skeletal rig, new animation engine or unrelated Animation & Effects work was introduced.

## Main integration — 2026-12-04

At the user's explicit request, PR [#31](https://github.com/jeromeongcz/Wanderer/pull/31) was merged to `main` with merge commit `199db77ab5dad4fdc11895a514cfd72c9586f17d`. This records repository integration only; Visual Production and action-animation human review, live inference/artwork quality, artistic acceptance and M1 performance measurement remain open. The implementation remains stopped at the action-animation review gate; no Animation & Effects work was started.


## Creative Studio structured-action extension — audit and architecture gate

Audit date: 2026-12-03. Audited repository `main` at `7d91074ff1e20f3aeca33b13454de26f19bb0d5d`. This is an additive continuation of the existing V3 roadmap, not a new roadmap or a replacement for the timed-sequence workflow.

### Verified current capabilities

- Creative Studio retains the five existing workspaces and the versioned plan, provider routes, saved history, approval, job and notification infrastructure. The existing plan contract is schema version 2; sequence planning is an opt-in extension of the legacy scene/shot plan.
- Sequence v1 stores stable sequence IDs, category, subject, track, shot-relative `start`/`end` seconds, `speed`, `loop`/`hold`, method, general `action`, ordered `poses`, prompt guidance, continuity, and reuse key. There is no explicit authored cycle duration, cycle phase, action collection, or action-level timing model. Existing sequence cuts and frame playback already carry phase across compatible adjacent shots.
- Server sequence validation checks known categories, methods, subjects, shot bounds, positive sequence duration, pose lists, and overlaps on the same track. AI track reassignment is organizational; current validation does not compare overlapping actions by body region or production compatibility. Readiness explicitly rejects rig, layered, and unsupported methods in the current sequence workflow.
- The 8-second Forest Journey benchmark verifies a native 1280×720/24 fps MP4 with prepared artwork, gait phase across a cut, parallax, fog, narration, and full decode. The 60-second application benchmark exercises the actual app and export queue using a test-only ComfyUI protocol fixture and authored imagery; it is not live diffusion or live text-provider evidence. Live generation, M1 measurements, appearance consistency across generated perspectives, and human artistic sign-off remain open as recorded above.

### Compatibility findings and decisions

- Keep plan schema version 2 and Sequence v1. Add `actionSchemaVersion: 1` only alongside an `actions` collection. Preserve existing `action`, `poses`, timing, sequence IDs, and methods.
- **Persistence blocker:** the current provider sequence schema uses `additionalProperties: false`, and `validateSequences` reconstructs a fixed list of known fields. An `actions` property would currently be rejected by the strict schema or dropped by validation. Before enabling action persistence, add an explicit supported/opaque extension adapter across validation, save, read, refinement, restore, and round-trip operations. Unknown action versions must remain opaque and unchanged; actions-dependent edit or execution must be gated while legacy fields remain readable.
- Generate persistent action IDs locally. Provider temporary keys may express relationships only within a response and must be reconciled locally. Keep logical asset requirement IDs separate from library asset IDs; resolve reuse against approved library entries and fingerprints. Provider output must never assert that a generated asset exists.
- Existing asset planning is deterministic and fingerprint-based. It counts static/frame artwork, deduplicates compatible uses, resolves approved artwork by fingerprint, and tracks scene/shot/sequence scope. It does not yet create action-level requirements, and its existing alpha guidance is a boolean plus prompt text rather than a full background/alpha-preparation specification.
- Existing prompt construction covers project brief and identities, scene/shot direction, sequence guidance, resolved style and generated asset prompts. Action-level prompt inheritance and frame/state compilation are not implemented.
- Existing Creative Studio plan history and approval are version-based. Downstream shot and composition approvals and generated/prepared asset versions use fingerprints and retain earlier versions. There is no action-level dependency graph. Extend current fingerprints and dependency relationships; do not introduce a parallel approval system.
- Existing method/readiness checks are deterministic, but there is no general evidence registry proving a capability on a particular environment. Reuse existing checks and report verified status only when representative execution evidence applies; dependency presence or schema tests alone are insufficient.

### Architecture decisions for the next implementation gate

- Persist seconds to three decimal places, calculate through integer milliseconds, use round-half-up only at final evaluated boundaries, and use half-open intervals for duration actions. Preserve full precision in playback/cycle calculation and derive cumulative scene/shot positions by integer duration accumulation.
- For repeating actions, use authored cycle-relative times, explicit cycle duration and initial phase, and derive each repetition from the original sequence start. Sequence speed changes evaluated playback rate without changing its scheduled shot-relative bounds. Truncate the final incomplete cycle at the sequence boundary and preserve its evaluated outgoing state without extending the sequence.
- Use explicit interval/event timing types. A cycle-end event belongs to the next cycle start and fires once; normalization alone must not fire it at the initial sequence start. Only an explicitly marked exit/transition event may fire at the final sequence endpoint. Apply the same evaluator and rounding rule in validation, timeline, preview, and downstream timing data.
- Validate overlap by subject, component/body region, movement channel, effective interval, method, asset representation, and supported composition. Separate tracks do not prove compatibility. Preserve unresolved or unverified movement requirements visibly; do not downgrade articulated movement to translation.
- Propagate invalidation through existing production fingerprints and dependency/approval records. Preserve approvals when the normalized consumed specification is unchanged, and invalidate only transitive dependents when it changes.

### Milestone A completion and branch gate

The audit is complete for the inspected latest-main contracts; the persistence blocker above is the first implementation dependency. Milestone B must implement and test extension preservation before structured actions can be saved. No action schema, generation, or UI implementation is included in this audit update.

### Creative Studio structured-action implementation — 2026-12-03

Milestone A decisions were confirmed against the audited source before implementation. Plan schema v2 and Sequence v1 remain in place. Structured actions are an optional `actionSchemaVersion: 1` extension. The existing whitelist validator is the compatibility adapter: supported v1 data is normalized and validated; unknown positive versions are preserved opaquely, shown as unsupported, and are not interpreted. Legacy action strings and ordered poses remain unchanged. Stable action IDs are assigned locally; AI receives temporary keys only.

Implementation completed on `feature/comprehensive-creative-planning`:

- Added category/channel-aware structured action types and server validation, interval/event semantics, cycle metadata, millisecond round-half-up normalization, cycle endpoint event normalization and occurrence evaluation.
- Extended V3 structured provider output and planning instructions for meaningful action phases, movement state, repeat cycles, production guidance, compatibility, isolation, transparency and local IDs. Existing V2 plan and Sequence v1 fields remain intact.
- Added targeted single-action refinement using the existing provider/job flow; the selected persistent ID and dependencies survive refinement, and unrelated sequences/assets remain untouched.
- Added optional action inspection/editing inside the existing Scene & Shot Planning sequence panel. No workspace or workflow stage was added.
- Extended local asset planning to derive action-state requirements, local stable requirement keys, reuse fingerprints, transparent subject defaults, solid-background prompts, and preparation/alignment metadata. Procedural, static and audio actions can add no new artwork.
- Added action conflict checks independent of track assignment. Same-channel overlaps are rejected; full-character frame overlaps are surfaced as combined-pose requirements; composition capabilities remain unverified unless supported by existing evidence.
- Updated sequence copy/cut handling to remap action IDs/dependencies and preserve cycle phase or clip non-repeating action timing.
- Added focused timing, unknown-version, local-ID, cycle-event and track-conflict tests.

Verification on 2026-12-03: final `npm test` passed 181 tests with 2 environment-dependent skips and no failures; `npm run typecheck`, `npm run build` and `git diff --check` passed. `npm run test:browser` could not start because this environment has no installed Playwright Chromium executable. No live text provider, image generation, transparency processing or new animation/render execution was run. Existing 8-second and 60-second proofs remain planning/production evidence as described in the benchmark section; this implementation does not upgrade their evidence status. Human creative review and actual action rendering remain downstream gates. The existing creative plan approval is version-specific at plan scope; this change reuses existing asset specification fingerprints for selective artwork reuse but does not introduce a new fine-grained approval graph. Action execution capability remains unverified unless existing downstream evidence establishes it.

The existing `feature/production-v3-foundation` branch was a direct ancestor of audited `main` with no unique commits and was fast-forwarded to the audited main commit before this documentation update. The existing integration branch `feature/prompt-driven-production` is 42 commits behind main; refresh it from the current baseline before integrating later milestone branches. Main remains unchanged. No test suite or provider call was run for this documentation-only audit.


**Roadmap chronology note (2026-12-03):** The earlier checkpoint above saying milestones 4–7 had not started is a historical snapshot. The later “V3 application implementation and acceptance” and “V3 follow-through” sections record subsequent implementation; their remaining verification gates are the current status.
