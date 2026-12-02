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
