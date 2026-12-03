# Wanderer — Comprehensive Stabilization and Production Quality Roadmap

## Repository and execution configuration

- Repository: `jeromeongcz/Wanderer`
- Base branch: latest `main`
- Implementation branch: `fix/image-generation-v2-stability`
- Reference commit: `faab2caa6e577a29da4ab97a0b40f04160064b13`
- Reference implementation: PR #23 — Image Generation V2
- Roadmap: `ROADMAP-STABILITY-V2.md`
- Preferred coding agent: Codex
- Preferred model: Sol 6.1
- Reasoning: Medium

I authorize implementation of all phases and milestones without requiring intermediate approval. Proceed automatically to the next milestone after completing each one.

Do not merge into main without my explicit authorization.

## Primary objective

Make Wanderer a reliable, automated cinematic video production application capable of producing visually consistent characters, environments, scenes and animations from a comprehensive creative plan.

The intended user experience remains:

1. Generate a Creative Plan.
2. Generate production assets.
3. Automatically assemble animation and composition.
4. Review and export the final video.

Do not introduce unnecessary manual operations or redesign the entire application.

Retain the existing four-stage workflow:

- Creative Studio
- Visuals & Animation
- Compose & Refine
- Export & Publish

---

## Phase 0 — Repository audit and preparation

- [ ] Fetch and inspect the latest main branch.
- [ ] Review PR #23 and subsequent changes.
- [ ] Read all relevant roadmap, architecture and progress documents.
- [ ] Verify each reported code review finding against the current implementation.
- [ ] Identify findings that have already been resolved.
- [ ] Create the implementation branch.
- [ ] Create `ROADMAP-STABILITY-V2.md`.
- [ ] Record baseline functionality and existing test coverage.
- [ ] Preserve all existing functionality and user data.

Do not blindly implement reported fixes without verifying the underlying defect.

---

## Phase 1 — Creative Studio and production settings

### CS-01 — Rendering style migration

Fix ambiguous legacy visual style migration.

- Separate visual atmosphere from rendering technique.
- Preserve existing explicit rendering preferences.
- Detect ambiguous legacy configurations such as Dark Folklore.
- Inspect existing approved art direction for explicit rendering intent.
- Require confirmation when rendering intent cannot be determined reliably.
- Never silently convert a photorealistic project into an illustrated project.
- Preserve previous assets and creative plans.

### CS-02 — Settings synchronization

Ensure Creative Studio settings affect the actual production pipeline.

Verify the relationship between:

- Genre.
- Visual theme.
- Rendering style.
- Production quality.
- Checkpoint selection.
- Character consistency.
- Environment consistency.
- Frame continuity.
- Reference generation.
- Pose guidance.
- Seed management.
- Inspection preferences.
- Maximum retries.

The effective settings used during generation must be visible.

### CS-03 — Comprehensive production validation

Before approving a Creative Plan, validate:

- Scene duration.
- Shot duration.
- Sequence duration.
- Keyframe timestamps.
- Required frame counts.
- Character identities.
- Environment identities.
- Audio requirements.
- Background coverage.
- Supported animation methods.
- Required production capabilities.

Invalid production plans must not be approved and then fail when opening Visuals & Animation.

### CS-04 — Script synchronization

Synchronize narration and dialogue across:

- Scene scripts.
- Shot-level scripts.
- Dialogue sequences.
- Narration sequences.
- Audio generation.
- Captions.

Define a canonical source for spoken content.

When script content changes, update dependent production data or clearly mark it outdated. Prevent old dialogue from appearing in the final video.

### CS-05 — Creative editor functionality

Fix and test:

- Add, duplicate, remove and reorder scenes.
- Add, duplicate, split, remove and reorder shots.
- Add, duplicate and split sequences.
- Duration adjustments.
- Keyframe timing.
- Undo and redo.
- Draft restoration.
- Save and regenerate.
- Unlock and approve.

Replace uncontrolled pose inputs with correctly synchronized editor state.

---

## Phase 2 — Prompt compiler improvements

### PC-01 — Asset-aware prompt compilation

Improve the existing deterministic prompt compiler.

Compile different prompts for:

- Character references.
- Character poses.
- Character expressions.
- Backgrounds.
- Environments.
- Objects.
- Foreground layers.
- Midground layers.
- Face and mouth artwork.

Each prompt must contain only information relevant to that specific image.

### PC-02 — Prompt information prioritization

Prioritize essential image information:

1. Rendering style.
2. Subject identity.
3. Current pose or expression.
4. Clothing and physical appearance.
5. Composition and framing.
6. Lighting.
7. Environment.
8. Additional atmosphere.

Avoid blindly truncating critical information because of a word budget.

Use checkpoint-appropriate token budgeting where feasible.

### PC-03 — Negative prompt correction

Fix the removal of useful style exclusions from negative prompts.

Photorealistic projects should discourage:

- Anime.
- Manga.
- Comic panels.
- Cartoon rendering.
- Character sheets.
- Expression sheets.
- Collages.
- Duplicate subjects.
- Unnatural anatomy.
- Generated lettering.
- Watermarks.

Apply these constraints only when appropriate to the selected rendering style.

### PC-04 — Frame-specific prompt generation

For consecutive frames:

- Retain the same physical identity.
- Retain clothing and hairstyle.
- Retain lighting and camera perspective where appropriate.
- Describe only the intended visual change.
- Remove contradictory expressions and unrelated character descriptions.
- Remove animation timestamps, export instructions and publishing instructions from image-conditioning text.

### PC-05 — Prompt inspector

Improve and test the existing prompt inspector.

Display the actual:

- Positive and negative prompts.
- Checkpoint.
- Generation method.
- Reference images.
- Source frame.
- Seed.
- Resolution.
- Sampling steps.
- CFG.
- Denoise strength.
- Compatibility warnings.

Ensure displayed settings accurately match the request submitted to ComfyUI.

Do not use additional AI inference to compile individual prompts.

---

## Phase 3 — Checkpoint management and routing

### MD-01 — Style-aware checkpoint selection

Review and improve checkpoint routing for:

- SDXL Base.
- Animagine XL.
- Juggernaut XL.
- RealVisXL.
- DreamShaper XL.
- Compatible custom SDXL checkpoints.

Never automatically select an incompatible anime checkpoint for a photorealistic project.

Respect valid user overrides and explain fallback decisions.

### MD-02 — Effective model configuration

Clearly distinguish:

- Global checkpoint preferences.
- Project checkpoint overrides.
- Asset checkpoint overrides.
- Individual frame overrides.
- Automatically selected compatible checkpoints.

Ensure saved preferences affect actual generation.

### MD-03 — Safe model installation

Fix model installation concurrency.

- Acquire a reservation before asynchronous filesystem operations.
- Prevent concurrent conflicting installation requests.
- Handle partial filesystem writes.
- Verify the checksum of the actual stored file.
- Prevent accidental overwriting.
- Clean up incomplete downloads.
- Recover safely from interruption.
- Verify cancellation behavior.
- Protect against installation, deletion and generation conflicts.

### MD-04 — Model management interface

Test every model management control:

- Discover checkpoints.
- Refresh installed models.
- Install.
- Cancel download.
- Delete.
- Compatibility checks.
- Custom checkpoint style declarations.
- Disk-space information.
- Model progress indicators.

Do not automatically download large checkpoints.

---

## Phase 4 — Character and environment consistency

### REF-01 — Mandatory reference prerequisites

When consistency is enabled, require compatible approved references before generating dependent artwork.

Apply this consistently across:

- Generate Production Assets.
- Generate Missing Frames.
- Generate Scene.
- Generate Shot.
- Generate Sequence.
- Generate Frame.
- Regenerate Frame.

Allow explicit user-authorized bypass where appropriate, but never silently bypass enabled consistency requirements.

### REF-02 — Reference identity revision

Implement identity revision fingerprints.

Track changes to:

- Face and physical appearance.
- Hair.
- Clothing.
- Accessories.
- Body proportions.
- Environment architecture.
- Important object appearance.

When identity specifications change, mark dependent references and artwork as potentially outdated.

Preserve older approved assets in history.

### REF-03 — Shared physical identities

Improve shared identity support.

Characters with deliberately identical appearances must reuse the same physical reference while maintaining independent:

- Positions.
- Expressions.
- Behaviors.
- Lighting.
- Animation sequences.

Example: Lola Ising and her supernatural duplicate.

### REF-04 — Reference generation quality

Improve reference prompts so they include essential physical characteristics, environment specifications and framing.

Support appropriate reference variants without unintentionally generating collages or expression sheets.

### REF-05 — Conditioning integration

Review the existing IP-Adapter integration.

Verify:

- Approved reference selection.
- Reference compatibility.
- Reference weighting.
- Multiple supported conditioning inputs.
- Environment consistency.
- Reference version selection.
- Clear missing-dependency warnings.

Never silently disable required conditioning.

---

## Phase 5 — Dependency-aware batch generation

This phase is a critical priority.

### BG-01 — Sequential frame dependencies

The current batch generation determines previous approved frames before starting the batch. Newly generated frames therefore cannot automatically condition later frames within the same job.

Implement dependency-aware execution.

Example:

Approved character reference → Frame 1 → Frame 2 → Frame 3 → Frame 4.

Each compatible subsequent frame should be able to use the preceding technically valid candidate as a provisional conditioning source.

### BG-02 — Generation strategy

Automatically select an appropriate generation method:

| Situation | Method |
|---|---|
| First character reference | Text-to-image |
| Character in a new shot | Reference-to-image |
| Small pose change | Image-to-image |
| Facial expression change | Expression-guided generation |
| Major body movement | Pose-guided generation |
| Localized correction | Inpainting |
| Unchanged environment | Static asset reuse |
| Camera movement | Procedural animation |

Do not force previous-frame conditioning when the shot changes significantly.

### BG-03 — Dependency failure handling

If an earlier frame fails:

- Preserve completed frames.
- Retry the specific failed frame.
- Pause dependent frames when their required source is unavailable.
- Avoid generating unrelated replacement images automatically.
- Allow targeted recovery without regenerating the entire sequence.

### BG-04 — Provisional and approved candidates

Distinguish provisional production candidates from user-approved artwork.

Automatically generated dependencies must not imply automatic user approval.

Allow the user to review, replace or reject individual candidates.

### BG-05 — Cross-shot continuity

Maintain character identity and relevant object states across shots and scenes.

Preserve reusable backgrounds and environments where appropriate.

Support changes in camera angle and framing without unnecessarily altering the character's appearance.

---

## Phase 6 — Seed management and regeneration

### SG-01 — Predictable seed controls

Support:

- Automatic seeds.
- Sequence-level seed strategies.
- Manual seeds.
- Reuse previous seed.
- Generate with a new seed.

### SG-02 — Meaningful regeneration

Distinguish reproducible regeneration from generating an alternative candidate.

Do not repeatedly generate the same unwanted image using unchanged parameters unless the user explicitly requests reproducibility.

### SG-03 — Intelligent retries

Distinguish:

- Transient execution failure.
- Invalid image output.
- Missing dependency.
- Incompatible model.
- Quality rejection.

Retry only when appropriate.

Do not repeatedly retry permanent configuration errors.

Persist all generation settings and retry history.

---

## Phase 7 — Artwork quality inspection

### QC-01 — Technical checks

Retain and improve existing checks for:

- Image integrity.
- Dimensions.
- Transparency.
- Empty subject layers.
- Duplicate frames.
- Excessive unintended differences.

### QC-02 — Semantic quality inspection

Investigate lightweight, local-first methods for identifying:

- Missing expected characters.
- Unexpected extra subjects.
- Comic panels and unwanted grids.
- Incorrect rendering style.
- Character appearance drift.
- Clothing inconsistency.
- Major pose inconsistency.

Use deterministic checks where possible and optional local vision capabilities when necessary.

Do not present heuristic results as guaranteed semantic accuracy.

### QC-03 — Quality review interface

Show:

- Technical failures.
- Visual consistency warnings.
- Reference compatibility.
- Generation parameters.
- Comparison with previous frames.
- Comparison with approved references.
- Recommended corrections.

### QC-04 — Targeted corrections

Support and verify:

- Regenerate with new seed.
- Regenerate using existing seed.
- Edit prompt.
- Change checkpoint.
- Change reference.
- Adjust source frame.
- Adjust pose guide.
- Inpaint a selected region.
- Restore older artwork.

Never silently discard approved assets.

### QC-05 — Complete version history

Remove the current limitation that makes older candidates inaccessible after eight recent generations.

Implement pagination or lazy loading.

Ensure the currently approved version is always visible regardless of its age.

---

## Phase 8 — Animation and audio corrections

### AN-01 — Character voice selection

Fix the missing `voice` property in `audioRows()` and verify the complete synthesis pipeline.

The selected voice must be passed to the actual speech synthesis function.

Test that changing voice selection produces the requested voice parameters.

### AN-02 — Audio synchronization

Ensure:

- Script changes invalidate outdated audio.
- Voice changes invalidate affected audio.
- Timing adjustments remain synchronized.
- Imported recordings retain correct associations.
- Captions reflect actual spoken content.
- Audio regeneration preserves previous versions.

### AN-03 — Keyframe playback

Preserve exact Creative Studio timing.

Do not evenly distribute frames when explicit keyframe timestamps are provided.

Verify speed, looping, hold behavior and sequence timing.

### AN-04 — Preview reliability

Remove the fixed 64-image project preview limitation through memory-efficient design.

Implement:

- Progressive shot loading.
- Bounded image caching.
- Lazy image decoding.
- Cache eviction.
- Predictable memory usage.
- Smooth playback across shots.

### AN-05 — Audio playback errors

Do not silently ignore browser audio playback failures.

Display clear feedback and provide recovery controls.

Test playback, pause, replay, seeking and synchronization.

### AN-06 — Frame interpolation

Evaluate lightweight local frame interpolation suitable for Apple Silicon with 16 GB RAM.

Implement only if quality and resource consumption are acceptable.

Otherwise, provide an explicit unsupported capability status and retain the existing playback approach.

Do not claim smooth interpolation if it is unavailable.

---

## Phase 9 — Workflow navigation and approval integrity

### WF-01 — Navigation gates

Correct frontend and backend workflow navigation.

When a prerequisite becomes invalid:

- Mark the affected downstream stage outdated.
- Prevent invalid approval and export.
- Explain the missing requirement.
- Preserve existing production assets.
- Allow safe review of historical work.

Previously opened stages must not bypass current validation.

### WF-02 — Shot approval controls

Correct the enabled and disabled conditions for shot approval buttons.

Ensure frontend behavior agrees with backend scope rules.

Clearly distinguish:

- Approve selected shot.
- Approve selected scene.
- Approve all ready shots.

### WF-03 — Approval invalidation

Invalidate only affected approvals when:

- Character references change.
- Artwork versions change.
- Script changes.
- Audio changes.
- Timing changes.
- Motion changes.
- Composition changes.

Do not invalidate unrelated approved work unnecessarily.

### WF-04 — Export integrity

Verify that exported videos correspond to the currently approved composition.

Historical renders should remain playable but be clearly identified as outdated when production inputs change.

---

## Phase 10 — Job reliability and recovery

### JOB-01 — Correct retry routing

Replace incorrect generic retry behavior.

Failed generation, preparation, landmark analysis and audio jobs must retry their original operation rather than open a file-import picker.

Use persisted job inputs and explicit job types.

### JOB-02 — Dependency-aware job management

Integrate reference and frame dependencies into the existing queue.

Support:

- Accurate queued and running states.
- Dependency waiting.
- Partial completion.
- Failed dependency.
- Targeted retry.
- Cancellation.
- Restart recovery.

### JOB-03 — Progress indicators

Every asynchronous operation must display accurate progress or an indeterminate loading state.

Show relevant information:

- Current operation.
- Current model.
- Current asset.
- Current frame.
- Completed and remaining work.
- Elapsed time.
- Measured estimates when available.
- Failure details.

Do not invent progress percentages.

### JOB-04 — Error isolation

Ensure malformed plans, unavailable models and individual project failures cannot break the global application state endpoint or unrelated projects.

### JOB-05 — Resource management

Retain one heavy media job at a time.

Optimize checkpoint loading, image decoding, asset caching, temporary file cleanup and database access.

Prevent duplicate requests and resource leaks.

---

## Phase 11 — Comprehensive button and UI functionality audit

Inspect every interactive control in the application.

Do not consider a button functional merely because it has an `onClick` handler.

For each control, verify:

1. The intended operation is triggered.
2. The correct API endpoint is called.
3. The correct parameters are submitted.
4. The backend validates the request.
5. The resulting data is persisted correctly.
6. The interface refreshes correctly.
7. Enabled and disabled states are correct.
8. Errors are displayed clearly.
9. Progress is visible.
10. Repeated clicks do not create duplicate operations.

### Workspaces to cover

- Home and Projects.
- Create Video.
- Creative Studio.
- Research & Ideas.
- Script Writing.
- Scene & Shot Planning.
- Visual Identity.
- Review & Approval.
- References.
- Generate Artwork.
- Prepare Assets.
- Review Artwork.
- Generate Motion.
- Scene Preview.
- Audio controls.
- Compose & Refine.
- Export & Publish.
- Asset Library.
- Series.
- AI Providers.
- Per-process AI settings.
- Image Generation settings.
- Appearance settings.
- Notifications.
- Jobs.
- Model management.

Test desktop and mobile layouts, especially mobile approval, selection, playback, dialogs and navigation.

---

## Phase 12 — Compose & Refine improvements

Retain automatic composition as the primary workflow.

Add practical editing capabilities to the sequence-based composition workspace without requiring manual editing for every video.

Implement or improve:

- Editable multitrack timeline.
- Shot rearrangement.
- Layer visibility.
- Clip timing.
- Audio track adjustments.
- Trimming where supported.
- Drag-and-drop where appropriate.
- Play and pause.
- Timeline seeking.
- Undo and redo.
- Reset to automatic composition.

All composition edits must be reflected in the preview and final HyperFrames export.

Do not introduce a separate mandatory workflow stage.

---

## Phase 13 — Testing and continuous integration

### Automated verification

- Add targeted regression tests for every confirmed defect.
- Expand sequence-production integration tests.
- Add real browser interaction tests for the new V2 interface.
- Test persistence and restart recovery.
- Test invalid and conflicting requests.
- Test model compatibility and routing.
- Test image conditioning graph construction.
- Test approval invalidation.
- Test targeted retry and cancellation.
- Test script and audio synchronization.
- Test mobile viewport behavior.

Use mocked AI providers and ComfyUI for routine automated testing.

Run:

- TypeScript type checking.
- Production build.
- Targeted regression tests.
- Browser tests.
- Full automated suite at final integration.

Ensure GitHub Actions CI passes.

Do not repeatedly run expensive full test suites after every small change. Use targeted tests during development.

---

## Phase 14 — Cinematic production acceptance benchmarks

Use the Mara and Lola Ising Philippine horror story as the primary benchmark.

### B01 — Character reference

Generate a photorealistic Mara reference.

Verify physical appearance, clothing, proportions and framing.

### B02 — Secondary character reference

Generate Lola Ising with realistic age, face, hairstyle, clothing and accessories.

### B03 — Environment consistency

Generate a grounded Philippine bamboo house with consistent architecture, lighting and spatial arrangement.

### B04 — Subtle character movement

Generate Mara:

- 0 seconds: looking down at her phone.
- 1.5 seconds: lifting her eyes.
- 3.5 seconds: turning toward the window and lowering her phone.

Verify continuity between frames.

### B05 — Facial reaction

Generate Lola Ising reacting to a sound above the rafters.

### B06 — Walking sequence

Generate a consistent character walking sequence with believable movement.

### B07 — Camera continuity

Test a wide shot transitioning into a close-up while retaining character identity.

### B08 — Dialogue

Verify voice selection, audio timing, captions and mouth movement.

### B09 — Shared identity

Test Lola Ising and her supernatural duplicate using the same physical identity.

### B10 — Complete cinematic film

Produce a complete 30-second vertical horror video through the four-stage workflow.

Record:

- Exact checkpoint.
- Generation parameters.
- Image count.
- Reference reuse.
- Generation time.
- Memory consumption.
- Retry count.
- Technical inspection results.
- Human-review requirements.
- Final video integrity.

Do not falsely report live benchmarks as passed when only mock or fixture tests were executed.

If access to my Mac mini or ComfyUI is unavailable, finish all implementable work and provide exact local verification instructions. Clearly mark remaining hardware-dependent acceptance gates.

---

## Development constraints

- Local-first and free-first.
- No mandatory paid APIs.
- No mandatory external image-generation API.
- Optimize for Apple Silicon M1 with 16 GB RAM.
- Retain Codex, Claude Code and OpenRouter Free.
- Retain native HyperFrames.
- No mandatory SVG generation.
- No unnecessary dependencies.
- Minimize AI token consumption.
- Preserve existing projects and approved assets.
- Maintain backward compatibility.
- Do not automatically download large models.
- Do not perform destructive database migrations.
- Do not overwrite uncommitted local changes.
- Do not use force-push.
- Do not merge into main without authorization.

## Execution strategy

Implement all phases incrementally.

For each phase:

1. Verify the existing implementation.
2. Implement confirmed missing functionality or fixes.
3. Run relevant targeted tests.
4. Fix discovered regressions.
5. Update the roadmap and `PROGRESS.md`.
6. Commit changes with a descriptive message.
7. Proceed automatically to the next phase.

Do not stop after completing only the easiest fixes.

If a task is genuinely blocked by unavailable hardware, models or permissions, document the blocker and proceed with all other independent tasks.

## Final delivery requirements

At completion, provide:

- Implementation branch.
- Pull request targeting main.
- Completed milestones.
- Outstanding milestones.
- Confirmed bugs fixed.
- Previously reported findings determined to be invalid or already resolved.
- Files modified.
- Database migrations.
- Test results.
- Browser verification results.
- CI status.
- Live benchmark results.
- Outstanding hardware-dependent verification.
- Known limitations.
- Instructions for updating and testing the local installation.

Do not mark the implementation fully production-ready until the required acceptance criteria have actually been satisfied.

Begin implementation and proceed through all phases without waiting for additional approval.

## Implementation evidence

Baseline: `faab2caa6e577a29da4ab97a0b40f04160064b13` (merged PR #23; current `main` at start). This branch does not include any uncommitted changes from the user's Mac. No conflict markers were found in the tracked application at this baseline. Existing tests cover mock image generation and sequence production, and the existing CI includes typecheck, build, unit tests and browser tests. The old Mara benchmark is not evidence for live acceptance of this branch.

### Confirmed initial findings

- AN-01: `audioRows()` selects the stored voice and uses it for the audio key, but omits it on the returned row; synthesis therefore never receives the requested voice.
- AN-05: the sequence preview drops browser playback rejections.
- AN-04: the current preview rejects projects with more than 64 distinct images.
- MD-03: model installation reserves its slot only after asynchronous checks. The streaming checksum alone does not verify the stored file.

Unverified requirements remain open. Do not interpret this initial audit as completion of all Phase 0 checks.

### First stabilization pass (in progress)

- Added a shared pre-approval check for frame timing and legacy-style confirmation on new generation; previously saved and approved assets are preserved.
- Photographic negative prompts retain style exclusions. Existing frame keys remain accepted as aliases.
- Model installation claims its slot before asynchronous preflight, shares the media lock, reads the checksum from disk, and publishes without replacing an existing file.
- The image queue can condition supported consecutive frames on preceding candidates, including after partial generation; it does not approve those candidates. A failed upstream frame stops its dependents.
- Fixed voice selection propagation, Flite trailing-silence handling, preview buffering and playback feedback, and stale workflow navigation controls.
- Do not mark any phase complete based on this pass. Browser, queue and compatibility verification and remaining implementation are in progress.

### Second stabilization pass (in progress)

- Explicitly enabled consistency now blocks direct sequence generation until an approved identity reference is available. A one-frame bypass is explicit and recorded. Global art references remain separate from identity conditioning.
- Artwork history is paged. An approved candidate is still visible after it leaves the newest eight, and an older version can be prepared and approved without re-generation.
- Generating an alternative uses a new seed by default; reusing a seed is available deliberately. Inspector shows the resolved sampler and scheduler.
- New preparation, timed audio and landmark jobs save their operation and plan version for retry. Older unknown jobs no longer offer a generic upload retry. The new tables for saved sequence requests and import-job markers are additive.
- Linux builds and the existing browser suite have passed; see the pull request for the latest exact run results. The existing suite is not an exhaustive audit of every button or a live production benchmark.

Remaining work includes identity-revision tracking, complete script-to-audio synchronization and version review, generation-job retry routing, the full button audit, sequence-based multitrack composition, and live cinematic acceptance. Do not mark any remaining verification complete from mock results.

### Identity revision tracking (REF-02)

The selected reference records the physical identity it was reviewed against. Appearance and reference-prompt changes flag the reference and dependent frames; shared identities follow their owner's reference. Unrelated frames and saved images are retained. Existing selected references are grandfathered against the appearance at upgrade. An older reference can be reapproved after explicit review. Live character-consistency quality is not established by the automated regression.

### Saved image jobs (JOB-01)

Jobs now offers **Retry unfinished images** for newly tracked failed, interrupted, cancelled or partial image jobs. It keeps successful candidates, repeats the saved prompts and seeds for unfinished tasks, and refuses to reroute when the saved plan, references or local model recipe changed. Legacy jobs without the saved signature still require a targeted retry from the production workspace. Reference changes also invalidate the cached approval check without requiring a Creative Plan edit.

### Audio and sequence composition

Clear scene-script edits now update already-linked timed speech; ambiguous narration splits require a manual timing edit instead of silently rendering the old line. Recording history allows playback and restoration of compatible versions. Independent cues in legacy plans are not automatically reassigned.

Compose & Refine now supports shot reorder, non-destructive trims, layer visibility, audio gain, undo/redo and reset. Saved edits affect preview and full export and require fresh composition approval. Scene exports keep the original approved shot versions.

The edited prepared-art benchmark rendered and fully decoded a 59-second, 1,416-frame HyperFrames MP4 with AAC narration, ambience and captions. It exercised the mobile timeline, undo, playback, seeking and export approval on an isolated Linux instance. This was not a live ComfyUI or Mac performance test. The complete control-by-control audit, independent legacy cue reconciliation and live Mara/Lola acceptance remain open.

### Creative Plan preflight and frame prompt fidelity

Sequence approval now uses the same supported effect classification as playback and rejects incomplete background coverage, multiple camera tracks, unavailable motion methods and invalid timed poses before the user generates anything. The Generation Quality override now drives both planning counts and effective model settings; the prompt inspector shows the resolved policy. Pose lines follow undo, redo and selection changes. Frame prompts distinguish references, character motion, face/mouth detail, objects and environment layers and reserve space for pose and framing. Previous compiler keys remain lookup aliases so approved artwork is not automatically regenerated.

### Linked shot speech, timed cuts and release baseline

- A previously linked shot script and its timed narration/dialogue cues update together. Scene summaries follow those cue edits when they previously matched; conflicting edits are flagged rather than silently rendering the old line. Legacy independently authored cues remain independent.
- Imported speech can include a user-entered transcript for captions. Prior recordings and their captions remain versioned.
- Splitting a timed sequence retains the active pose and rebases subsequent keys. A cut containing only one held pose becomes a still instead of asking for duplicate frames.
- Integrated the already-merged private Tailscale and OpenRouter fixes; stabilization stays on this draft branch.

### Remaining verification and capability gaps

| Area | Still open |
| --- | --- |
| Creative and prompt workflow | Broader editor controls audit; intentionally independent legacy speech needs manual reconciliation. |
| Models and visual consistency | Verify the supported third-party checkpoints and real identity/pose conditioning on the production Mac; do not infer success from model discovery. |
| Quality inspection | Semantic quality remains manual or optional-model-assisted; deterministic checks cannot establish realism or identity. |
| Animation and composition | Interpolation is not available. The timeline does not attempt an independent pro audio mixer; full native captions/phoneme acceptance still needs real dialogue recordings. |
| Jobs and interface | Older image jobs lack a saved retry signature. The browser suite exercises representative paths, not every control or browser. |
| Live cinematic acceptance | B01's previous live reference was cropped; B02–B10 and the 30-second Mara/Lola film remain unverified. The 59-second rendered fixture used prepared artwork, not live ComfyUI. |

### Production controls audit

- Scoped production only requests missing identity references for the selected shot, sequence or frame. Existing candidates and unrelated scene identities no longer trigger extra ComfyUI jobs. Verified with a character-only action and environment consistency enabled.
- New shot approvals carry the fingerprints from the reviewed footage. If the artwork or motion changes in another window, the app refuses the stale approval, refreshes, and lets the user preview the new version. Approval on a different shot stays intact. The older API remains compatible with callers that do not yet send review versions.
- Sequence preview clears a failed or superseded preview instead of leaving mismatched footage on screen. Busy states include single local image jobs; repeated sequence actions are guarded while a request is in flight.
- Added desktop and phone-width browser coverage for stale approval, preview recovery, selected-shot approval, and preserving the other shot's state. Visual generation in these checks is not a live cinematic benchmark.

### Phases 1–4 follow-up

| Phase | Verified changes | Remaining |
| --- | --- | --- |
| 1 · Creative Studio | Review flags differences between authored script and timed narration/dialogue, with shot-level links, without rewriting legacy cues. | Exhaustive editor control audit; deliberately independent cues still require a creative decision. |
| 2 · Prompt compiler | Inspector displays effective sampler, denoise, seed, source and both reference roles; edited or failed requests must be re-inspected before targeted generation. Browser coverage checks stale settings, invalid checkpoint and recovery without an image submission. | Checkpoint-specific exact tokenizer measurement is not available. |
| 3 · Models | Explicit compatible global preferences apply below frame/asset and project overrides. Automatic selection can be restored and any rejected global preference is explained. | Live third-party checkpoint quality and every installer control are not signed off. |
| 4 · Consistency | Rejects wrong asset roles and outdated historical identity references, preserves reference history, and shows the owner's reference for shared identities. | Live visual identity, environment and pose quality on the production Mac are not signed off. |

### Mac stabilization follow-up

- **Phase 8:** Added explicitly chosen installed macOS voices for English narration and dialogue. The narrator choice is shared across the project; dialogue still follows the character. Existing Flite voice selections are unchanged, and no different voice is substituted when synthesis fails. A real native voice WAV passed the project API regression on the Mac. This route uses duration-based captions and does not generate phoneme lip sync. Frame interpolation is explicitly unavailable; saved keyframe timing still controls playback.
- **Phase 9:** Saved exports are marked historical when either the sequence inputs or the timeline revision has changed. The preview prefers current renders, while retaining playable older work with a warning.
- **Phase 10:** A malformed export or unreadable saved snapshot is isolated to its own job. Other exports remain visible, and unreadable queued jobs fail with an actionable message instead of stopping the queue. Older jobs without a usable saved request still cannot be safely replayed.
- **Phase 11:** Ran representative desktop and mobile browser regressions for reference handoff, artwork generation and approval. This is not a complete audit of every control.
- **Phase 14:** No live cinematic quality acceptance was completed by these local speech and queue changes.

### Phases 3, 4 and 11: live and browser evidence

- **Phase 3:** On the production Mac, SDXL Base and Animagine XL were both recognized and their tensor headers verified. The photorealistic production preflight selected SDXL automatically, accepted its explicit frame override and rejected the Animagine override with a style compatibility error. No downloads or deletes were performed. Third-party checkpoint recipes and an installed OpenPose model were not available to test.
- **Phase 4:** Inspected an existing character and an environment candidate produced by the user's own live run. Both used the intended approved reference, SDXL ViT-H IP-Adapter and matching CLIP Vision at weight 0.75 (35 steps, 768×1344). Generation took approximately 410 and 404 seconds, respectively. Some visual details carried through, but facial identity and scene layout drifted. These candidates do not establish artistic consistency; the character still required cutout preparation. No duplicate generation or automatic approval.
- **Phase 11:** Found and fixed phone-width overflow in Image Generation settings when checkpoint filenames were long. A desktop/phone-width regression checks discovery refresh, saving and clearing a role-specific checkpoint, explicit delete confirmation and display of a backend refusal. Delete is mocked; no real checkpoint is altered. The full control-by-control audit remains open.
