# Wanderer: automated sequence-based production V3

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
