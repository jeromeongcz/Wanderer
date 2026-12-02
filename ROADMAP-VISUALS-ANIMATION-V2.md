# Visuals & Animation V2

Repository: Wanderer. The required Creative Studio V2 handoff is [PR #17](https://github.com/jeromeongcz/Wanderer/pull/17). The initial audit used Creative Studio’s verified PR tree; PR #17 has since landed on main. Visuals and Animation remain in stacked, unmerged pull requests. Do not publish a PR to a different base or merge without explicit approval.

## Baseline
Reuse the existing approved creative plan and stable scene mapping, requirement list, SDXL/Animagine ComfyUI queue, targeted cancel/reattach, native heavy-job lock, local procedural artwork, PNG matte, deduplicating library, current motion/audio and HyperFrames pipeline. Baseline requirements were name/scene based; there was no shot composition store or independent visual approval. Existing motion implementation is unchanged until the separate approval gate.

## Visuals on feature/visual-production-v2
- [x] V-01 Assets Needed and approved-plan handoff
- [ ] V-02 Reusable Asset Library
- [ ] V-03 Advanced ComfyUI generation and capability detection
- [ ] V-04 Non-destructive refinement
- [ ] V-05 Layered Scene Builder
- [ ] V-06 Visual Review and Approval

## Animation on feature/animation-v2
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

The Visuals-to-Animation approval gate was satisfied before work began on PR #19. Neither branch is authorized to merge into main.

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

## Animation V2 foundation (started after approval)

Branch `feature/animation-v2` builds on [Visuals PR #18](https://github.com/jeromeongcz/Wanderer/pull/18), not directly on main. This is the first working slice, not completion of A-01–A-06. The four top-level workflow stages stay unchanged.

| Item | Working in this slice | Remaining |
|---|---|---|
| A-01 | Per-shot tracks and clips, stable layer targets, drag placement, frame stepping, trim controls, split simple clips, position/rotation/scale/opacity/anchor/visibility keys, validated easing, per-subject entrances/exits, local presets and conversion of compatible plan actions | More advanced clip groups, cubic Bézier editing, curve tooling, bounded refinements and better trim handles |
| A-02 | Independent flat image layers and manual anchors; deterministic stylized flat motion | Pose/frame sequences, segmented hierarchies, rigs, facial animation, believable articulated walk/run, attachments and new lip sync |
| A-03 | Keyframed 2D camera pan/zoom/rotation, depth-based parallax, simultaneous seeded fog, rain, snow, embers, particles, glow and shake | Optical focus, true 3D, advanced effect controls and effect property keyframes |
| A-04 | Existing local narration/imports/ambience/effects/captions reused, scene-offset playback on shot previews and existing native audio mix/SRT paths | Multi-speaker/multitrack audio editing, waveform UI, caption editing, language extensions and live device timing checks |
| A-05 | Shared frame evaluator for browser and native output, scrub/play/loop, before-motion comparison, selected-layer solo, sampled motion inspector and approved-scene draft render in the existing queue | Rendered optical-flow analysis, caching per edited shot as separate export jobs, and additional correction/analysis views |
| A-06 | Server approval tied to current artwork, motion and audio versions; stale outputs blocked; scene routing and native export accept current approval without flattening | Approve-all, deeper audio/caption checks and the full acceptance sweep |
| VA-02/03/04/05/06/07/08 | Stable visual-layer references, old-project fallback, motion/effect history and restore, existing render queue, reduced-resolution canvas, local-only controls, simulated and real verification | Full milestone integration and Mac-specific QA |

### Evidence
- 82 automated tests, TypeScript, production build and Chromium browser checks, including 390px layout, artwork-to-keyframe handoff, visible changed canvas frames, shot approval and existing workspace regression.
- Actual HyperFrames export: 3 seconds, 1280×720, 24 fps / 72 frames, two independently animated foreground layers, 2D camera push and deterministic embers. The 16 GB M1 Mac mini was not used or benchmarked. The clip has no audio; it is evidence of visible layering and timing, not natural human animation. No model or image generation service was called.
- Legacy clips and existing motion/audio data remain usable. The scene runtime still describes these additions as 2D, not 3D. A legacy composition trim/duration override is not silently applied to V2 keyframes; restore matching durations before exporting. No merge is authorized.

## Animation V2 follow-up: layered characters, lip sync, captions
- **A-02:** prepared 2D parts can follow parent pivots and still keep independent keyframes; child translation, scale, rotation, opacity and visibility inherit down the chain. Stable layer references and compatible identity/kind validation prevent accidental cycles or duplicate visible pose sources. At the playhead, replace the active image with a prepared hidden pose/expression image. An optional mouth layer can switch among closed, open and rounded images using the existing Flite voice’s actual phoneme timing. The same evaluator is used by interactive preview and native HyperFrames. No anatomy inference, mesh deformation, inverse kinematics or recording-to-phoneme inference is provided.
- **A-04/A-05/A-06:** manually edit voice-relative caption cues in Voice & Audio. Edits preserve voice bytes and apply to the preview and native SRT/embedded subtitle path. The server checks cue timing, overlap and voice revisions. Audio replacement, detachment and caption edits now version scene sound so affected approvals and previews are refreshed. A configured lip-sync layer cannot be approved without a voice track with phonemes.
- **Evidence:** 84 automated tests, TypeScript, production build, desktop/390px Visuals/Animation browser workflow (including pose and caption controls), and legacy browser regression. A native 3-second HyperFrames render (1280×720, 24 fps, 72 frames, approximately 9 s render time) includes attached 2D layers, a hidden pose variant, a stylized sprite mouth, local Flite narration and an edited SRT cue. No LLM, external image generation or paid calls.
- **Still open:** hardware-specific live ComfyUI/IP-Adapter and memory checks on the M1, additional generation and neural refinement workflows, advanced rigging, multitrack/waveform audio, multiple timed speakers, and outstanding advanced timeline/editor and acceptance items. No unchecked roadmap item is being represented as fully complete by this slice.

## Camera, effect envelopes, and render asset budget
- **A-03:** six editable 2D camera presets (static, pan right, tilt up, push in, pull back, drift). Applying a preset creates a camera clip or explicitly replaces only the chosen clip’s keyframes, with Undo. No optical focus or real 3D camera movement.
- **A-03/VA-05:** effects accept bounded strength and opacity keyframes with the same easing set as motion; unsupported, duplicate and out-of-range values are rejected server-side. Shake supports strength only. Particle positions stay seeded while the envelope changes density. Native staging and interactive preview both skip hidden, unused artwork but keep referenced pose and mouth variants.
- **Evidence:** 85 automated tests, TypeScript, production build and Chromium integration. Native HyperFrames technical sample decoded at 1280×720 with 72 frames, local audio and one SRT cue; wall time approximately 9 s. The sample uses a timed embers envelope. No live AI calls and no claims about Mac mini generation performance.

## Non-destructive audio timing and waveforms
- **A-04:** the existing narration/dialogue, music/ambience and effects slots can be trimmed and muted independently; music and effects can start later on the scene timeline. Source files are unchanged. The voice trim and offset use a shared source clock for browser playback, prepared-mouth poses, ambience ducking, and embedded/SRT captions. Imported lengths are checked during native staging before rendering. Optional local waveforms show the selected trim range and only decode on request (up to 8 MB and 120 seconds).
- **Evidence:** 86 automated tests, typecheck, production build, and 390 px Chromium trim/waveform/approval workflow. Native 3-second HyperFrames sample renders trimmed local speech, 72 frames and a correctly remapped subtitle (0.500–1.350 s). No external providers or AI/image quota were used.
- **Not done:** multiple simultaneous clips per slot, independent speakers, fades, looping, normalizing, and audio device/M1 QA. This is an extension of the existing mixer, not a replacement multitrack editor.

## Imported dialogue clips
- **A-04:** Voice & Audio supports up to 16 timed dialogue clips per scene from up to 24 local WAV/MP3 recordings, using the existing upload Jobs, with speaker labels, optional captions, trims and per-clip gain. Dialogue uses a separate non-overlapping lane and does not replace narration. If both lanes are present they share the voice gain. Preview and native export use the same source timing; approval and export reject clips beyond the scene. Imports by themselves do not invalidate approvals, while saved dialogue edits do. Original recordings are retained when a clip is removed.
- **Evidence:** typecheck, 86 automated tests, production build, legacy browser workflow, and 390 px browser import/edit/approval check. A five-second native HyperFrames H.264/AAC sample contains existing narration followed by two independently timed audio clips with speaker-labeled SRT captions. Both test recordings were made using the same local Flite voice; this verifies editing/mixing and caption timing, not separate voice synthesis or character performance. No external provider calls.
- **Still open:** overlapping dialogue lanes, multiple generated voices, speaker libraries, automatic phoneme timing for imported dialogue, dialogue-specific lip sync/ducking and remaining Animation/Visuals acceptance checks.

## Offline dialogue voices and speaker-linked mouth sprites
- **A-02/A-04:** Voice & Audio detects installed Flite SLT/RMS English libraries, synthesizes only the selected voice through local Jobs, and reuses the same line/voice recording without replacing narration. No voice fallback or network calls. Generated dialogue can seed a caption and retain its original phoneme timings. A shot may bind one prepared mouth layer to local narration or to a named generated dialogue speaker. Trim and placement are respected, other speakers do not drive that mouth, and missing timing blocks approval.
- **Evidence:** 87 automated tests, typecheck, production build, Chromium generation/audition/approval at 390 px, and a five-second native HyperFrames export with real SLT and RMS speech, three SRT cues, and a prepared sprite mouth following the RMS clip. Identical text emitted different WAV bytes for the two voices. No external provider calls or Mac hardware check.
- **Still open:** phoneme alignment for imported recordings, more than one linked mouth per shot, additional languages/voices and production rigging. The two voices are optional local English Flite voices, not voice cloning or an online premium service.

## Separate speaker mouths in the same shot
- **A-02/A-04:** Character Animation supports up to 16 independent prepared mouth bindings in a shot. Select each character’s closed-mouth layer, its hidden open/optional rounded artwork, and its generated speaker or local narration. Preview and export use the same scene/source clock. Existing one-mouth documents are still read and can be edited without discarding their original binding.
- **Evidence:** 88 automated tests, typecheck, production build, and a 390 px editor test that sets and persists two independent bindings. A real five-second 720p HyperFrames export has two offline-generated voices and two characters in one shot. Actual exported frames were inspected at both lines and in the pauses: each mouth opened only for its assigned speaker. No provider calls.
- **Still open:** phoneme timing for imported recordings, advanced rigging, and live Mac hardware and ComfyUI validation. This is prepared 2D mouth artwork, not automatic character rigging.

## Imported dialogue: local mouth movement
- **A-02/A-04/VA-03:** In Voice & Audio → Dialogue clips, select an imported WAV or MP3 and choose **Analyze mouth movement**. The existing Jobs queue runs bounded, cancellable local FFmpeg analysis once per recording. Place the clip, then select its speaker in Character Animation → Prepared mouth lip sync. Previously imported clips work without reimporting. The original audio and captions stay unchanged, and analyzing unused material does not stale an approved shot.
- **Evidence:** 89 automated tests, typecheck, production build and 390 px Chromium editing/approval with local WAV analysis. A five-second native HyperFrames export (1280×720, 24 fps, H.264/AAC, three SRT cues, 11.71 s on Linux) pairs a trimmed imported MP3 with separately generated dialogue. Full decode passed, with each prepared mouth moving for its own speaker and both closed after the lines. No LLM or external provider calls.
- **Limit:** this is volume-driven open/closed motion for clean, single-speaker recordings. Music/noise can trigger it; it does not recognize words or generate phoneme-specific shapes. Generated dialogue retains its phoneme timing. Imported phoneme alignment, advanced character rigs and real M1 acceptance remain open.

## Layered walk preset
- **A-02:** Character Animation → **Layered walk preset** applies a coordinated in-place gait to a prepared body, two leg layers and optional arms. Set pivots in Scene Builder and choose the layers, pace and stride strength. Wanderer links unparented limbs, keeps compatible attachments and writes editable timeline keyframes in a single Undo step. It refuses to overwrite existing motion, change an incompatible parent or use the same layer twice.
- **Evidence:** 90 automated tests, TypeScript, Vite build and a 390 px Chromium test applying and saving the preset. A five-second native 720p/24 fps HyperFrames export completed in 12.42 s on Linux and fully decoded. Actual frames show opposite leg swings; existing character-specific dialogue continued to work. No provider or image-generation requests.
- **Limits:** in-place 2D motion for prepared layers only, not automated segmentation, foot locking, knee articulation, mesh deformation or IK. Pace snaps to whole cycles over the shot to avoid a jump when looped.

## Target-based two-joint rigs and offline imported dialogue cues
- **A-02:** Character Animation → **Two-joint rig** uses prepared upper limb, lower limb, and hand or foot layers. In Scene Builder position their artwork pivots at the joints, then link the child-to-parent chain in Character Animation. Choose the hand or foot as the chain tip; set a bend side and keyframe canvas-space X/Y targets by scrubbing. Preview and HyperFrames evaluate the same two-bone inverse-kinematics solver at each frame. It preserves segment lengths, clamps unreachable positions, supports up to six independent limbs, and refuses to override existing motion tracks on those joints. The rig can move with an animated parent, while the tip targets stay in scene coordinates before camera transforms.
- **A-02/A-04:** Voice & Audio → **Dialogue clips** → choose an imported WAV or MP3 and select **Analyze speech sounds**. This explicit local job uses Rhubarb's phonetic recognizer, then maps its speech-sound cues to closed, open, and optionally rounded prepared mouth images. It respects trims and cue placement. The original audio and captions stay unchanged. Changing an assigned source from volume timing to phonetic timing requires reapproving affected shots. A missing tool never silently runs volume analysis; that existing option is still separate.
- **Setup:** Install [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync/releases) separately on the Wanderer server. Put its executable (with its bundled resources intact) on PATH, or set `WANDERER_RHUBARB_PATH` to its absolute path before starting Wanderer. FFmpeg prepares a local temporary mono WAV. The job supports clean single-speaker recordings up to 120 seconds, runs one recognizer worker, and does not upload audio or download a model. Generated Flite speech retains its own timing.
- **Limits:** no automatic rigging/segmentation, mesh deformation, multi-joint full-body solver, transcript alignment or language-specific accuracy guarantee. Recognition and prepared artwork quality affect the result. macOS/M1 is not verified for this change; ComfyUI was out of scope.
- **Verified:** 92 automated tests, typecheck, production build and the 390 px browser workflow. A five-second 720p/24 fps native HyperFrames export with a moving target-driven arm and a real Rhubarb 1.14.0 analysis of a trimmed imported MP3 fully decoded on Linux. The extracted cues included speech closures, open and rounded poses; the existing walking character and separate generated voice also remained active. No LLM or external provider requests.
