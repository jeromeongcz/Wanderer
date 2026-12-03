# Development progress
Local image generation (branch `feature/local-image-generation`): Milestone 1 is implemented and verified live against the installed ComfyUI. See “Local image generation evidence” at the end of this file and [IMAGE-GENERATION.md](IMAGE-GENERATION.md).
Four-step workflow (branch `feature/four-step-workflow`): the application now follows Creative Studio → Visuals & Animation → Compose and Refine → Export & Publish. See “Four-step workflow evidence” below for what is verified and what is still pending.
Status: local Phase 0–10 implementation and verification evidence is on feature branches. Individual phase reports record the remaining scope.
- [ ] Phase 0 — Video engine and quality validation: four playable 1080p/30 native HyperFrames samples technically verified. Human approval of cinematic quality is pending.
- [x] Phase 1 — Application foundation and UI (verified on feature branch; integration pending)
- [ ] Phase 2 — Creative Studio (implemented and tested offline on feature branch; live providers not verified)
- [ ] Phase 3 — Artwork and asset library (local/manual path verified; optional image provider and automatic extraction not implemented)
- [ ] Phase 4 — Character animation (editor and koi rig verified; general skeletal/anatomical motion pending)
- [ ] Phase 5 — Cinematic effects and audio (local presets, mixing, and English lip sync verified; advanced and multilingual quality gates open)
- [ ] Phase 6 — Complete video production (in-app native assembly/export verified; unattended workflow and long-form gates open)
- [x] Phase 7 — Compose & Refine (local timeline, native trim and history verified on feature branch)
- [ ] Phase 8 — Production management (native queue, retry and restart recovery verified; broader ETA and checkpoint features open)
- [ ] Phase 9 — Original Series Studio
- [ ] Phase 10 — Quality and production optimization (technical benchmarks and reuse verified; equal-quality comparison and acceptance open)
## Phase 1 evidence
- Branch: `feature/app-foundation`; integration target: `develop`; do not merge to `main` without approval.
- Five-step workspace, universal themes, SQLite project saving, persistent local import history and notifications, and AI header/settings shell available. [Scope and checks](docs/PHASE-1.md).
- Five targeted API tests, typecheck, one final production bundle and desktop/mobile Chromium smoke test passed. A Phase 0 MP4 was imported, played and seeked without an AI request.
- Phase 0 native renderer benchmark evidence is kept in its separate [PR #1](https://github.com/jeromeongcz/Wanderer/pull/1); not pulled into this branch. Phase 1 neither reran nor merged it.
- Phase 2 and later phases were not started.

## Phase 0 evidence
- Source and tests: [benchmarks/phase0](benchmarks/phase0). [Verified results and limitations](benchmarks/phase0/RESULTS.md).
- B01–B04 native renders and technical gates passed. Voice is local, English-only proof of concept: −5.4 dBFS; no measurable alignment offset at 16 kHz against the prepared waveform. Motion is stylized, not production full-body acting.
- One image generation reused in three samples. Renders required no text or image requests. No provider token counts were exposed for artwork preparation. Provider integrations, target-machine export performance and further language checks are pending.
- Integration target: `develop`. No merge to `main`. Stop here until Jerome approves proceeding to Phase 1.

Planning update: AI-PROVIDERS.md specifies three providers, free-only OpenRouter, per-process model/reasoning and persistent active-provider header. Implementation and live capability verification remain pending.

## Phase 2 evidence
- Branch: `feature/creative-studio`, based on verified Phase 1 source. [Scope and verification](docs/PHASE-2.md).
- Unified drafting, source review, storyboard approval, validated per-process routes, persistent progress/history, and safe rate-limit behavior.
- 12 API tests and Chromium workflow checks passed. No live inference calls; OpenRouter verification deliberately rejected incomplete pricing metadata.

## Phase 3 evidence
- Branch: `feature/artwork-engine`. Local raster artwork and shared approval-gated asset library verified. [Scope and checks](docs/PHASE-3.md).
- 15 API tests, typecheck, build and Chromium verification passed. Zero provider requests.

## Phase 4 evidence
- Branch: `feature/animation-engine`. [Motion editor and native playable benchmark](docs/PHASE-4.md).
- 18 API tests, typecheck, production build, Chromium and native 1080p/30 validation passed. No provider calls.

## Phase 5 evidence
- Branch: `feature/effects-audio`. [Effects, sound and native Forest Voices benchmark](docs/PHASE-5.md).
- 21 tests, typecheck, production build, Chromium and a decoded 1080p/30 native spoken clip. No creative provider calls.

## Phase 6 evidence
- Branch: `feature/video-production`. [Native project export and real three-scene app benchmark](docs/PHASE-6.md).
- 23 targeted tests, typecheck, production build and Chromium checks; verified and reused a 13-second 1080p/30 H.264/AAC project export.

## Phase 7 evidence
- Branch: `feature/scene-editor`. [Preview, editing and native trim verification](docs/PHASE-7.md).
- 24 tests, Chromium, typecheck and build. A 42-frame native trim passed full decode.

## Phase 8 evidence
- Branch: `feature/production-management`. [Production queue and recovery](docs/PHASE-8.md).
- 26 API/logic tests and Chromium queue controls passed. No live provider requests.

## Phase 9 evidence
- Branch: `feature/series-studio`. [Series Bible, episode canon and continuity](docs/PHASE-9.md).
- 28 targeted tests and browser validation passed. No live provider requests.

## Phase 10 evidence
- Branch: `feature/production-optimization`; includes all app phases and the exact Phase 0 fixtures. [Integrated benchmark and implementation report](docs/PHASE-10.md).
- 30 application and 4 Phase 0 tests, TypeScript, build, Chromium; verified B05–B08 native playable outputs and local output diagnostics.
- `main` and `develop` remain unchanged. Some feature and human-quality gates remain open; see linked results.

## Create Video UI follow-up
- Eight offline illustrated content-type cards replace the dropdown. Native radio controls preserve keyboard navigation, the default, and saved content type.
- The Local workspace indicator and Jobs button now sit together in the header. Verified at desktop and at 320–390px, including touch selection, keyboard selection, project persistence and opening the queue. No live provider or image generation calls.

## Four-step workflow evidence
- Branch: `feature/four-step-workflow`, based on `main` (all earlier phase PRs are merged there). Not merged; PR opened for review.
- Implemented and verified: four-step stepper with real completion marks; Create Video outside the stepper; versioned idempotent migration (`PRAGMA user_version` 2; tested on a synthetic five-step database and on the real workspace); Creative Studio tabs; Visuals & Animation workspaces; motion undo/redo/duplicate; composition strip and local quality review; publishing kit with validation and conflict detection; project title that follows the plan until customised; “Publishing metadata” AI process route; Jobs beside Local with dropdown panels.
- Checks run: typecheck; `npm test` 34/34 (includes new `tests/workflow.test.mjs`: migration, step validation, publishing kit, title behavior); `tests/browser.mjs` end-to-end (four steps, notes, simulated provider route and job, plan approval, artwork, motion playback, effects/audio, timeline history, export queue, Series, mobile layout); manual desktop and 375px checks of all four workspaces; one production build. No live AI provider was called.
- Not implemented (see [WORKFLOW.md](WORKFLOW.md) status table): motion keyframes/drag-and-drop clips/rotation/opacity/easing/per-animation visibility, facial and body character animation, multitrack composition, clip split, per-cut transitions, timeline zoom, composition-level audio mixing, natural-language edits, AI metadata generation, rendered thumbnails, platform publishing, server-enforced Guided-mode approval gates.
- Known limitations: the Scene Planning, Script and Research tabs edit the same plan, so Save draft appears in two tabs; Character Animation is an honest capability list, not an editor; the quality review is deterministic and technical only; a project’s stored step is shared across browsers.

## Local image generation evidence
- Branch: `feature/local-image-generation`, based on `feature/four-step-workflow` (PR #13, not merged). Not merged to `main`.
- Implemented (Milestone 1): ComfyUI adapter (loopback only, client-chosen job IDs, WebSocket opened before submit with polling fallback, targeted cancel, duplicate-job check before resubmitting, immediate fetch of temp images), standard seven-node workflow built in code with `PreviewImage`, SDXL and Animagine presets and prompt builders, Settings → Image Generation, Generate Visuals → Local AI image (draft results, use in scene, save to library, approve, regenerate, discard), real progress in Jobs, shared database heavy-job lock with the export queue, restart reattach, full PNG validation. Backgrounds follow the project shape; characters are portrait and objects square.
- Automated checks: `tests/imagegen.test.mjs` (16 tests against a mock ComfyUI with HTTP and WebSocket); typecheck; one production build; full test suite.
- **Live results on this Mac mini (Apple M1, 16 GB), ComfyUI 0.43.0, Draft size, one image at a time:**
  - Stable Diffusion XL, 1024×576, 25 steps (`dpmpp_2m`, `karras`): **148 s** including the first model load; valid 1024×576 PNG (about 1.2 MB). Output: a moonlit ruined temple, good quality.
  - Animagine XL 3.1, 1024×576, 28 steps: **248 s** including a roughly 70 s checkpoint swap. The wide canvas produced a five-view character sheet, which led to the fixes below.
  - Animagine XL 3.1, 576×1024 portrait, 28 steps, model already loaded: **155 s**; valid PNG, a single character on a plain background after the prompt fix. An earlier run with scene tags in the prompt placed the character inside a scene; one run under memory pressure (about 3 GB RAM free) took 353 s.
  - Targeted cancel on the real server: a job cancelled at step 3 stopped in about 3 s and ComfyUI's queue was empty afterwards; no other job was touched and the global interrupt was never called.
  - The scene's own picture was never changed by generation.
- Fixes found only by live generation: characters are generated portrait and as one figure (landscape gave a sheet of views), and character prompts leave out the scene's environment and camera so the plain background is respected.
- Not verified: other Mac models or GPUs, ComfyUI versions other than 0.43.0, transparent output (none is produced), long batches, and behaviour with other apps competing for memory.
- Not implemented (Milestone 2 and later): per-scene asset lists, asset groups and “generate missing assets”, multi-image candidate comparison, background removal, character consistency (reference images or LoRA), image sequences and layered composition.

## Local image generation: Milestone 2 evidence
- Branch: `feature/image-asset-requirements`, stacked on `feature/local-image-generation`. Not merged.
- Implemented: Assets needed tab (Visuals → Generate), asset list synced from the creative plan with manual edits preserved, batch planning with image count and measured time estimate, confirmation required above 3 images, images grouped by model, failed images recorded and retried without stopping the batch, candidate strip with enlarge, approve (library plus character layer links) and discard.
- Checks: 25 image tests against the mock ComfyUI (9 new), full `npm test` 62/62, typecheck, build, browser end-to-end.
- Live batch on this Mac mini (M1, 16 GB), draft size: two images grouped by model, no errors. SDXL temple background 1024×576 took 169 s; Animagine character 576×1024 took 247 s including the model swap; 416 s total. Both saved to the right assets.
- Not verified: batches larger than two images and the over-3 confirmation against the real ComfyUI.

## Creative Studio V2
The five Creative Studio workspaces now share a single versioned production plan. Development was limited to Creative Studio and compatibility adapters. See [CS-01 through CS-12 and verification](ROADMAP-CREATIVE-STUDIO-V2.md). The release branch is `feature/creative-studio-v2`; main was not changed by this work. Live provider acceptance and shot-level production execution remain outside this verified integration.

## Automated sequence production V3

See [the V3 roadmap](ROADMAP-PROMPT-DRIVEN-PRODUCTION.md) for the retained baseline, branch sequence and Forest Journey review gate.

### Automated sequence production V3 preview

The integration branch adds an opt-in timed-sequence workspace, not a replacement for existing V2 projects. The 60-second app-path acceptance video finished 1,440 native HyperFrames frames at 720p/24 fps from 12 shots across six scenes. It reused 11 prepared art assets, rendered local English speech and ambience, and kept captions in time. The local ComfyUI protocol fixture exercised the real queue and asset persistence without claiming live image inference. The latest verified render took about 95 seconds on Linux. Local Apple Silicon measurements, real generation and artistic sign-off remain open; see the V3 roadmap for capability-level limits.

### V3 feature follow-through
Implemented the bounded continuation, local pose/matte paths, frame comparison, optional character-relative layer anchors, split character voice settings and recorded phonetic timing described in the V3 roadmap. Live acceptance and Mac testing are deferred; this is not a release sign-off.

### V3 local character and speech follow-through
Versioned local landmark tracking, aligned procedural mouth artwork, landmark-based continuity diagnostics and optional multilingual local speech are implemented on the V3 branch. Device, model and artistic acceptance remains deferred.

## Image Generation V2 — 2026-12-03

Branch `feature/image-generation-v2`, base `add2992`, user-authorized PR target **main**. All 12 phases were implemented/tracked without intermediate implementation review. See [the phase-by-phase record and remaining acceptance gates](ROADMAP-IMAGE-GENERATION-V2.md). Existing medium-run changes were inspected and preserved through integration. Single agent; no dependency additions; Wander Studio untouched; four production stages and native HyperFrames retained.

Delivered: separate atmosphere/rendering preferences; validated SDXL-family registry and explicit style routing; deterministic compact prompt compilation/inspection; persistent approved reference versions and shared identities; accepted-frame continuity, seed policies and exact pose timing; capability-gated identity/style/pose/img2img/inpainting graphs; project quality presets/estimator; deterministic pixel inspection and correction/version controls; reference-first production action and scoped generation; persisted image attempts, targeted retries, cancel/duplicate prevention and complete restart continuation. Existing approved artwork is preserved. Custom/new checkpoint installs remain manual; the existing checksum-verified installer remains explicitly opt-in. No automatic model downloads or paid/inference requests were made.

Verification with Node v25.2.1 (`/opt/homebrew/opt/node@25/bin`):

- Final targeted run: **31 passed, 0 failed**, 3.964 seconds: `node --test tests/image-generation-v2.test.mjs tests/installer.test.mjs tests/sequences-v3.test.mjs tests/sequence-v3-follow-through.test.mjs`. This includes **15 new V2 tests** using in-process mock ComfyUI and real temporary SQLite/filesystem persistence, plus 16 existing targeted tests. Covers migration, prompt filtering/budgets, architecture/style routing, graph combinations, pixel checks, quality/seed dispatch, prerequisites/approval/version/identity sharing, accepted-frame conditioning, retries/cancellation, duplicate protection, four-image restart continuation, safe deletion and the Mara/Lola timing contract. No sockets, model weights or inference required for these tests.
- Final `npm run typecheck`: **passed**. Final `npm run build`: **passed**, 1,631 modules, 1.27 seconds; client JS 575.37 kB / 169.54 kB gzip. Vite reports the existing >500 kB chunk-size advisory. `git diff --check`: **passed**.
- Exactly one full `npm test` attempt: **70 passed, 44 failed**, 114 reported tests, 4.808 seconds. Every reported failure is `listen EPERM: operation not permitted 127.0.0.1`; Node also aborted one imagegen-assets worker with an internal async callback assertion after the socket failure, so that worker did not finish its remaining cases. The full suite is **not green**. Its socket-dependent assertions could not execute in this sandbox. Existing asset-batch expectations were subsequently updated for V2 style routing/project quality and explicit zero retries; those HTTP cases still require a socket-enabled rerun.
- [Mara/Lola benchmark](benchmarks/image-generation-v2/README.md): deterministic 30-second contract, 34 unique image requirements / 38 uses, 10.53% reuse, compilation **10.740 ms**. Peak benchmark-process RSS **108,658,688 bytes** includes synthetic raster preparation; it is not ComfyUI/MPS memory or an M1 checkpoint benchmark. All B01–B10 live generation/semantic quality ratings remain unverified.
- Native HyperFrames lint passed and the smoke composition compiled to **3 seconds / 72 frames / 720×1280**. Capture failed at its local file server with the same `listen EPERM`. **No new MP4 was produced**. There was no FFmpeg substitution. Browser/mobile visual acceptance is also blocked by the socket restriction.
- Actual text-provider requests: **0**. Actual image-inference requests: **0** (mock submissions only). Paid requests/model downloads: **0**. Live generation time, MPS memory, model-specific quality and human acceptance: **unavailable**, not zero. Optional interpolation is explicitly unavailable pending an evaluated backend; semantic inspection remains human/optional installed landmark review.

Modified implementation areas: Creative Studio UI/config schema/shared settings; imagegen registry/client/workflow/engine/installer/requirements/inspection; sequence planning/timing/production; server routes; Visuals UI/inspector/reference review; shared model types; targeted and HTTP fixture tests. Documentation: IMAGE-GENERATION.md, ROADMAP.md, ROADMAP-IMAGE-GENERATION-V2.md, this progress log; new benchmark plan/harness/procedure/results. Existing project/media files were not modified.

Commit blocker: `git add ROADMAP-IMAGE-GENERATION-V2.md` failed with `Unable to create .../.git/index.lock: Operation not permitted`. The sandbox grants Git metadata read-only access and offers no approval escalation. **No commit was created; there is no implementation commit SHA.** All changes remain in this checkout. A complete binary-capable patch (tracked changes plus new files) is saved at `/tmp/Wanderer-image-generation-v2.patch` for the parent to review/apply to the clean base if needed. Parent must commit, then handle push and PR to main. Nothing was pushed or merged.
