## Reference scope follow-up: counts match the cards (2026-12-09) — branch feature/reference-scope

Fixes the mismatch where the scope showed "0 missing" while the cards listed references that needed images.

- With nothing selected (project scope) the counts and the batch come from every project reference, the same list the cards show. Shared identities are not batch items. Scene and shot scopes keep the shot-required list and name the references outside it.
- Confirmed batches go through the card path: `ReferenceInspectDialog` with the reference IDs, then `/projects/:id/imagegen/batch` with the inspection ID. The old `referenceKeys` route through `/production-assets` could not reach references outside shot requirements.
- `act` treats `/projects/…` paths as absolute, as it already did for `/imagegen/` and `/jobs/`.
- The browser test regex now matches the current "Generate all N missing references" label (PR #108 changed it; that suite was not run before merge).

Not verified here: a project-scope browser case with an environment reference that no shot requires. Run it on the Mac with Ben and Claire's project, and confirm the batch count equals the number of missing cards.

Verification: typecheck passes; `tests/reference-batch.test.mjs` 7 pass; `tests/browser-sequence-controls.mjs` 15 pass (sandbox Chromium, after `npm run build`).

## Reference generation, review and history (2026-12-09) — branch feature/reference-workspace

Implements the reference plan: scoped batches, thumbnails on the cards, separate draft review and history.

- **Generate all missing (N)** sits above the scope selector. It covers every kind in the current scope, skips drafts and current approved references, and shows "No missing references." with a Review drafts shortcut when a draft is the next step. The button stays rendered and disabled at zero.
- **Scope selector** Required · Environments · Objects · Characters. The single action names the kind and its count. Regenerate all and Update outdated references are under More actions.
- **Confirm before running.** Choosing a batch lists the exact reference names, the image count, the local time estimate and "No LLM tokens". Start sends the same stored keys as the count. The existing prompt-inspection dialog still follows before anything queues.
- **Outside the batch.** Visible references outside the chosen scope are named in a line under the action.
- **Thumbnails on the cards.** The approved image is shown; otherwise the newest eligible draft (Draft · Needs approval); otherwise an outdated or invalid image labelled as such, with no approval action.
- **Review draft (N)** opens the candidates with their thumbnails, Approve this reference, Regenerate with these settings and the optional AI review. Opening it does not call AI.
- **Version history (N)** appears only when approved versions exist. Identity settings is centered without changing its width.
- Selection logic is in `app/shared/reference-batch.ts`; tests in `tests/reference-batch.test.mjs` (7 tests). Browser tests updated in `tests/browser-sequence-controls.mjs` (15 pass).

Not verified here:
- The iPhone-width check with Ben and Claire's real projects. It needs the Mac and their data. The browser suite checks the layout at 390px and 1280px with fixture data only.
- The two steps before generation (this confirmation, then the existing prompt inspection) are kept deliberately; they are not merged into one step.

Verification: full suite 487 tests, 486 pass, 0 fail, 1 skipped; typecheck passes; browser.mjs and browser-sequence-controls.mjs pass with the sandbox Chromium.

## Performance and workload estimates (2026-12-09) — branch feature/performance-ui (Phase 5)

Phase 5 of the visual generation review, started from `main` (7e85aac).

- Workload estimate: the sequence summary used one average across every model and quality, so a Draft timing and a High timing were mixed. `estimateGeneration` (shared) now measures each model and quality group separately. It needs at least three recorded images in a group, and reports whether the estimate is measured and what it is based on. Otherwise it uses the planning fallback and says so. The summary field `measured` replaces the string comparison the client used.
- Reloads: the client reloaded the full `/api/state` on every server change event, and a batch sends many. `coalesce` (shared) is a leading-edge throttle: the first change reloads at once, and changes inside the next 250 ms window collapse into one trailing reload. Two earlier versions were reverted. A debounce never reloaded under a steady progress stream. A trailing-only throttle delayed the first reload, so an approval could be sent with a stale plan version and be rejected ("This plan changed in another action"). Control: untouched main passed 5 of 5 browser runs; the trailing-only version failed 2 of 5; the leading-edge version passed 5 of 5.
- Tests: `tests/performance-ui.test.mjs` (6 tests). They cover per-group measurement, the fallback label, unusable samples, one reload per burst, and reloads during a continuous stream.

Not done:
- The state payload itself is still whole (every project and up to 300 results on each reload). Shrinking it needs a per-section endpoint and was not started.
- The asset-list estimate in `assets.mjs` still uses the fixed fallback, because the production path never passes it a measured time.

Verification: full suite 461 tests, 460 pass, 0 fail, 1 skipped. Typecheck passes. No live generation was run.

## Asset lifecycle: visual status beside technical approval, restorable discards (2026-12-09) — branch feature/asset-lifecycle (Phase 4)

Phase 4 of the visual generation review, started from `main` (7e85aac).

- Visual status is now reported on the lifecycle as its own field (`visual`: `not-required`, `pending`, `accepted`, `needs-correction`, `acknowledged`). The shared pill shows `Approved · visual review pending` for approved full-frame artwork that has no assessment. Before, the pill said `Approved` while the version list said the review was pending. Technical approval (`status`) is unchanged.
- Discarded artwork can be restored with `POST /api/imagegen/results/:id/restore`. It returns to the candidate pool. It never becomes the scene picture or an approved version by itself, and the existing discard protections stay in place.
- Tests: `tests/artwork-lifecycle.test.mjs` (visual status), `tests/imagegen-assets.test.mjs` (discard then restore, and restore refused for a picture that is not discarded).

Not done:
- No UI button for discard or restore. Discard was already API-only; the candidate history does not offer either action yet.

Verification: full suite 459 tests, 458 pass, 0 fail, 1 skipped. Typecheck passes. No live generation was run.

## Reference consistency: inheritance policy and guards (2026-12-09) — branch feature/reference-consistency (Phase 3)

Phase 3 of the visual generation review, started from `main` (7e85aac).

Decision (user-approved): the previous frame's pixels are inherited only when the visual change is explicitly `subtle` or `structural` (with frame continuity on), or when the user explicitly selects a source image.

- Unspecified or unknown changes now generate an independent full-frame composition at denoise 1.0, keeping approved identity and style references (`reference-to-image`, or `text-to-image` when no reference applies). Before, an unknown change inherited the previous frame at denoise 0.68.
- Denoise presets are unchanged: subtle 0.40, structural 0.75, user-selected source with unspecified change 0.68. No preset changes without comparative evidence.
- Existing artwork, approvals and generation history are preserved. The method is not part of the plan fingerprint, and each saved candidate keeps its own recorded `continuityDecision`. The policy applies to future generation and regeneration; an inspection made before the change is invalidated (its receipt includes the method), so it must be inspected again.
- Tests: `tests/reference-consistency.test.mjs` (4 guards). `tests/image-generation-v2.test.mjs`: the unit default is updated to the new policy; the subtle-chain dispatch test uses an explicit subtle classification (denoise 0.40); a new dispatch test shows an unspecified change does not chain and dispatches at denoise 1 with no source. That dispatch test fails on the previous policy.

Live artistic validation (separate, NOT authorized and NOT run): compare the same shot under unknown, subtle and structural changes, with and without the previous frame, on approved references. Check identity and style drift, composition, and whether unknown-change frames now read as independent compositions. Only comparative evidence may change any denoise preset.

Not done:
- The legacy non-full-frame path (`chooseGenerationMethod`) still inherits for unspecified changes at denoise 0.32. Its policy is left unchanged here; it needs its own decision.
- Subject-focused reference crops: not implemented.

Verification: full suite 462 tests, 461 pass, 0 fail, 1 skipped. Typecheck passes. No live generation was run.

## Prompt generation: honest checkpoint ordering (2026-12-09) — branch feature/prompt-generation (Phase 2)

Phase 2 of the visual generation review, started from `main` (7e85aac).

- The checkpoint formatter's subject-first reorder can silently do nothing (it needs every fragment to appear labeled in the prompt). The recorded strategy claimed the same thing either way. It now records `(subject first)` or `(compiler order kept)`. The dispatched prompt is unchanged, so saved artwork and fingerprints stay compatible.
- Regression tests: `tests/prompt-generation.test.mjs` (2 tests; the strategy assertion fails before the change).

Deliberately deferred, not done:
- Role-aware rendering-style guidance: its effect on artwork is unverified, and the project forbids marking that complete without live comparisons (Phase 6).
- Tokenizer-aware diagnostics: no local tokenizer is installed, and the project avoids new dependencies without justification.

Verification: 61 prompt, artwork-direction and image-generation-v2 tests pass. Full suite: 459 tests, 458 pass, 0 fail, 1 skipped.

## Generation reliability: cancellation, reference dispatch, selection and approval (2026-12-09) — branch feature/generation-reliability

Phase 1 of the visual generation review. Each P1 was reproduced by a failing regression test before its fix.

- **Cancellation holds the heavy-job lock until ComfyUI stops.** A cancelled or interrupted job whose ComfyUI prompt has not reached a terminal state hands the lock to a watcher (`imagegen_unresolved` table, `heavy-lock.mjs` `transfer`). The watcher releases it once ComfyUI reports completed, failed, cancelled or unknown. If ComfyUI stays unreachable for `unresolvedMs` (default 2 minutes), the lock is released with a visible notice. A restart re-attaches to any unresolved cancellation. A new generation meanwhile gets `409 busy`. The client's `cancel()` is no longer trusted alone: the engine checks the job's own state.
- **Reference recipes are validated before each dispatch.** A queued reference is refused only when its own prompt, identity revision or picture dependencies differ from what was queued. The failure is per item (`stale_recipe`, not retried). Unrelated edits do not stop the batch. Corrections made during inspection are exempt.
- **Reference selection.** Explicit selection already came first. Within one identity, the current approved version now beats older compatible versions; the ID is only the final tie-break. Between different identities, shot relevance still decides.
- **Approval never overwrites a recorded rejection.** Bulk approval skips a `needs-correction` picture without an acknowledgement and reports the count (`needsAcknowledgement`). A single approval refuses it. An acknowledged rejection keeps its original findings as `acknowledgedIssue` on the accepted record.

Tests: `tests/generation-reliability.test.mjs` (7 tests), plus a regression in `tests/image-generation-v2.test.mjs`. Fixtures: the mock ComfyUI gained `ignoreCancel`, the fake ComfyUI in `image-generation-v2` reports cancelled jobs as cancelled, and `app()` accepts client options.

Verification: targeted suites pass (generation-reliability, imagegen, reference-generation, image-generation-v2, full-frame-production, sequence-production, artwork-lifecycle, approval-acceptance: 99 tests); `npm run typecheck` passes. Full suite (`node --test tests/*.test.mjs`): 464 tests, 463 pass, 0 fail, 1 skipped.

Not verified: live ComfyUI behaviour on the Mac mini, and the Mac mini build from this branch. Phase 0 scene 5 recovery is blocked: no computer folder is attached to this session.

Remaining limitations: an unreachable ComfyUI releases the lock after two minutes even though its state is unknown. The UI copy for the new 409 messages has not been reviewed in the browser.
## Required objects in reference generation (2026-12-09) — branch feature/required-objects-only

Objects a shot uses (`objectIds`) were created as optional references, so "Generate All Required References" and the readiness check skipped them. A full-frame artwork using such an object was generated without an approved picture of it.

- An object a shot uses is now a required reference. It is listed, can be generated, and full-frame artwork that uses it waits for its approved reference, like characters and environments. An object only visible in a shot stays optional (`app/server/sequence/production.mjs`, `requiredReferences`).
- Behaviour change: existing full-frame artwork that uses an object now needs that object's reference approved first. Full-frame artwork for shots that use no objects is unchanged.
- Regression test: `an object a shot uses is a required reference and appears in the generate set` (fails without the fix).
- Reference tools: "Generate all (N) Objects" generates missing, outdated or failed object references; "Regenerate all (N) Objects" regenerates every object reference. "Generate Missing Objects (N)" generates only object references with no picture yet. The existing "Generate Missing" button is now "Generate Missing References (N)". Both are in the References section (`app/client/sequence-production.tsx`).
- Test fixtures: the harness in `tests/image-generation-v2.test.mjs` and `tests/helpers/sequence-control-fixture.mjs` now clear shot object references by default, so unrelated tests stay on object-free drafts. Pass `objects:true` to keep them.

Verification: `npm run typecheck` passes. Full suite (`node --test tests/*.test.mjs`): 457 tests, 456 pass, 0 fail, 1 skipped.

Not verified: a real Lantern-style prop in the Mac mini app. This change is based on main; the Phase 1 generation reliability work (PR #101) is not included.

## Scene & shot planning: staged scene compile repairs the main-reference slip (2026-12-09) — targeted tests pass

The earlier AI-only repair (`repair.mjs`) never ran on the staged scene path: `compileScene` calls `validatePlan` without the AI flag, so the production validator ran in strict mode. A saved Codex scene plan ("Today’s Circle", six shots) was refused for the calendar as main reference missing from the Today shot's visible list. The fix is in `compileScene` (`app/server/creative/staged.mjs`): a state’s main reference that its shot contains is added to the visible subjects, with a note. Saved and hand-written plans keep the blocking rule.

- The saved response now compiles to six shots (checked outside the repo against the same approved script).
- Regression test in `tests/staged-creative.test.mjs`; fails with the reported message without the fix.
- Verification: 106 tests pass across staged-creative, full-frame-production, auto-repair, creative-v2, sequence-production, id-references and artwork-direction; 10-story smoke test passes 10/10.
- Not repaired: a state whose subject overrides name a non-visible identity still refuses; the production validator's silent proportional length rescale and the missing complete-shot rule are unchanged (see the fault-injection report).

## Scene & shot planning: primary identity slip repaired (2026-12-09) — targeted tests pass, committed d750829

Reported: "Primary conditioning identity must be visible in this state." made a complete-shot draft fail with "Draft not saved". An AI state named a registered primary identity that its own visible-subject list did not include.

- Before strict validation, an AI state whose registered primary identity is missing from its visible list now has that identity added to the list (`app/server/creative/repair.mjs`). Saved and hand-written plans keep the blocking rule, and the existing invisible-conditioning conflict in the compiled specification is unchanged.
- The planning schema now tells the provider that the primary identity must also be listed as visible (`app/server/creative/sequences.mjs`).
- Regression test in `tests/full-frame-production.test.mjs`; confirmed failing with the exact reported message before the fix.
- Not repaired: a state whose subject overrides name a non-visible identity fails the separate "distinct visible registered identities" check and would still block a draft.
- Verification: 105 tests pass across full-frame, auto-repair, creative-v2, staged-creative, sequence-production, id-references and artwork-direction. Not run: live provider planning.

## Copy saved AI response JSON (2026-12-09)

AI Response History can copy the selected saved response exactly as displayed. Clipboard denial leaves the selectable response available. The isolated browser check verified exact copying, denial feedback and no extra provider requests; typecheck passed.

## Image generation and regeneration review fixes (2026-12-09) — targeted tests pass

Branch `claude/nice-ptolemy-fmdidd`. Fixes from the code review of image generation and regenerations; no change to generation, queueing or budgets.

- Taking a picture out of use no longer restores a previous picture that was discarded in the meantime (`app/server/imagegen/engine.mjs`, `unuse`). Regression test in `tests/imagegen-assets.test.mjs`; confirmed failing before the fix.
- AI review keeps each reference's picture number matched to the images actually sent. A reference that is missing or over 5 MB is left out of the prompt, and the review summary reports how many pictures were not sent (`app/server/creative/artwork-review.mjs`). Regression test in `tests/artwork-review.test.mjs`; confirmed failing before the fix.
- Renamed "Regenerate Artwork" to "View artwork results" in the review bar; it opens the results list and regenerates nothing (`app/client/artwork-review.tsx`).
- Verification: `tests/artwork-review.test.mjs` and `tests/imagegen-assets.test.mjs` (25 pass), the wider imagegen/artwork/image-queue/reference set (71 pass), `npm run typecheck` (clean). Not run: the full suite and any live ComfyUI or AI provider check; no images or reviews were generated.

## Generated artwork improvements (2026-12-09) — implementation candidate, review gate open

Branch `feature/generated-artwork-improvements`, base main `1f2d85b`. Items 1–4 only; rejected-picture reasons unchanged.

- Staged narrative and continuation schemas request age, hair, clothing and physical appearance. Canonical identity fields are filled without replacing authored nonempty fields or approved/locked identities. Staged production review blocks missing appearance. Existing incomplete drafts remain editable.
- Staged shot compilation and confirmation reject empty/known placeholder visual descriptions; draft saving rejects newly introduced placeholders while allowing existing incomplete states to be repaired individually. The internal still lookup key `Static composition` remains valid. This is a deterministic completeness check, not semantic action recognition.
- Full-frame compiler V10 puts visible subjects, current state and framing first, keeps style last, compacts repeated boilerplate, and retains V9 fingerprint aliases for saved artwork. Explicit corrections remain unchanged. A synthetic still fixture evaluated with the repository's Illustrated style reduced positive text from 668 to 596 characters (10.8%), no required omissions; the subject/action prefix is 69 ASCII bytes. Exact CLIP tokenizer and live image quality are unverified. ComfyUI can encode long prompts in chunks; 77 tokens is not a verified hard truncation point.
- Project conditioning override is optional (weight/start/end); null preserves the existing per-kind and quality-dependent policy. Existing project checkpoint selection and per-frame overrides remain. No change to denoise or model installation.
- Added focused staged planning and image-generation tests. The connector-only environment cannot clone the repository (DNS unavailable) and has Node 22 rather than required Node 24; full targeted suite/typecheck not yet executed here. Existing GitHub CI can run after the branch is pushed. Do not mark the phase complete until tests/typecheck pass. No live project, AI planning, image generation, approvals or saved artwork were changed.

Proposed next gate after technical verification and explicit authorization: three representative shots from a disposable copy of Tomorrow's Photograph, one ComfyUI job at a time, fixed checkpoint/seed/size where possible, compare existing vs new prompt and then separately evaluate reference strength. No automatic model download or simultaneous video render. No live test yet.
## Review grid and card toggle widths (2026-12-09)

Review Artworks cards: pictures fill the card, name and status share a row, buttons sit at the bottom and frames without a picture stay short. Scene asset toggles are all full width. Results open separately for shot pictures (View Review Artwork Result) and references (View Review References Result). Regenerate Redo Artwork and Regenerate Redo References remake every picture marked Redo after the suggested prompts are checked; older versions and approvals are kept. Batch generation is tested with a fake ComfyUI only.

## AI review toggle and regenerate popup (2026-12-09)

The AI review on scene assets is a toggle, closed until opened. Regenerate with suggestion opens the shot prompt check in a popup (Scene Assets and Review Artworks); it closes once generation is confirmed and stays open if the confirmation is cancelled.

## AI review in Scene Assets, and one AI mark (2026-12-09)

Each current scene asset version shows its AI review with View result, Re-review (confirmation first) and Regenerate with suggestion. The manual checklist is now "Your approval check"; approval rules are unchanged. Every button that sends to an AI provider shows a transparent sparkle (see UI-UX.md). Tested with a fake AI.

## Review popup header and regenerate (2026-12-09)

The review results popup keeps its title and close button in place while the results scroll. Each Redo entry has Regenerate with suggestion, which closes the popup and opens the usual prompt check.

## Review results popup (2026-12-09)

Review Artworks has **View results** (scene or all) and **View result** per picture. New reviews say whether the picture followed the prompt and compare each requirement with what is visible; earlier reviews show their reasons only until reviewed again. Regenerate with suggestion sits under the suggested prompt, in blue. The detailed answer has been tested with a fake AI only.

## Selection card redesign (2026-12-09)

The Visuals selection card now has a title row with the estimate, count tiles, separate References and Artwork sections, and highlights whichever artwork action can actually be used. Preflight is a quiet line at the bottom.

## Compact selection card (2026-12-09)

The Visuals selection card has one-line count chips, smaller reference rows (collapsed when more than three need attention) and buttons side by side. It is hidden on Review Artworks, which has its own buttons. Also fixes a browser test left expecting two tabs after Review Artworks.

## Review Artworks (2026-12-09)

Visuals has a third tab, **Review Artworks**: AI looks at the references and shot pictures (one scene or all), answers Usable or Redo with reasons, and suggests a prompt that opens the normal prompt check. It is advice only: nothing is approved, discarded or generated. It uses the Quality review AI route (Codex or Claude Code; OpenRouter Free is refused) and asks before sending anything.

- Verified: fake-AI tests, typecheck, full tests, and the tab at desktop and phone width on a copy of a project with a fake AI.
- **Not verified:** no real picture has been sent to Codex or Claude, so whether the verdicts are any good is unknown.
- Known: loading the list takes about 2 seconds on a 6-scene project.

## Regenerate all references (2026-12-08)

Visuals has **Regenerate All References (n)** below "Generate All Required References". It covers every required reference in the selection, approved ones included, after the usual prompt check. It only adds candidates: approvals stay until the author chooses a new picture.

## Speech & Timing — code review fixes (2026-12-08)

Ten findings fixed before merge:
- Shot-only changes no longer unlock the approved script; messages match what changed.
- Timing changes are checked against the full approval rules and may not add a new problem.
- Shot splits never exceed the scene; a scene keeps a second for each shot; actions and action cycles are retimed.
- Rebalancing scenes and shots together keeps every plan current; unchanged shots keep their authored pauses.
- The unused AI replan code, table, endpoints and tests are removed (Phase 5 is not shipped; entries below describe the earlier state).
- The planner no longer asks for notes its response format does not have.

## Speech & Timing — review before merge (2026-12-08)

- Fixed: the wording guard refused adding a silent shot and blocked plans with no approved script. It now protects only an approved script and compares spoken words in order.
- Found: the author's project had 0 of 6 scene plans current, because the earlier rebalance (merged in #62) did not renew receipts. Added **Check scene plans** in Speech & Timing: restores plans from the last fully planned version when only timing changed. No AI.
- Trial on a copy of the workspace with model calls blocked: restore 6/6, rebalance all (shots over time 17 to 12), plan approval succeeded. The live project was not changed.
- Decision: the AI replan button is not offered. It can only move shot seconds, which the free rebalance already does. Its backend and mock tests remain; the panel is in git history.
- "Rebalance Selected Shot" is now "Rebalance Shots in Scene", which is what it does.

## Speech & Timing workspace — Phases 2–5 status (2026-12-08, updated)

Branch `feature/speech-timing-workspace`, not merged. No live AI requests; no live project changed.

| Phase | Status | What exists |
|---|---|---|
| 0 Baseline | Done | Findings in the Phase 0 entry. |
| 1 Shared analysis and protection | Done | Server-side approved-wording protection; one speech analysis; overlap rules; planner rules; tests. |
| 2 Deterministic tools | Done, with limits | Shared retimer; receipt renewal with records; cue allocation within a shot; scene, shot and all-timing rebalance; manual scene and shot lengths. Previews show renewed receipts and scenes needing replanning. Limit: shot durations are not part of the receipt basis. |
| 3 Workspace | Done, with limits | Speech & Timing tab: overview, status filters, scene and shot tables, Rebalance Scene Timing, Selected Shot and All Timing buttons, manual lengths. Review & Approval shows a timing summary (non-blocking). Limit: no separate cue inspector yet. |
| 4 Manual editing | Partial | Manual scene and shot lengths through the same preview and confirm. Not built: manual cue timing and unsaved timing drafts. |
| 5 AI replanning | Built, not run live | `speech-replan.mjs` (request, validation, apply); `speech-replan-run.mjs` and engine endpoints `speech-replan` (preview, then one confirmed request) and `speech-replan-apply`; attempts stored in `creative_replan_attempts`; Replan panel in the workspace. Uses the repair route for the shot process and the existing provider adapter. The request runs in the background with stages (Preparing request, Waiting for provider, Ready for review), polling, and cancellation; a request running when the server stops is marked interrupted and never retried. Tests use a mock adapter (5 tests) and a browser test with no route. Limits: scope is the selected scene only; progress is stage-level, not percentage; no live request has been made. |

**Fixed during this work:** a silent item could give away all its time and leave a zero-length shot; every item now keeps one second. The preview's list of unresolved items failed on shot results; fixed.

**Tests:** full suite 416 tests, 415 passed, 1 skipped, 0 failed; see the commit message for the result of the last run. Browser tests for the workspace, rebalance and general workflow pass in a scratch build.

**Decisions to confirm:** scene-length changes still need script re-approval; shot-only timing changes do not. Phase 5 needs an explicit decision before any live request.

## Speech & Timing workspace — Phase 2 partial (2026-12-08)

Stopped at the Phase 2 review gate; the Phase 2 scope is not complete.

**Built**
- `retimeDraft` (`speech-rebalance.mjs`): shared deterministic scene and shot retiming, validated before it is returned. Used by the scene rebalance.
- `renewPlanningReceipts` (`staged.mjs`): renews a planning receipt only when it was valid before the change. Each renewal records the previous and new fingerprints, previous and revised lengths, source revision, origin `deterministic-retiming`, and validation. Stale receipts are not renewed; their scenes are listed as needing replanning. Neighbours whose own content is unchanged renew for their changed context.
- The rebalance preview lists renewed receipts and scenes needing replanning, with the number of model requests needed if authorized. Applying is still refused while the script is approved.

**Tests:** `receipt-renewal.test.mjs` (3 tests); full suite 401 tests, 398 passed, 0 failed, 3 skipped (macOS voice tests skip under load); scratch build; rebalance and warning browser tests pass.

**Not built:** speech cue allocation within a shot (3.1); shot timing repair beyond the scene rebalance (3.2); the reviewable proposal comparison and rollback tests (3.6). Receipts are renewed from the scene's text basis only; shot durations are not part of that basis, so retimed shots rely on the validation step.

## Speech & Timing workspace — Phase 0 and Phase 1 (2026-12-08)

Branch `feature/speech-timing-workspace` from `main` at `b3b2568`. Stopped at the Phase 1 review gate. Nothing merged; no live AI requests; no live project changed.

**Phase 0 findings (read-only, from `main`)**
- Script approval is a fingerprint of the scene text, lengths and context (`staged.mjs` `scriptFingerprint`). Scene planning receipts hash the scene's length and text (`sceneBasis`). A length change makes an old receipt stale.
- Scene Timing rebalance (`speech-rebalance.mjs`) moves whole seconds between scenes and retimes shots deterministically. It is the base for Phase 2 retiming.
- Timing repair (`timingRepair`) handles blocker-level findings only. Shot-level speech warnings are not repaired.
- Confirmed defect: `synchronizeSpeech()` rewrote approved script wording from a shot or cue edit. Reproduced: a shot dialogue change "Hello there." to "Hi." changed the scene's script line.
- Missing: a receipt renewal mechanism (required by the approved receipt decision, to be built in Phase 2).

**Phase 1 changes**
- `speech-sync.mjs`: a shot, cue or timing edit can no longer change approved narration or dialogue. Script edits still propagate to cues and shots. The check runs on the server, in the same save path as today.
- `app/shared/speech-timing.ts`: one analysis (145 words per minute, rounded up), surplus and deficit, and the overlap rules. `speech-duration.ts` and the Review speech finding use it.
- Planner instructions: speech-aware timing rules for scene planning. The planning receipt basis does not include instruction text, so this change does not invalidate existing receipts.
- Tests: `speech-wording-protection.test.mjs`, `speech-timing.test.mjs`, updated `script-speech-sync.test.mjs`, and `browser.mjs` (Review & Approval now stays closed until scenes are planned).

**Verification:** typecheck; unit suite 398 tests, 397 passed, 1 skipped, 0 failed; browser tests for sequence controls, speech warnings, speech rebalance, project menu and the general workflow pass in a scratch build.

**Known gaps (not in Phase 1):** overlap rules are reported by the analysis but not enforced on save; receipt renewal is Phase 2; the Speech & Timing workspace is Phase 3.

## Reference Generation V2 — text placement and Gate D (2026-12-08)

The author then said the generated artwork is good overall, and asked for the branch to be pushed and merged to `main`.

- Gate C stays not formally passed: the cartoon look of the character is noted, and the consecutive pair has not been judged by playing it in preview.
- Phase 4: no feature met its trigger, so none was built.
- Built: flat text placement on complete shot artwork, and **Reuse settings** on reference candidates (model, size and sampling, not only seed and prompts).

Gate D checks:

| Check | Result |
|---|---|
| Typecheck and production build | Passed (build in a scratch copy) |
| Unit tests | 371: 370 passed, 1 skipped, 0 failed (Phase 0 baseline: 354 with 2 failures) |
| Browser: app, sequence controls (14), action render, repair render, text overlay | Passed; render tests cover preview seeking and native HyperFrames export with synthetic pictures |
| Browser: production capability (4), workflow (2) | Fail as at the Phase 0 baseline, for the reasons recorded there |
| Copy of the workspace, `main` against this branch | Identical: 76 images, 6 approved library entries, 34 frame requirements. It holds no approved frames, so frame approvals are covered by tests only |
| Required reference counts | No required reference is missing, and the generator offers none |

Not verified: text placement on real generated artwork, and any new live generation after Phase 3. *The Elevator to Nowhere* is not production-ready until both texts are correct in approved artwork.

## Reference Generation V2 — Gate C, author's review (2026-12-08)

| Image | Author's verdict |
|---|---|
| Character | OK, but looks like a cartoon |
| Office, elevator | Good |
| Newspaper, first | Good, text unreadable |
| Newspaper, corrected | Worse: unreadable text, a child, poor faces |
| End of Shift | Good, but cartoony |
| Ground Floor, first | OK, but like a comic |
| Ground Floor, corrected | Elevator good, character cartoony |
| Ground Floor, next state | Better than the corrected one; slightly cartoony |
| A Page on the Desk | Good |

- Environments and the first newspaper are accepted; this replaces the assistant's earlier "fail" for that newspaper. Readable text is not required by this gate and stays a required follow-up.
- The open problem is the cartoon look of the character. Gate C is not declared passed.
- Possible causes, none proven: every shot is conditioned on a character reference that already looks rendered; "semi-realistic", "comic contrast" and "fantasy" in the project's own wording; SDXL base itself. The corrected Ground Floor prompt had none of that wording and still looked cartoony, so wording alone is unlikely to explain it.

## Reference Generation V2 — Phase 3, Gate C awaiting review (2026-12-08)

10 of 10 submissions on SDXL base, in a copy of the workspace without the API key. The live project was not changed. Images and recipes: `phase3-review/` (not committed). The new character reference was approved in the copy only, so shots could use it.

| Image | Assistant's reading (the author decides) |
|---|---|
| Character reference | Pass. Authored clothing and hair appear; a tie was added. |
| Office environment | Pass. |
| Elevator environment | Borderline pass: an odd door within the car. |
| Newspaper | Fail: open album of old portraits. |
| Newspaper, corrected | Flat complete page without hands, but the photograph is a child and there are extra photos. |
| Shot, End of Shift | Weak: own composition, recognizable, but glasses added and no workstations. |
| Shot, Ground Floor | Fail: comic drawing holding money. |
| Ground Floor corrected, and its next state | Consistent face, clothes, room and light, but neither presses a button. Fail on story beat. |
| Shot, A Page on the Desk | Fail on place: a clean daylight room, not the abandoned office. |

- Gate C is not met on this reading. With the budget spent after one attempt per recipe, the plan records it as inconclusive. The pair was compared as stills, not played in preview.
- No shot copied its reference's composition. Environment references were not used as conditioning, because each shot conditions on the character.
- Likely cause of shot failures, not proven: very long shot prompts with instructions, and art direction ("comic contrast") that contradicts Photorealistic. Shot prompts were outside this plan.
- Found and fixed: Wanderer could ask ComfyUI for a finished image before it was recorded and report "finished without an image". The tenth image was recovered from ComfyUI.

## Reference Generation V2 — Phase 2 and Gate B (2026-12-08)

- No automatic or manual cutouts. New references and frames are opaque; saved plans, fingerprints and approvals are unchanged.
- Transparent imports are refused for complete shot artwork (a fully opaque alpha channel is accepted). Cutout API operations return 410, including retries of old cutout jobs. Old queued image jobs run opaque.
- An installed background-removal model is listed only as unused, so it can still be deleted.
- Tests of the retired cutout behaviour were replaced by tests of the retirement. The unused segmentation code is kept for a separate removal.

## Reference Generation V2 — Phase 1 (2026-12-08)

- Separate reference prompt compiler; the three saved cases now carry clothing, hair, desks and the headline, and objects exclude people.
- Manual seed mode is exact again, for references and frames. Frames no longer reuse the previous candidate's seed on a plain regenerate. Retries after a lost job or image keep the seed (new additive column `reseeds`).
- Reference generation requires a server-stored inspection from both References and the Visuals reference actions, with a new "Check reference prompts" dialog and "Reuse seed and prompt". The frame inspector's receipt now also refuses a seed used since inspection.
- Verification: typecheck and build passed; unit tests and sequence-control browser tests pass; dialog checked at 390px. No real image generated yet. One macOS voice test can skip when the suite runs in parallel; it passes alone.

## Reference Generation V2 — Phase 0, Gate A passed (2026-12-08)

Branch `feature/reference-generation-v2`, baseline `main` at `b0d326e` (plan committed as `e26dab1`). Node 25.2.1.

- Baseline: typecheck and build passed; unit 354 with 2 failures; browser failures in `browser.mjs`, `browser-sequence-controls.mjs` (5 of 14), `browser-workflow.mjs` (2 of 2) and `browser-production-capability.mjs` (4 of 4). The action and repair render tests passed.
- Fixed, all test faults: Flite tests skip or use a macOS voice when the Flite library is missing; sequence-control tests wait for the current disclosure, inspection and tab behaviour; `browser.mjs` marks its fixture sequence full-frame and finds "Visual state" boxes by their current labels.
- After fixes: unit 354 = 351 passed, 3 skipped; sequence controls 14 of 14; `browser.mjs` passed.
- Isolated, outside this plan: 4 production-capability tests expect planning-stage blocking findings that `c12d92b` made non-blocking; 2 workflow tests exercise the archived layer format.
- Noted, not changed: a shot with no background coverage is not blocking at planning although assembly refuses it. The default voice is Flite, so timed audio fails on this Mac until a macOS voice is chosen.
- Fixtures: `tests/fixtures/reference-identities.json`.

## Production reliability — Creative Studio to visuals (2026-12-08)

Branch `feature/production-reliability`, from `main` at `51fe14f`. Follows a code review of that path.

- New reference candidates, automatic retries and requests after discarded or failed attempts take an unused seed. A job's own Retry keeps its saved seed.
- Reference candidates are read per project, so other projects can no longer push them out of the newest-300 list.
- Unsaved Creative Studio edits are kept per project in the browser, restored on return or reload, and can be discarded. A plan saved meanwhile is reported, not overwritten.
- Sampling-step updates are coalesced (750 ms) and the app state omits bulky image provenance. Stage changes still publish at once.
- Artwork and audio preparation refresh the heavy-job lock; cancelling model-assisted segmentation also cancels its ComfyUI job.
- IMAGE-GENERATION.md now matches the current reference controls.
- Not changed: densely packed source lines, which need a separate formatting-only change.
- Verification: typecheck passed. Draft restore and discard checked in the running app. Not run against a real ComfyUI.

UI consistency pass (same branch): shared radius, control height, text size, tab, disclosure and switch styles for Creative Studio and Visuals (see UI-UX.md). Fixed browser-default fieldset borders, nested panels narrowing at each level, run-together "Production model" text, a checkbox stacked above its label, and "1 scenes" wording. Screens checked at 1280px and 390px with no horizontal overflow; light theme spot-checked.

## Review & Approval — UX polish

- Individual warnings offer direct AI confirmation, manual editing and intentional still decisions as applicable. Read-only failed-result and saved-proposal review never dispatches AI; a separate explicit Retry with AI action includes previous rejection reasons. Empty responses remain unresolved and display no-proposal status, not success.
- Batch selection is opt-in; scene batch entry is shown only for multiple affected shots. Global results history is read-only, with approvals at affected scenes and existing Approve All control. Zero-count scene finding badges and unavailable local-repair buttons are hidden. Remaining nonblocking concerns are clearly distinct from a clean plan; detailed production estimates and optional local capability checks are collapsed by default.
- Full-frame repair instructions no longer conflict with legacy action-only rules. Missing-movement requests explicitly authorize the proposed intent, provide scene context and clarify timing when no existing movement is present. No automatic retry or relaxed validation.
- Added mocked regression cases for opt-in selection, one-popup generation, empty results, no-token review, explicit retry cancellation and full-frame prompt isolation. Exact-head CI and live Mac acceptance remain pending. No live AI requests, project modifications or main merge.

## Scene-by-scene Review & Approval

- Replaced placeholder scene timeline chips with scene-level shot counts, planned images, full-frame states, movement intentions, still/animated compositions, audio/narration/dialogue cues, asset dependencies and expandable shot compositions. Unplanned staged scenes do not claim completed production counts.
- Scene-owned blockers, warnings, unsupported capabilities, unverified findings and information appear in their scene cards; project-wide findings and totals remain at the project level. Pending/rejected/applied/dismissed repairs are associated with the same scene, with existing individual approval controls and selected scene repair scope. Local fix previews filter the existing receipt's eligible changes to the selected scene and use the same revision-bound apply endpoint. No new automatic AI requests or repair endpoints.
- Added browser regression for scene details and scene-scoped approval. Base PR #47 merged as `a58f83a`; its CI passed typecheck/build and 338 unit tests (2 skipped), but the inherited mobile visual-state locator failed. New branch CI and mobile acceptance remain outstanding. No actual project/media changes.

## Missing motion intention repair — V4.3 follow-up

- Review & Approval now offers a scoped AI proposal for missing movement on eligible full-frame shots, manual editing, and explicit zero-token confirmation of a deliberate still. A confirmed still is bound to its reviewed composition and becomes an informational notice; relevant shot edits invalidate that decision.
- AI proposals include a new validated subject/timing/description/required movement and linked complete visual states. Approval applies both atomically through the existing versioned repair receipt. Original state IDs and descriptions are retained; an unprotected original static result may be moved to a later time only as an explicit reviewed proposal. Existing animated state timestamps, speech and identity membership are preserved. Protected or ambiguous compositions remain manual.
- Added regression fixtures for invalid subject/timing/missing movement, nonmutating proposal validation, intentional still normalization and closed-door progression. Exact-head CI, end-to-end approval/browser and actual Mac project acceptance remain pending. No live AI calls or project modifications; do not merge without authorization.

## Creative Studio V4.3 — motion planning and validation

- Baseline main `8dbdfbf`: CI 47938432183 passed typecheck/build but failed the mocked browser suite because two progress summaries matched the same locator. Updated the locator to scope it to Generate Scenes & Shots.
- Added shared motion diagnostic codes and dual-rate temporal checks, separate informational camera notices, staged prompt guidance (preserving V4.2 scene dependency fingerprints), revision-bound local missing-link repair and additive scoped full-frame AI proposals. Existing authored states, timing, identities and speech are not rewritten by the additive proposal path. No automatic AI retry.
- Added direct authored timestamp editing, visibility summaries, motion warning preview and regression fixtures. Actual seven motion concerns from The Elevator to Nowhere cannot be diagnosed from the screenshot alone; live project data was unavailable. Screenshot baseline: 6 unresolved movements, 4 camera approximation notices, 1 missing movement intention. Synthetic regression cases are not a reconstruction of the saved project.
- Remaining release gates: exact-head CI; end-to-end preview/apply/rollback and mobile acceptance; live Mac/ComfyUI/HyperFrames artwork and playback checks. Manual semantic judgment, ambiguous links, stale references, missing intentions and non-additive creative changes remain review tasks. No merge or local deployment.

## Creative Studio V4.1 — validation and motion hardening

- Prior exact-head combined CI 47930479683 passed at 8139787; CI 47930873182 passed at dbdef72.
- Unified legacy pre-normalization guard calls across fresh generation, cache and recovery, plus strict manual production validation. Preserve editable work-in-progress behavior. Validate targeted action refinement against the entire shot and actual registered identity scope, preserving sibling dependency IDs and rejecting cross-sequence collisions.
- Full-frame temporal motion coverage excludes transitions where the intended subject is explicitly absent on both sides. Added regressions at 24/30 fps, strict hierarchy and targeted refinement. Latest combined CI pending; semantic/artistic acceptance and full structured finding/repair registry remain open. No Mac sync, live inference, media edits or merge.

## Creative Studio V4.1 — collision repair scope isolation

- Verified prior branch head db78064 (combined CI 47926811614 passed). Restrict local action-schedule collision repair to directly conflicting actions and dependents of actually shifted actions; unrelated ordering issues are left untouched. Preserve existing authored motion safeguards and full-shot conflict checks.
- Added regressions for unrelated dependency isolation and propagation to affected ordered dependents (commits 6117379 and 8c984b5). Exact-head CI has not yet been observed; no local build or live provider test performed. The full unified validation/repair registry, semantic motion verification, and Mac acceptance remain open. No merge or deployment.

## Creative Studio V4.1 — continued hardening

- Verified prior exact-head combined CI 47924470559 at 4c29fc4.
- Added project-scoped paginated raw provider response history and explicit completed-record cleanup preview/confirmation. Protect failed, interrupted, cancelled and recovery-candidate receipts. No cleanup of actual user data was performed.
- Centralized legacy pre-normalization narrative completeness and nested full-frame hierarchy guards. Bounded recovery check cache; remove orphan rejected rows during explicit project deletion.
- Added mocked API/browser and unit regression coverage. Latest CI pending; semantic visual motion verification, full unified repair registry and actual Mac/live provider acceptance remain open. No merge or deployment.

## Creative Studio V4.1 — reliability hardening

- Implemented durable response receipts, staged and legacy missing-content guards, effective scene dependency fingerprints, exact recovery previews, canonical narrative salvage, shared playback conflict checks, explicit script unlocking and no-AI scene reconfirmation/cache reuse.
- Verified V4 baseline CI 47921474303 and intermediate V4.1 combined CI 47923356521. Later changes need exact-head verification; intermediate TypeScript callback error fixed.
- See ROADMAP-CREATIVE-STUDIO-V4.1.md for phase status and explicit remaining work. No merge, Mac sync, live provider request or artwork regeneration performed.

## Creative Studio V4 — staged generation

- Split generation into narrative-only script and independently approved, compact per-scene shot planning. Added locally compiled full-frame sequences, stable IDs, speech cues, revision-aware staged status, separate route and bounded missing scene batches.
- Existing recovery and repair remain available; detect nested overlapping full-frame shot groups before legacy timing repair. No automatic invented scenes or inferred structural splitting.
- Compiler tests and mocked browser staged flow added. Earlier combined CI 47918256307 succeeded; final exact-head verification required. General legacy action scheduling, automated structural repair proposals, and live provider calibration remain open.
- See ROADMAP-CREATIVE-STUDIO-V4.md. No merge, deployment or live provider request.

## Visual Production V5.2 — stabilization and artwork quality (December 7, 2026)

- Created feature/visual-production-v5.2 from verified V5.1 commit 45c4d60 (CI 47821367745). Added structured visible-subject state overrides, shared structural conflict findings, compiler V9 conservative final prompt budget evidence and optional bounded per-frame reference conditioning adjustments.
- Added read-only saved version/adjacent state comparisons, observed saved candidates per accepted generated state, and scoped sequence retry leases. Existing projects, assets, four stages and local-first generation remain intact.
- Added focused regressions for subject-state precedence, invalid visibility, blocking conflicts, budget evidence, conditioning limits and unrelated-library retry. Early V5.2 CI 47822716957 and 47823019199 succeeded. Final exact-head combined CI remains to be checked.
- Roadmap and live acceptance procedure: ROADMAP-VISUAL-PRODUCTION-V5.2.md and docs/VISUAL-PRODUCTION-V5.2-ACCEPTANCE.md. No actual Mac/ComfyUI generation, empirically calibrated presets, tokenizer verification, main merge or Mac synchronization. Dedicated semantic repair proposal interface and some quality/compatibility refinements remain open.

## Visual Production V5.1 — source-review hardening (December 7, 2026)

- Implemented authoritative resolved framing/focus, explicit primary conditioning identity, merged-shot validation and protected manual state directions, shared reference suitability, independent/pure-text generation options, and retry-time visual-review leases.
- Narrowed dispatch dependency checks and introduced exact selected-reference dependency tracking with conservative approved-artwork reuse. Compiler V8 preserves semantic fragment requirements. Recovery options remain accessible after failed inspection, and optional full-frame pose guides use existing capability checks.
- Added regressions for rejected opening retry, pure text generation, resolved composition, manual direction retention, and unused alternative-reference revisions. Initial version assertion and unintended reference prerequisite failures were corrected. CI 47820743979 succeeded before the last shared resolver/dependency slice; final combined CI remains outstanding.
- See ROADMAP-VISUAL-PRODUCTION-V5.1.md for implementation boundaries. Live Mac/ComfyUI artwork acceptance unavailable; no main merge, local sync, artwork deletion or regeneration.

## Visual Production V5 — remaining implementation refinement (December 7, 2026)

- Combined previous CI 47814757127 passed. Extended structured state overrides (lighting, atmosphere, camera direction, perspective, continuity), normalized AI-authored occurrence indices and reconciled exact same-scope identities. Added stable occurrence artwork keys and exact historical positional aliases for compatible retained artwork.
- Added Scene Assets review/correction/outdated filters, distinct visual/technical status counts, navigation from preflight to frame requirements, and recorded local-image time and provider token usage by process without estimating missing measurements. Updated architecture, workflow, UI/UX and AI-provider documentation.
- CI 47816253899, 47816754852 and 47817034473 passed. New occurrence reuse and narrow-screen filter regressions and latest combined verification remain pending. No live generation, Mac sync, main merge or artwork deletion. Actual Mac artistic acceptance, comparative provider usage, exact tokenizer support and conditioning calibration remain unverified.

## Visual Production V5 — cross-phase implementation (December 7, 2026)

- Extended full-frame state direction to stable sequence-scoped occurrence IDs, preserving repeated timed states and retaining directions through explicit row edits and trimming. Legacy state IDs are deterministic until saved by the editor; no destructive migration.
- Added an independently inspectable effective visual specification, conservative checkpoint-specific formatting after routing, guided primary-identity reference selection, and explicit reference suitability diagnostics. Existing fast-mode reference policy remains available.
- Added dispatch-time revision protection, guided defaults for new Create Video drafts, required applicable visual assessments, read-only local capability preflight, and project-wide image budget / estimate evidence. Reduced redundant provider planning guidance. No AI inference, live artwork generation or user project writes performed.
- Regression coverage added for repeated state timing, occurrence identity, prompt formatting, guided dependencies, review applicability and changing production inputs during a queued sequence. CI 47813401485 and 47813532720 succeeded; CI 47813755559 typecheck/build passed but one existing cut-out test timed out (290 passed, 2 skipped). Final combined CI is outstanding.
- Phase details and limitations: ROADMAP-VISUAL-PRODUCTION-V5.md. Mac/ComfyUI capability measurements and After Hours artistic acceptance remain blocked by unavailable local workspace. No main merge or Mac synchronization.

## Visual Production V4 — integration hardening H: combined acceptance

- Hardening A–G implementation committed. Completed CI runs through D/E passed unit tests, typecheck and build but browser tests still failed (reference-confirmation wording and decorative SVG locators); Phase F corrected those causes, latest F/G/H combined verification remains pending.
- Extend the existing native HyperFrames repair fixture to preserve structured state-specific visibility/foreground through Creative Studio timing repair, prove visual rejection blocks shot/composition approval but not preview, then resolve review and test actual MP4 frame boundaries. Phone thumbnail tests check exact saved original, decoded image size and modal viewport. No new benchmark project or live generation.
- Update controlled local acceptance instructions. No access to Mac workspace, original After Hours records, installed node capability or actual artistically meaningful door-reveal output. No project edits, provider calls, model downloads, Mac sync or main merge.

## Visual Production V4 — integration hardening G: visual acceptance

- Failed exact-version visual assessment blocks final approval of shots using that image and dependent generation under the optional opening gate. Technical binding and preview remain available; revoke affected shot and composition approval without deleting artwork. Resolve by re-review, new candidate, or explicit exact-review acknowledgement with a recorded reason (not a visual pass). Re-approve the shot manually. Add backend regression and visual-assessment UI acknowledgement.
- CI pending. No local ComfyUI generation or project changes.

## Visual Production V4 — integration hardening F: prompt/reference conflict resolution

- State directions can replace or explicitly omit inherited composition, foreground, midground and background. New state framing supersedes inherited camera framing; explicit physical changes supersede mixed whole-shot artwork prose. Essential identity/lighting/style and state fragments are prioritized under prompt pressure; complete omissions remain explicit. Retain exact previous compiler keys when no newly authored override invalidates them. Add one-frame composition-only option with explicit consistency bypass, never silently disable identity conditioning.
- Correct thumbnail viewer decorative icon accessibility and reference confirmation wording for prior browser failures. Add prompt override regression. CI pending; actual ComfyUI calibration remains unavailable.

## Visual Production V4 — integration hardening D/E: readiness and recipe verification

- Shared generation prerequisite resolver provides opening gate, required references, explicit single-frame bypass and inspection diagnostics for direct/bulk routes. Budget applies to newly required slots rather than existing versions. Installed model/node capability and single-heavy-job safeguards remain in the common image engine.
- Inspected single-frame recipes include server-computed receipt over current plan/settings/references/bindings and exact resolved generation inputs. Reject changed receipts before dispatch; preserve inspected seed. Normal batch generation retains saved job recipes, provisional dependency resolution and actual dispatched graphs. Retry signatures now include bindings and library state conservatively. Added receipt regression; CI pending. No live provider requests or image generation.

## Visual Production V4 — integration hardening C: visual-state specification

- Add optional exact-state visible identity IDs, focus, framing, placement, expression, physical changes and visible text. Strict provider schema and AI direction prompt request these; old plans with absent directions remain valid. Preserve state directions through AI shot normalization. Validate against shot membership; explicit empty visible list differs from inherited membership. State compiler and reference readiness consume the selected visible identities. Manual editor supports choosing actual visible identities and exact text.
- Add regression for off-screen character exclusion, changed indicator text, and selective identity dependencies. CI pending; no live provider requests or artwork edits.

## Visual Production V4 — artwork thumbnail popup

- Extend shared full-size artwork viewer across reference review, saved reference versions, action states, comparison and contact sheet. Existing gallery/Frame Details now pass exact original and prepared assets and honor selected display. Click/tap opens saved image; Escape/Close, original/prepared and next/previous where appropriate. Compact responsive thumbnails are CSS-sized saved images, not new generated media.
- Correct two browser-test issues identified in Phase A: duplicate reference instructions require status-scoped locator; visual assessment select now has explicit accessible label. Add phone popup regression coverage, including exact source URL and close. CI pending.

## Visual Production V4 — integration hardening B: reference dependencies

- Full-frame keys include all enabled identity revisions and explicit reference/style asset versions, not only the primary sequence subject. Preserve legacy single-primary keys, keep unproven older multi-reference artwork in history instead of asserting its dependency currency. Record the dependency vector in new image metadata. Check actual selected library assets and prior-state source keys against current approvals; include library state in shot approval cache invalidation.
- Added multi-identity selective invalidation and style-revision test. Historical multi-reference evidence may be incomplete; no automatic regeneration or destructive migration. Phase A typecheck/build/unit suite passed, two browser locator regressions remained. CI pending.

## Visual Production V4 — integration hardening A: artwork lifecycle

- Baseline 6cae6d8 failed CI run 47786321512 (281 passed, one uniform-image test failure, two skips); corrected the fixture to separately exercise a genuinely uniform opaque image.
- Shared lifecycle distinguishes historical binding, technical approval, current candidates, known stale source lineage, visual review and per-image job state. Missing generation can replace stale-only candidates without deleting versions. Bulk approval cannot silently revive a revoked binding; explicitly reviewed current candidates can be approved. Known obsolete source candidates must be regenerated or have their source restored. Regression exercises replacement, regeneration, preparation and reapproval. Same-state source edits remain current when approved; cross-state obsolete source lineage remains invalidated.
- Client consumes server lifecycle, labels and counts. Visual review remains advisory until Phase G. Complete multi-identity/style revision lineage, unified readiness and actual Mac acceptance remain later phases. CI pending. No live generation, project edits or main merge.

## Visual Production V4 — acceptance coverage (phase 9)

- Phases 3–6 passed unit tests/typecheck/build; existing merged-main browser failures persisted until the Phase 8 UI integration. Phase 7 added semantic uncertainty categories; one exact count assertion failed, corrected to verify all seven categories and the uniform-image warning. Phase 8 verification pending.
- Added cross-style state-isolation regressions, phone visual assessment persistence/no-generation test, and native playback fixture coverage for preservation instructions surviving a timing repair. See docs/VISUAL-PRODUCTION-V4-ACCEPTANCE.md for the controlled Mac acceptance sequence. CI pending.
- All nine phases have implementation work on the feature branch. Actual installed ComfyUI capabilities, original After Hours metadata, artistic calibration and real shot acceptance remain unverified. No live image generation, provider inference, project edits, Mac sync or main merge.

## Visual Production V4 — production workspace integration (phase 8)

- Present exact saved candidate visual assessment and recorded generation evidence in Frame Details and Scene Assets, including current state, conditioning, source, effective prompt and confirmed workflow JSON. Unknown historical workflow remains unknown. No automatic approval or regeneration.
- Restore reference-review navigation and scoped heading/accessibility, clarify missing-reference and artwork counts, and keep no-missing reference feedback. Phase 4/5 CI passed unit tests/typecheck/build and resolved the missing-reference-after-approval regression; four preexisting browser regressions were stale/missing control names/navigation. UI integration targets these while preserving reference readiness logic. CI pending.

## Visual Production V4 — separate visual acceptance records (phase 7)

- Add conservative sampled uniform/blank artwork warnings; keep exact/near duplicate signals and distinguish pixel checks from subjective image quality. No inference or AI requests.
- Add explicit human assessment with composition, state, identity, environment, framing, progression, reference leakage, cropping and visible-text checks. Store per candidate and current visual recipe, reject stale or incomplete review, do not alter technical binding or other versions. Imported/older artwork is unreviewed until explicitly assessed. API tests added; UI next. CI pending.

## Visual Production V4 — authored visual state progression (phase 6)

- Add optional manual per-state change magnitude and preservation directions, keyed to exact authored descriptions rather than timing or position. The existing full-frame pose schedule remains authoritative. Use the directions for the current frame only; keep historical media and do not reuse old keys when new preservation text changes the recipe. Add Creative Studio controls and targeted tests. No automatic interpolator or new AI calls. CI pending.

## Visual Production V4 — adaptive continuity and dispatch evidence (phase 5)

- Complete shots use a state-change policy rather than action regexes. Unknown magnitude permits more meaningful change; explicit subtle/structural/new composition and denoise remain available. Defaults are not calibrated on the actual Mac. No automatic interpolation or live generation.
- Persist exact finalized graph by prompt ID before dispatch, distinguish accepted evidence from unknown history, preserve resolved provisional source and graph on completed results. Inspector exposes change magnitude and rationale; tests added. CI pending.

## Visual Production V4 — optional opening-frame approval (phase 4)

- Add validated opt-in opening-frame gate; legacy projects retain batch mode by default. Gate all missing/deferred full-frame states server-side, including direct targeted generation, while preview inspection remains read-only. Opening candidates must be prepared and explicitly approved. A bulk replacement queues only the opening while deferring dependents; no existing approval/media is automatically removed. Surface eligible/deferred image counts and use only approved sources in guided continuation.
- Correct missing-only readiness for requirements not synchronized yet, and accept stable scoped reference keys to generate such rows after sync. Add synthetic gate regression. CI pending; no live provider/image calls or main merge.

## Visual Production V4 — composition-first prompt compilation (phase 3)

- Phase 1 unit tests/typecheck/build passed, with five merged-main browser regressions involving V3 reference readiness/UI (run 47782535406). Phase 2 typecheck/build passed but the mock environment style capability was missing; explicitly declare it in the positive test while retaining rejection coverage (run 47783041900).
- Add a full-frame compiler that prioritizes authored current visual state, composition, framing and placement, then visual identities, environment, continuity and style. Preserve complete fragments, record omissions, reject missing essential fragments unless a user explicitly corrects the prompt. Do not feed the entire animated action into every image. Exact visible text retains punctuation and avoids the default unwanted-text negative; legibility remains unverified, and authored conflicts are reported. Explicit visual focus can override heuristic reference ranking.
- Preserve old compiler fingerprints as aliases and do not regenerate saved media. Add targeted synthetic tests. CI pending; real project metadata and ComfyUI artistic results remain unavailable.

## Visual Production V4 — purpose-aware reference conditioning (phase 2)

- Automatic full-frame character/object conditioning uses conservative weights and a delayed bounded sampling window; environment references retain style guidance. Explicit overrides and legacy isolated asset recipes remain available. The second style reference is not silently discarded when an environment identity is selected.
- Actual graph consumes the weight/window; inspect capability for style transfer before dispatch. Expose purpose, parameters and limitations in the existing inspector. Add graph and policy regression tests. These are uncalibrated defaults, not proof of improved output or isolated identity. Live ComfyUI/After Hours evidence remains unavailable; no generation or model downloads. CI pending.

## Visual Production V4 — baseline investigation (phase 1)

- Main baseline cb30a34c. Recorded the supplied 28-second preview observations and current source-level failure mechanisms, without inventing actual generation parameters.
- Added read-only project-scoped local evidence collector and synthetic SQLite test separating recorded job recipes from result metadata; unknown finalized graphs remain unknown.
- Phase 1 CI pending. Actual After Hours workspace, generation metadata and installed ComfyUI capabilities unavailable; live acceptance remains blocked. No generation, project edits or main merge.

## Creative Studio V3 — mobile repair acceptance (phase 8)

- Phase 7 CI run 47760402725 passed: 268 unit tests, 2 platform-dependent skips, 13 mocked browser tests, browser smoke test and native HyperFrames repair test. The synthetic 3-second, 90-frame MP4 matched the sampled browser states including the repaired final-state boundary. Historical fingerprint regression passed.
- Improve repair results with original/resolved/remaining counts, modified scene/shot counts, zero AI usage and honest downstream review guidance. Add an indeterminate bulk checkbox and mobile wrapping for long repair details.
- Extend the existing browser suite to exercise preview, cancel, partial selection, repeated repair, saved draft versions, no automatic approval and no additional provider requests on a phone viewport. Phase 8 CI pending.
- Actual Mac/After Hours data unavailable. No actual project visual quality claim or automatic historical ID renaming. No main merge.

## Creative Studio V3 — historical artwork and native acceptance (phase 7)

- Phase 6 CI run 47759647551 passed typecheck, build, unit and mocked browser suites, including injected database rollback, stale receipt protection and downstream selective reapproval/export gate tests.
- Added conservative read-only adoption of historical full-frame pose timestamp keys using up to 30 retained approved snapshots. Recompute the entire current legacy recipe with the old pose text; require the exact ordered visual descriptions, scope and current reference revision. Existing bindings, history and metadata are not rewritten. Missing historical evidence remains a limitation.
- Added a historical fingerprint regression and a real HyperFrames render/browser scrub acceptance test using three synthetic color plates and repaired timestamps. CI runs it in the existing isolated loopback namespace. No AI generation or new benchmark project.
- Phase 7 CI passed (run 47760402725); actual Mac project and artistic quality remain unverified. No merge to main.

## Creative Studio V3 — integration hardening (phase 6)

- Phase 5 run 47759145011 passed typecheck/build but failed two unit regressions: the motion fixture lacked playback speed/transition, and the new downstream test omitted the required preview scope. Supplied the missing fields without weakening the assertions.
- Bind local repair receipts to the project context, reviewed blockers and exact offered edits. Verify the selected proposal again and confirm the draft/context inside the write transaction. Added synthetic persistence-failure rollback and stale-context tests.
- Phase 6 CI pending. Actual After Hours project, historical compiler fingerprint reuse across timestamp changes and native visual export acceptance remain unverified. No automatic AI calls, artwork regeneration or main merge.

## Creative Studio V3 — authoritative motion coverage (phase 5)

- Phase 4 CI run 47758120949 passed typecheck, build, unit and mocked browser suites.
- Extracted the existing occurrence evaluator into shared playback code; server callers keep the existing exported interface. Corrected interior repeating-event offsets without shifting interval boundaries.
- Creative review, motion requirements and animation compilation recompute temporal coverage from the current schedule rather than trusting persisted coverage flags. Complete frames must have real presentation intervals; native frame actions use the existing action scheduling evaluator. Preserve the creative/production boundary: unresolved movement is a readiness issue, not an automatic creative blocker.
- Explicit plan validation refreshes derived coverage; ordinary review remains non-mutating. A linked sequence's timing does not prove semantic motion or artwork quality. No new AI dispatch or regeneration.
- Added synthetic coverage, cycle-event and downstream approval regression tests. Phase 5 CI pending; real After Hours data, visual export acceptance and historical compiler fingerprint adoption remain unverified.

## Creative Studio V3 — identity reference reconciliation (phase 4)

- Phase 3 CI run 47757201203 passed type checking, production build, unit tests and mocked browser suites.
- Added one grouped, revision-bound repair for explicit, exact registered identity aliases in existing scene/shot membership, dialogue, sequence, action and motion-intent references. Case/whitespace normalization is allowed, but fuzzy matches, out-of-scope identities, role changes and ambiguous names remain manual. Existing identity IDs and approved reference media are not rewritten.
- Reused the alias resolver in AI-generated shot membership and dialogue normalization. Duplicate persistent scene/shot/sequence/action IDs and duplicate motion-intent IDs now have explicit review blockers. New generated sequences sharing an ID can be remapped only where shot-local links are unambiguous; ambiguous same-shot links are rejected. Automatic renaming of historical IDs remains deliberately disabled because external media/approval lineage cannot be inferred safely.
- Added synthetic API and unit regression tests for grouped alias repair, duplicate detection, ambiguous/wrong-role references, and generation-time scoped remapping. Updated the 12-pose fixture to use globally unique shot IDs.
- Phase 4 CI pending. The actual After Hours draft, historical asset lineage and downstream playback/export acceptance remain unverified. Further structured-action recovery and derived coverage refresh remain open.

## Creative Studio V3 — action clock and derived-field repair (phase 3)

- Phase 2 CI run 47756286915 passed typecheck, production build, unit tests and mocked browser suites.
- Use shared wall-clock millisecond conversion for non-looping action validation and playback, so fractional-speed rounding is accepted only when the evaluated endpoint fits. Real overruns remain errors.
- Extend Fix All Blockers to invalid complete-shot image-count hints and zero speed on explicitly static held intervals, with shared normalization helpers and field-level preview. No moving action or authored identity is guessed.
- Historical partial structural corrections compare pre/post validation issues and reject newly revealed errors or unverifiable selected technical fixes. Strict ordinary draft save and approval remain in place.
- Added synthetic action clock and historical draft repair regression tests. Phase 3 CI pending; actual After Hours data, identity alias repairs, broader action repairs, export/approval integration and historical artwork fingerprint acceptance remain open.

## Creative Studio V3 — grouped repair and classification (phase 2)

- Phase 1 CI run 47755554460 passed typecheck, production build, unit tests and mocked browser suites.
- Extended the existing pure timing repair to normalize negligible floating-point boundary drift; grouped first/final corrections within the same pose sequence. Non-negligible overruns, duplicate states and ambiguous clocks are not guessed.
- Added stable issue identifiers, explicit repairability categories and shared counts in Review & Approval. The confirmation lists unresolved blockers and every changed field. No additional provider path.
- Added API regression for partial selection, confirmation, invalid/stale proposals, previous version preservation, zero provider requests, idempotent rescanning and matching current compiled artwork fingerprints across timing-only changes. These are synthetic fixtures, not the saved After Hours draft.
- Phase 2 CI is pending. Further repair rules for structured action timing, uniquely resolvable identity/ID errors, and derived fields remain to be designed against existing validators. Actual Mac project, visual acceptance, and legacy fingerprint reuse remain unverified.

## Creative Studio V3 — local final-pose repair (phase 1)

- Added a shared, non-mutating final-pose boundary repair for unambiguous full-frame sequences, checking visibility at 24 and 30 fps using the shared frame evaluator. AI shot normalization reuses it. Ambiguous overruns, loops and other blockers are deliberately left for review.
- Review & Approval now reports invalid full-frame pose timing as blocking and offers a revision-bound Fix All Blockers timing preview with selectable changes. Apply validates the exact proposed draft and rejects new blockers; versioned persistence keeps history. No image or provider dispatch is performed by the repair endpoint.
- Added synthetic twelve-shot, short-hold and ambiguous-timing tests. CI/typecheck/build and real Mac draft verification remain pending. The original After Hours draft is not available through GitHub. Broader blocker repair categories and full downstream acceptance remain open; see ROADMAP-CREATIVE-STUDIO-V3.md. No changes to main or existing projects.

## Endpoint pose timing and approval parity — 2026-12-07

- Shared sequence readiness now marks concrete pose scheduling failures as Blocking in Creative Review, matching the artwork planner invoked by approval. Missing artwork and speculative artistic capability still do not block creative approval. Endpoint poses explain their zero screen time and identify the affected scene/shot/sequence.
- AI normalization corrects only otherwise ordered, explicitly timed pose lists whose final timestamp equals the sequence end. The final pose receives up to a half-second hold (bounded by half the previous-state gap); authored shot/sequence durations stay unchanged. Ambiguous or too-tight timelines remain blocked. Saved response preview lists pose corrections before import; no provider request is needed.
- Verified the 7-second/8-second endpoint cases against review and planning, preserved the input and confirmed the repaired draft clears both. Targeted suites: 62 passed, one macOS-only test skipped; typecheck/build/diff check passed. Existing chunk advisory remains. The actual 12-shot Mac draft was not accessed or modified.

## Rendering thumbnail accuracy — 2026-12-07

- Replaced all 18 schematic previews with licensed photographic/artistic examples matching the existing technique guidance: photography, digital painting, CGI, ink work, anime/cartoon illustration, watercolor, vector, clay, pixel and paper artwork. Sources include Wikimedia Commons and Pexels; author/license/source/crop/checksum records are bundled in public/rendering-styles/sources.json and human-readable credits.html. Each adapted thumbnail retains its source license.
- Standardized 640×360 crops and local optimized WebP payloads within existing SVG asset paths. Reviewed a contact sheet and adjusted portrait crops for face readability. The selector links to local credits and explains that examples do not guarantee checkpoint results. Stored style values, generation guidance, checkpoint recommendations and selection behavior are unchanged.
- Verified all 18 mappings, licenses and checksums; typecheck, production build and the focused 18-style mapping/compilation test passed. Desktop (1440px) and mobile (390px) browser checks passed for all image decodes, selection, expansion and overflow. Build retains its existing chunk advisory. No ComfyUI, AI generation, models or paid services were used.

## Rendering style library and selector — 2026-12-07

- Centralized 18 rendering techniques in a versioned registry, preserving the original six stored names. Creative Studio uses the existing SampleGrid with six featured styles and three expandable categories. Bundled original schematic thumbnails are technique previews, not verified model-output samples.
- Connected registry guidance to creative requests, reference and full-frame image prompts, negative conditioning, model recommendations, style compatibility checks and new result metadata. Recorded style changes mark reference compatibility stale while preserving media and versions. Explicit checkpoint overrides remain validated.
- Verified 48 focused tests, typecheck, production build, and desktop/mobile selection checks at 1440 and 390 pixels including all thumbnail decodes. Build retains the existing bundle advisory. No live model generation, provider request or project changes. Artistic output across the 18 styles is unverified.

## Shot-aware reference selection — 2026-12-07

- Added derived framing/current-state/visible-identity context to full-frame planner rows. Reference selection now resolves approved references for visible subjects instead of defaulting to the first reference or primary environment. Character/environment consistency settings are independently applied; explicit user choices remain explicit.
- Selection and omission reasons are shown in the generation inspector and saved with new image results, alongside the current one-identity-image limitation. Existing reference/media versions remain intact.
- Verified 33 image-generation tests, typecheck and production build. Historical After Hours metadata is unavailable here; no live generation or project changes. Structured compiler/state isolation, opening-frame gate, exact text and finalized workflow metadata remain open in the V2 roadmap. This is a bounded baseline/reference-selection slice, not completion of V2.

## Reference selection layout — 2026-12-07

- Applied the supplied Project Selection layout: scoped identity attention rows, six artwork/reference status counts, counted generate-all/missing/updated buttons and a disabled artwork action with its reference explanation.
- Identity rows open the existing reference workspace focused on the selected identity. Generation continues through the existing scoped, confirmed job operations. Counts use backend readiness rows; no illustrative values are hardcoded.
- Typecheck, production build and diff check passed. The existing bundle-size advisory remains. CSS adapts to mobile widths; mobile browser visual acceptance remains unverified. No provider requests, image generation or project data changes.

## Reference readiness synchronization — 2026-12-07

- Synced feature/visual-production-v3 with main 7f86a0e. Removed historical-image existence as the missing-reference test; backend status now follows identity revision, approved availability, candidate inspection and failure state.
- Full-frame blockers include shot character, environment and required object dependencies. Scoped summaries and identity cards use backend status; missing, updated and all-required generation controls skip compatible pending candidates. Existing reference history is preserved.
- Verified 31 image-generation tests, typecheck and build. Added Night Office Tower/Mateo regression: one outdated plus one missing reference yields two blockers. No live ComfyUI/provider requests or project changes. Remaining controls and verification gaps are tracked in ROADMAP-VISUAL-PRODUCTION-V3.md; this is not full feature completion.

## Shot duration normalization handoff — 2026-12-07

- Fixed validateShot dropping sourceSeconds supplied by scene duration normalization. The existing repairShot conversion now receives the original shot duration and scales dependent action intervals, progression, visual states, transitions, cycles, motion and sequence pose times together.
- Added full-plan regression cases for 7→5 and 8→6 second shots, covering action/state/pose conversion, source preservation and strict reopening of the saved draft. These use synthetic fixture data matching the reported duration changes; the original failed Mac response was not accessed here.
- Verification: 27 action tests and 14 Creative V2 API tests passed; TypeScript typecheck passed. No provider request or saved project changes. This corrects a missing handoff rather than expanding the bounded overrun heuristic.

## Full-frame shot composition and continuity — 2026-12-07

- Shot composition, description and camera direction now lead full-frame artwork prompts before shared location identity text. Automatic Background references used for complete shots guide style at reduced strength; an explicitly selected reference retains its requested structural conditioning.
- Opening doors, revealing a new view and unfolding a document use stronger image-to-image conditioning when a prior frame exists. Replacing an approved source frame marks approved image descendants that were conditioned on the old source as needing review, while preserving their artwork versions.
- Verification: 30 image-generation tests passed, including prompt priority, automatic/explicit reference handling, structural frame change and dependent approval invalidation. Typecheck and production build passed. The build retains its existing large-chunk advisory. No live ComfyUI request or project data changes were made. The Elevator to Nowhere images are on the Mac, so visual acceptance of the corrected shot remains open.

## Registered subject/category reconciliation — 2026-12-06

- AI object/environment actions reconcile their category against a uniquely registered object/environment subject. Generic object/environment channels follow the resolved category; unknown or ambiguous channels still fail. Known misplaced details remain in the description, and reconciliation is recorded as a review note.
- Manual edits remain strict. Character subjects are not reinterpreted as environments, missing identities are not invented, and multiple matching registries do not cause automatic category changes.
- Verification: 40 focused action and Creative V2 API tests passed; TypeScript typecheck and diff check passed. No provider calls or saved project changes. The reported Mac response and the exact channel of “Button lights alone” were unavailable, so complete recovery remains unverified.

## Bounded AI schedule normalization — 2026-12-06

- Corrected cycle fitting to scale visual-state timestamps and transition durations together with action intervals and progression.
- AI full-frame schedules starting at zero can reconcile a maximum 20% duration overrun by fitting all interval actions together. Action order and relative overlaps are retained, dependent times scale together, and each action records a pacing review note. Partial-shot schedules, event collections, larger overruns, manual edits and legacy layered sequences remain strict.
- Verification: 25 action tests and 14 Creative V2 API tests passed; TypeScript typecheck passed. Includes source preservation, downstream manual round-trip and rejection of larger/legacy overruns. No provider calls or project data changes. The reported saved Mac response was unavailable and its recovery is unverified.

## AI action detail and final-pose recovery — 2026-12-06

- AI actions with known detail fields from another category retain those fields in the action description while valid category details remain structured. Manual action edits still reject misplaced fields.
- An AI frame action whose final visual state lands exactly at its action end moves that state 0.1 seconds earlier, or by one quarter of a shorter action, only when it remains after the preceding state. This lets the final pose appear in output frames without changing the action duration. Ambiguous timing remains subject to validation.
- Focused action tests: 24 passed. TypeScript typecheck and diff check passed. No provider request, artwork generation, or project data change was made; the reported saved response has not been imported here.

## AI frame-state recovery — 2026-12-06

- For AI-generated frame actions with an explicit empty visual-state list, derive ordered, visible states from distinct initial, progression and final descriptions when the action interval can show them. Keep manually edited actions strict and leave ambiguous or too-short actions blocked.
- Existing actions without an explicit visual-state list retain their established artwork requirement behavior. Focused action tests: 23 passed; TypeScript typecheck and diff check passed. No provider request or saved project data was changed. The reported 200-second response remains on the user's Mac and has not been recovered here.

## Creative plan timing and local recovery — 2026-12-06

- Rebase unambiguously shot-relative action intervals onto the sequence clock before timing validation. Preserve elapsed visual-state times and reject ambiguous non-cycle timing rather than compressing the action. A static hold can normalize an AI-generated zero speed; moving and manually authored actions remain strict.
- Report independent action/sequence/shot issues together. Jobs can preview a saved response, show timing corrections, and validate advanced local edits before importing as a draft. Applying a reviewed edit checks the candidate and draft revision again; no provider request is sent.
- Existing targeted repair and approval workflows remain separate. This does not make every malformed provider response repairable, and draft validation is not artistic or production approval.

# Development progress
## Saved-result recovery eligibility — 2026-12-06

- Inspected the newer rejected Elevator to Nowhere response. It contains two elevator-door actions marked as objects while referencing the environment, a frame action with only one visual state, five scenes totaling 126 seconds for a 90-second brief, and one shot in each of the first four scenes despite a four-shot setting. This response cannot be recovered through the narrow local repair without changing the plan substantially; no project data or AI provider was touched.
- Job history now offers "Use saved AI result" only when the complete stored response passes current validation and can be saved. For an invalid stored response it shows the recovery error in job details. A focused API test covers both recoverable and unrecoverable responses; all 14 creative API tests, TypeScript validation, production build, and the live eligibility check passed.

## Rejected creative plan recovery — 2026-12-06

- Diagnosed the saved 90-second Elevator to Nowhere response: an action from 2–5 seconds used shot-relative visual-state times 2 and 5 instead of action-relative 0 and 3. AI validation now rebases only this unambiguous interval pattern. Manually authored timing remains strict.
- Added a local "Use saved AI result" action to failed creative plan jobs. It revalidates the stored response against the unchanged draft and project, saves a new draft version without a provider request, and preserves the existing retry action. A stale project or response still fails without changing the draft.
- The rejected response validated in memory as 3 scenes and 12 shots after the timing fix, then was recovered locally as draft version 4 for The Elevator to Nowhere. Nine shots have fewer than the selected three actions, so Review will block approval until those actions are planned. No live AI request or artwork generation was made.
- Verification: action tests (20), creative API tests (14), TypeScript typecheck, production build, and local app response passed. The production build retains its existing large-chunk advisory.

## Creative action count control and identity repair — 2026-12-06

- Added Format choices for AI-decided, at least two, or at least three distinct structured actions per shot in sequence plans. The creative prompt requests the selected minimum, and review flags each short shot before approval while keeping the generated draft available for manual editing. Visual states remain separate from action count.
- AI response normalization removes an unused character-roster copy of the same named prop or environment only when the identity ID also matches. Referenced or ambiguous duplicates still fail validation; manual draft saves remain strict.
- Verification: focused planning/action tests and local creative API tests passed, TypeScript typecheck and production build passed. No AI request, artwork generation, or saved project data change was made.

## Creative plan state-count validation fix — 2026-12-05

- Aligned the AI-facing sequence output schema with the existing server contract: `frames` sequences require at least two distinct pose strings, while static sequences may keep an empty pose list. The schema now also communicates the existing 24-pose maximum. Strengthened the sequence prompt to explain when to choose `frames` versus `static`; server validation remains authoritative.
- Corrected the job detail wording: failed validation after a provider result no longer appears as though the provider never finished. Codex's model name remains unavailable when Codex does not report it.
- Verification: full `npm test` passed (229 passed, 2 platform-dependent skips), `npm run typecheck`, production build, and Ajv schema behavior checks passed. No provider request or plan generation was run. The build reports the existing large-chunk advisory.

## V6 Phase 2 — full-frame workspace retirement slice — 2026-12-05

- On `feature/super-simple` (source archive `backup/legacy-production` at `d048187a0e250eef043b508d10ffd917fe8a7c01`), removed cutout editing/refinement, layer attachment, and landmark/face-overlay controls from the active full-frame production and reference workspaces. Removed the now-unreferenced cutout eraser component and its styles. Artwork/version history, preparation, approval, generation, timing, rendering, and stored candidate metadata remain intact.
- Updated the sequence browser regression to confirm earlier artwork versions remain accessible while cutout and face/hand overlay tools are absent. `npm run typecheck`, `npm run build`, `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser`, and `git diff --check` passed (workflow checks plus 13 browser tests). Unit tests were not rerun for this client-only slice. Build retains the existing large-chunk advisory.
- Phase 2 remains in progress: server-side legacy routes/data structures still need dependency review. The Cloud workspace has no configured `WANDERER_DATA_DIR` or project database, so the authorized data cleanup cannot be performed here. No project database or media was modified.

## V6 Phase 0 source archive and Phase 1 review — 2026-12-05

- Created and pushed `backup/legacy-production` at the exact pre-simplification baseline `d048187a0e250eef043b508d10ffd917fe8a7c01`. This branch preserves source and lockfiles, not project data. The remote `main` still points to the pinned baseline; `develop` is `fab32af01a453158d5075b7a0e4e36d5f7fd3a98`. The implementation branch is `feature/super-simple` at `89f15b736d8868e8fda45772e5894b034b3ef4af` before this documentation update. Its worktree was clean before V6 edits.
- Source inspection: full-frame coverage is an existing `fullFrame` path in the sequence planner/readiness/assembly pipeline. The active code also still has a legacy scene-picture workflow, a production-format selector, layered/rig sequence methods and a separate Motion Editor. These are the Phase 2 retirement candidates; shared asset/version, timing, preview, audio/effects, jobs, and HyperFrames paths must be dependency-checked before removal. No second renderer was identified.
- Database inventory: `WANDERER_DATA_DIR` is unset, `/workspace/Wanderer/workspace` is absent, and no SQLite database file was found in the checkout. Following the user's authorization, legacy project records/media may be removed while preserving global settings, but there was no database target to clean. No project data was modified.
- Schema/dependency evidence: SQLite migrations currently reach `PRAGMA user_version=3`; creative plans use schema v2 and structured actions schema v1. Current runtime dependencies include React, Vite, Node/SQLite, HyperFrames, GSAP, and existing image/AI adapters; no dependency was removed in this source-only phase.
- Updated the V6 roadmap and cross-references while preserving the V5.1 roadmap as `ROADMAP-PRODUCTION-SIMPLIFICATION-V5.1.md`. Targeted Phase 1 regressions passed: `node --test tests/full-frame-production.test.mjs tests/sequences-v3.test.mjs tests/creative-approval-boundary.test.mjs tests/sequence-cuts.test.mjs` — 24 passed, 0 failed. Earlier full-suite result on this branch: 228 passed, 2 platform-dependent skips; typecheck, build and browser suite also passed before these documentation-only edits.
- Phase 0 source archive is complete; project DB cleanup is pending an available data root (none is mounted here). Phase 1 coverage and open-ended creative validation are implemented and fixture-verified. Phase 2 legacy retirement has not started. No merge or PR was created; reconcile `main` and `develop` before PR.

## Open-ended movement plan validation — 2026-12-05

- Removed the AI-plan validation error that required structured action phases for every meaningful movement sequence. Natural movement direction can now survive plan validation without an action record; actual artwork, timing, and renderer readiness remain handled by the existing production checks.
- Added an AI-path regression test for a movement description with no structured action phases. Verification: `node --test tests/sequences-v3.test.mjs` passed (12/12); `npm test` passed (228 passed, 2 platform-dependent skips, 0 failed).

## Creative Studio quality labels — 2026-12-05

- Clarified Research & Ideas quality controls: **Production quality target** guides the creative plan; **Image generation quality** selects the ComfyUI preset and animated-shot image-count cap. The inherited option is now labeled **Match production quality**, with helper copy explaining the relationship. Saved setting values and generation behavior are unchanged.
- Added browser assertions for the labels and inherited default. Verification: `npm run typecheck`, `npm run build` (existing large-chunk advisory), and `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed; 13 sequence-control browser tests passed.

## Production Simplification V5.1 — continued implementation — 2026-12-05

- Continued after the Phase 1 review checkpoint under the user's explicit instruction to proceed through all phases without pausing. The actual implementation completed the bounded Phase 1 slices, partial Phase 2 shot-first Creative Studio presentation, Phase 3 continuity prompt inheritance, Phase 4 full-frame requirements through the existing ComfyUI planner, and Phase 5 coverage/timing through the existing evaluator and HyperFrames assembly. Existing compose/export, jobs and providers were retained; no competing architecture was added.
- Phase 6: shot summaries, visible movement instructions and collapsed Advanced Production Details are implemented. References / Artwork / Animation / Scene Preview are the four primary workspaces; secondary artwork preparation, history and approval tools are collapsed by default. Desktop/mobile browser coverage passes. Later-stage composition/export reuse existing functionality; no new sample production or artwork was made, per V5.1 exclusions.
- New projects now default to full-frame sequence planning; users may still select the legacy scene plan. Existing stored project formats are preserved without migration. New sequence-mode scenes and shots begin with one complete still-image requirement, so manual additions follow the new production path.
- Verification on this branch: `npm test` — 227 passed, 0 failed, 2 platform-dependent skips; `npm run typecheck` passed; `npm run build` passed (Vite reports the >500 kB JS chunk advisory); `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed, including 13 sequence-control tests at desktop/mobile sizes; `git diff --check` passed. The full test suite required local network access for its in-process server fixtures. A follow-up browser run fixed a race in the test helper by waiting for the collapsed tools disclosure to render before opening it.
- Updated old assertions to reflect open-ended creative approval and the distinction between plan approval and production preview readiness. The Mac workspace is still unavailable: no real project backup/restore, live ComfyUI run, live AI call, actual production render, or human artistic review occurred. Technical fixtures do not establish artistic consistency or natural movement.
- Phase status: Phase 1A–1E complete; Phase 2 is substantially implemented but not a wholesale Creative Studio redesign; Phases 3–5 use the existing prompt, artwork planner, timing evaluator and renderer paths with fixture verification; Phase 6 has the four primary workspaces and collapsed secondary controls. Phases 7–8 retain the existing composition/export implementation without a new live render. Phase 9 technical verification passes. Real-project recovery, live ComfyUI/provider execution, full project compatibility on the Mac, and human artistic review remain unverified or deferred.
- No commit or PR was created; no merge was performed. The implementation remains on `feature/super-simple` for diff review and PR preparation against `develop` after `main`/`develop` divergence is reconciled.

## Production Simplification V5.1 — Phase 1B — 2026-12-04

- Implemented full-frame still and animated-state coverage through the existing sequence planner, readiness validation, shared timing evaluator and HyperFrames assembly path. A Still Shot holds its complete image; Animated Shot state times are validated, and the final image holds through the shot end. Legacy layered backgrounds retain their prior coverage behavior.
- Full-frame artwork planning now carries shot composition and applicable character/object/environment/style references into prompts, fingerprints the full-frame production specification, and avoids duplicate action-isolated image requirements for complete-frame shots. Existing ComfyUI and asset-approval paths remain in use.
- Added targeted fixture coverage for full-frame stills, invalid/missing coverage, timed animated states, too-short states at output FPS, final-state hold, missing approved artwork, prompt identity/reference inheritance, no duplicate action artwork, and legacy layered coverage. Existing event timestamp rebasing and cross-sequence dependency remapping fixes remain included on this branch.
- Verification: `node --test tests/full-frame-production.test.mjs tests/sequence-cuts.test.mjs tests/action-playback.test.mjs` — 3 files passed, 0 failed. `node --check` passed for changed server modules. `git diff --check` passed. Typecheck/full suite could not be run because dependencies (`node_modules`, including TypeScript/esbuild) are unavailable; dependencies were not installed.
- No live ComfyUI, AI, production database, approved artwork, or renderer operation was performed. Real Mac backup/restore and real-project compatibility remain deferred because the workspace is not mounted.
- Modified for this phase: `app/shared/sequences.ts`, `app/shared/production-capabilities.ts`, `app/shared/sequence-readiness.ts`, `app/server/creative/sequences.mjs`, `app/server/creative/schema.mjs`, `app/server/sequence/assets.mjs`, `app/server/sequence/assemble.mjs`, `tests/full-frame-production.test.mjs`, `tests/sequence-cuts.test.mjs`, `ROADMAP-PRODUCTION-SIMPLIFICATION.md`, `ROADMAP.md`, and this log. No existing project data was modified.
- At this checkpoint, Phase 1B was complete; the user subsequently authorized continuing through the remaining Phase 1 slices, recorded below.

## Production Simplification V5.1 — Phase 1C–1E — 2026-12-05

- Creative movement direction is now open text in the legacy motion fields and motion-intent type. AI planning prompts preserve requested movement, allow full-frame states without mandatory structured-action records, and use `unsupported` only to describe execution needs without changing story intent. Unsupported or unresolved motion, camera, references, asset requirements and sequence readiness are labeled **Unverified** during creative review; malformed identities, factual source requirements, scene/shot timing, and actual execution validation remain enforced.
- Creative approval no longer demands a predefined movement taxonomy, a matching executable action for each required intent, or artwork/animation readiness. The existing asset planner still compiles the plan, and the selected renderer now fails explicitly for an unsupported camera preset instead of silently rendering it as static.
- Phase 1D source review found no confirmed duplicate planner, asset manager, animation engine or renderer to consolidate. Existing authorities were retained; no architectural duplication was added. Phase 1E removed the obsolete unsupported-requirement branch from creative review while retaining truthful unverified reporting.
- Added a focused approval-boundary regression test for arbitrary movement direction, unresolved animation coverage, and structural timing remaining blocking. Updated existing assertions for the new review classification and revised planning prompt.
- Verification: `npm run typecheck` passed. `node tests/creative-v2.test.mjs` passed (11/11); `node tests/production-capability.test.mjs` passed (6/6); targeted creative approval, full-frame production, sequence-cut and action-playback tests passed (4 files, 0 failures). Server syntax checks and `git diff --check` passed. Integration tests needed local-network permission and passed on the permitted rerun.
- A lockfile-based `npm ci --omit=optional` installed test/build dependencies into ignored `node_modules`; no tracked dependency manifest changed. No AI/provider, ComfyUI, real project database, approved artwork or production rendering was used. Mac backup/restore remains deferred.
- Phase 1 implementation files include the Phase 1B list above plus `app/client/creative-story-v2.tsx`, `app/shared/creative-v2.ts`, `app/shared/motion-intent.ts`, `app/shared/creative-review.ts`, `app/server/creative/production.mjs`, `app/server/creative/motion-intent.mjs`, `app/server/creative/repair.mjs`, `app/server/creative/engine.mjs`, `tests/creative-approval-boundary.test.mjs`, and updates to `tests/creative-v2.test.mjs` and `tests/production-capability.test.mjs`.
- **Checkpoint:** Phase 1A–1E implementation is complete on `feature/super-simple`. Work continued after this checkpoint at the user's explicit direction. Real-project compatibility remains unverified because the Mac workspace is unavailable.

## Production Simplification V2 planning — 2026-12-04

- Added `ROADMAP-PRODUCTION-SIMPLIFICATION.md` as a documentation-only extension of the prompt-driven production roadmap. Updated `ROADMAP.md` to identify its historical scope and link the proposal; current implementation evidence remains tracked in this file and specialized roadmaps.
- Read-only source review confirmed the existing capability checks in `app/shared/production-capabilities.ts` and `app/shared/sequence-readiness.ts`, plus `PRODUCTION-CAPABILITY-AWARENESS.md`, automated tests and a sanitized fixture. The proposal reuses this mechanism and distinguishes technical checks, fixture renders, live production and artistic acceptance.
- Refreshed checkout observed on branch `work` at `d048187a0e250eef043b508d10ffd917fe8a7c01`, clean before this documentation change. Local `main`/`develop` refs are absent. Remote refs could not be read because the configured proxy was unreachable; branch divergence remains unverified.
- No application code, production database, project data, approved artwork, provider or renderer was changed or invoked during this documentation review.
- After separate Phase 0B authorization, checked the configured data location: `WANDERER_DATA_DIR` is unset, the default `/workspace/Wanderer/workspace` directory is absent, and no SQLite project database or Mac `/Users` volume is mounted in this cloud environment. No representative project was available to back up or restore; production data was not copied or touched. The configured proxy also blocks `git ls-remote`, so remote `main` and `develop` remain unknown.
- Baseline test attempt on Node v24.22.3: `tests/action-playback.test.mjs` passed; `tests/production-capability.test.mjs` and `tests/sequence-production.test.mjs` could not load because `esbuild` is missing from the uninstalled `node_modules`. Dependencies were not installed because network access is unavailable. No production rendering, live AI or ComfyUI operation was attempted.
- The user authorized all phases and explicitly deferred real-project checks while Mac access is unavailable. Phase 0 is revised to permit fixture-based isolated implementation; real-project backup/restore is still required before any operation on real project data, and Mac measurements remain unverified. This does not establish real-project safety or Mac performance.

Structured action work (branch `feature/structured-action-states`): explicit visual states, per-state artwork inputs, movement coverage checks, and initial production controls are implemented. The saved 9:16 Last Light draft was backed up and repaired to 3 scenes and 9 shots. The exposed path has one Walking action with three planned states and no generated artwork. Targeted action and planning tests, type checking, and a production build pass. Broader movement coverage, automated shot repair, full state version controls, real image generation, and playback/export acceptance remain open.
Visual production follow-up: action and individual-state filters are available during generation, the batch confirmation shows new image work, reused assets and satisfied states, and action counts use state occurrences so shared artwork is counted correctly. Version selection and approval continue through the existing artwork controls. Live image and export acceptance remain open.
Playback follow-up: authored visual states now drive the shared action scheduler and action-only frame sequences compile through the existing preview and export assembly path. Legacy frame sequences keep their existing artwork path. Unit and sequence compilation tests pass; a rendered video and live image generation remain unverified.
Manual planning and review follow-up: sequences and actions can be reordered in Creative Studio, and the selected production action shows each state's saved description, prompt, and current artwork status. Manual duplication, full state version controls, and responsive visual review remain open.
Scene planning follow-up: script scenes and shot tabs now surface their shot, action and planned-state counts. Sequence planning opens the hierarchy with separate planned image counts and a visible warning for unsupported rigged or layered methods. Type checking and build pass. The browser suite could not start because its pinned Playwright Chromium executable is absent from the local cache.
Local image generation (branch `feature/local-image-generation`): Milestone 1 is implemented and verified live against the installed ComfyUI. See “Local image generation evidence” at the end of this file and [IMAGE-GENERATION.md](IMAGE-GENERATION.md).
Workflow integration: Creative Studio and Visuals & Animation now share one user-facing workspace with separate Plan and Visuals & Animation panes, followed by Compose and Refine → Export & Publish. The underlying four-step project values remain for compatibility. See “Four-step workflow evidence” below for the original workflow verification record.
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

Delivered: separate atmosphere/rendering preferences; validated SDXL-family registry and explicit style routing; deterministic compact prompt compilation/inspection; persistent approved reference versions and shared identities; accepted-frame continuity, seed policies and exact pose timing; capability-gated identity/style/pose/img2img/inpainting graphs; project quality presets/estimator; deterministic pixel inspection and correction/version controls; reference-first production action and scoped generation; persisted image attempts, targeted retries, cancel/duplicate prevention and complete restart continuation. Existing approved artwork is preserved. Custom/new checkpoint installs remain manual; the existing checksum-verified installer remains explicitly opt-in. No automatic model downloads or paid requests were made; the parent later ran the single live local inference documented below.

Verification and parent follow-up (2026-12-03):

- Original implementation checks on Node v25.2.1: 31 targeted tests passed (15 new V2 tests plus 16 existing cases); typecheck and build passed. The initial nested-sandbox full/browser/native attempts were blocked by loopback `listen EPERM`; those failures did not establish product failures or successful acceptance. The implementation is recorded in existing commit `2dc4e46`.
- The final loopback-enabled full suite passed all **131 tests**, including legacy status compatibility for disconnected and absent built-in checkpoints. Typecheck and production build passed.
- The mocked Chrome suite passed with MP4 playback and seek, desktop/mobile layout, and saved V2 atmosphere, rendering style, manual seed and retry preferences. Saving the V2 preferences made zero provider requests.
- GitHub CI added at `.github/workflows/ci.yml`: Ubuntu 24.04, Node 24, `npm ci`, typecheck/build, matching Playwright Chromium and Linux browser dependencies, FFmpeg/FFprobe, Python/Flite/eSpeak. Unit and mocked browser suites run inside a loopback-only network namespace, preventing provider calls/model downloads while allowing local HTTP/WebSocket fixtures. No dependency changes or credentials required. **CI has not run yet.**
- Live B01 Mara (`../mara-live.log`): **ComfyUI 0.43.0, Apple M1 16 GiB, MPS, SDXL Base** (`sd_xl_base_1.0.safetensors`), **576×1024**, **20 DPM++ 2M/Karras steps**, **CFG 5**, **seed 170031**; **1 PNG**, 1,239,021 bytes, **240 s**. Minimum sampled **system free RAM** was **1,543,716,864 bytes**; this is not process peak memory or MPS allocation. Parent inspected a single realistic portrait: requested clothing approximate, requested full-body framing cropped. This is partial B01 evidence, not reference approval or a quality pass.
- Native parent benchmark (`../native-benchmark-final.log`): actual **3-second, 720×1280, 24 fps, 72-frame** native HyperFrames diagnostic MP4, **9.21 s** render wall time; 12 frame samples, no near-black samples or reported technical concerns. Output: `../native-benchmark-final/native-1796261111089/result.mp4`. **Fixture artwork, no audio/captions, no full film.** No FFmpeg substitution for native rendering. Separate deterministic 30-second contract: 34 image requirements / 38 uses, 10.53% reuse, compilation 4.295 ms, benchmark-process peak RSS 130,269,184 bytes (fixture preparation included; ComfyUI/MPS excluded). Earlier sandbox measurements remain in `benchmarks/image-generation-v2/RESULTS.json` as historical evidence.
- **B02–B10 remain live unverified.** Remaining gates: approved references, corrected B01 framing/clothing, identity/style/pose/continuity quality, representative reaction/walking frames, two-speaker dialogue and complete 30-second film. OpenPose checkpoint is absent; no download. Separate style-reference conditioning still requires the installed IPAdapterAdvanced `style transfer` capability; interpolation remains unavailable pending an evaluated backend. Pixel inspection is technical, not semantic approval. Broader M1 preset calibration and process/MPS memory measurements remain open.
- Actual follow-up parent usage: **1 local image inference**, **0 text-provider requests**, **0 paid requests**, **0 model downloads**. Native diagnostic and deterministic compilation made no provider/image-inference requests. No overlapping image generation and video rendering is authorized. [Benchmark evidence and limits](benchmarks/image-generation-v2/README.md).
- Finalization checks in this restricted sandbox: existing 15 V2 tests passed (3.702 s), then the newly added status regression passed separately (1/1, 0.149 s). Node 25 TypeScript check, JavaScript syntax checks and `git diff --check` passed. The installed Playwright CLI confirms `install --with-deps chromium` support. Full suite/browser/native jobs and a new build were not rerun here, as requested; CI Linux execution remains unverified.

Follow-up modified files: `app/server/imagegen/engine.mjs`, `tests/imagegen.test.mjs`, `tests/image-generation-v2.test.mjs`, `tests/browser.mjs`, `.github/workflows/ci.yml`, `ROADMAP.md`, `ROADMAP-IMAGE-GENERATION-V2.md`, `benchmarks/image-generation-v2/README.md`, `PROGRESS.md`. Existing implementation preserved; Wander Studio and project/media files untouched. No agents spawned, commits, pushes or merges performed in this follow-up. Parent handles final loopback-enabled verification, commit/push and PR. Stop at this review boundary.

### Narrow-header CI correction — 2026-12-03

Linux CI passed 131/131 tests, build and typecheck, then reported document width 323px at a 320px viewport (`tests/browser.mjs:77`). The gallery already uses shrinkable columns; the mobile header brand retained an intrinsic text minimum beside its controls. Applied a scoped structural correction in `app/client/studio.css`: let the brand and its text wrapper shrink, ellipsize the brand only when space runs out, and keep header actions at their natural width. Existing no-overflow and Local/Jobs alignment assertions are unchanged; no global overflow clipping. Exact Linux origin and acceptance remain pending parent CI. `git diff --check` passed. Local Chrome validation was blocked at browser launch (SIGABRT / sandbox EPERM); no suite/build rerun, provider calls, agents or commits.

### Narrow Motion Editor CI correction — 2026-12-03

`../ci-failed-second.log` confirms the header checks and all 131 unit tests passed; Linux then failed the 390px no-overflow assertion with Motion Editor open (previously `tests/browser.mjs:265`). Inspected the React structure and scoped the CSS correction to Visuals tabs and Motion Editor: shrinkable single-column grid tracks, a shrinkable canvas wrapper and timeline input, bounded form controls, and wrapping subject chips. No global overflow clipping. Existing width assertions retain their conditions and now report viewport/document widths plus overflowing element classes, actual bounds, client/scroll widths and parent classes for immediate CI triage.

The updated Chrome suite passed on macOS, including the 320px header and 390px Motion Editor checks. JavaScript syntax and diff validation passed. Linux CI reran the suite on the updated branch.

## Image Generation V2 stabilization

See [the stabilization roadmap](ROADMAP-STABILITY-V2.md) for scope and verification evidence. Work starts from the merged PR #23 tree at `faab2ca`, on `fix/image-generation-v2-stability`. Live M1/ComfyUI benchmarks are not yet verified.

The first two passes stabilize model installs, pre-approval timing, sequential frame conditioning, required reference dispatch, artwork candidate history, voice selection, preview buffering, navigation gates, and retry routing for saved sequence preparation/audio/landmark operations. Additive tables store typed job requests and scene import job markers. The main branch is unchanged. The full control audit, sequence timeline editing, identity revision, comprehensive script/audio synchronization and live Mara/Lola acceptance remain open.

- Stabilization: identity reference revisions flag changed appearances and selectively invalidate affected frame requirements. Prior reference versions and unrelated artwork remain intact.

- Stabilization: added script-linked audio invalidation and recording history, plus editable sequence composition. Verified the edited 59-second fixture through the actual HyperFrames export path. Live ComfyUI acceptance remains outstanding.

- Stabilization: added sequence readiness checks, effective quality and prompt settings, pose undo/redo and safe cuts, linked shot speech, and optional transcripts for imported captions. PR #24 incorporates the current Tailscale and OpenRouter fixes from main; live cinematic acceptance remains open.

- Stabilization UI audit: scoped identity preparation and version-bound shot review passed the new focused API and desktop/mobile browser exercises. The broad button audit and live Mara/Lola video are not signed off.

- Stabilization Phases 1–4: surfaced independently authored speech mismatches without changing old cues, required fresh prompt inspection for targeted correction, respected compatible saved checkpoint defaults with clear automatic fallback diagnostics, and rejected stale historical or wrong-role identity references while preserving their artwork. Shared identities display their owner's reference. See the stabilization roadmap for the separate implementation and live acceptance gates.

- Sequence Production now owns its scene/shot/sequence selection instead of showing the unrelated legacy scene strip. Use the scoped Generate button, approve any required references in the automatically opened review panel, then run Generate again without losing selection. The image budget is checked before starting reference work; existing artwork stays intact. Browser regressions exercise scoped jobs, reference review, and budget guidance without live ComfyUI inference.

### Sequence Production and local stabilization

- Added a shared Scene Assets gallery to Visuals and Animation. Scene, shot, sequence, source model and approval filters apply to saved artwork. Existing approvals are preserved until a different prepared version is approved.
- Added scoped missing-reference generation and separate artwork/reference counts. Local generation requires confirmation with estimated time and zero LLM-token cost. Generated frames and saved versions now have a touch-friendly gallery, full-size previews and optional advanced controls.
- Recovered artwork requirements from older sequence plans without modifying the saved creative plan. Added optional macOS Vision cutout refinement, explicitly selected macOS voices, and isolated unreadable export jobs from healthy queue entries.
- Improved local image model selection and phone layouts. Live artistic consistency and the full cinematic acceptance run remain open; see the stabilization roadmap.
- Made the Jobs and Notifications dropdowns more compact, with diagnostics available on demand and job actions still visible.

- Aligned Sequence Production with the project header on desktop, tablet and mobile. Artwork approval, preparation and cutout work now use the existing bottom workflow bar.
- Added non-destructive subject-aware cutout drafts (including a tighter pass on macOS) and a local manual eraser with Undo for remaining patches. Saving never changes approval. Artwork history loads previously unseen versions on the first request.


## Creative Studio V3 structured-action audit — 2026-12-03

- Audited `main` at `7d91074ff1e20f3aeca33b13454de26f19bb0d5d`; findings and architecture decisions are recorded in [ROADMAP-PROMPT-DRIVEN-PRODUCTION.md](ROADMAP-PROMPT-DRIVEN-PRODUCTION.md).
- Confirmed baseline: plan schema v2; Sequence v1 with shot-relative seconds, speed, loop/hold, general action text and ordered poses; optional V3 sequence planning; deterministic fingerprint-based asset estimates/reuse; versioned plan and downstream shot/composition approvals; existing jobs/progress; 8-second native proof and 60-second app-path fixture proof.
- Blocking compatibility gap: strict sequence schemas reject unknown properties, and sequence validation rebuilds a fixed field list. A supported/opaque action-extension preservation adapter must precede action persistence; unknown versions must round-trip without interpretation or loss.
- Action-level timing, IDs, asset requirements, prompt compilation, dependencies and approval invalidation are not implemented. Existing capability/readiness checks do not constitute a general environment-specific verification registry.
- The baseline branch `feature/production-v3-foundation` was fast-forwarded from its direct-ancestor commit to audited `main` before these doc changes. Integration branch `feature/prompt-driven-production` was 42 commits behind main at audit time and must be refreshed before later integration.
- No tests, provider calls, image generation, or production rendering were run in this documentation-only milestone. Existing benchmark claims above are repository-recorded evidence, not rerun in this audit.
- Milestone A audit documentation is complete. Structured-action implementation remains gated on review of the documented architecture and begins with extension preservation/round-trip compatibility.

## Creative Studio V3 structured-action implementation — 2026-12-03

- User authorized implementation through all Creative Studio milestones on `feature/comprehensive-creative-planning`; no main merge or downstream animation overhaul.
- Retained plan schema v2 and Sequence v1. Added optional version 1 structured actions, opaque preservation for unsupported extension versions, locally assigned action identities, validated interval/event/cycle timing and cycle boundary event evaluation.
- Connected structured actions to the V3 generation schema and movement decomposition prompt; added action-only refinement through the existing provider jobs and progress flow.
- Added optional action inspector/editor within Scene & Shot Planning and action-aware local asset requirements, solid isolated backgrounds, transparency/preparation metadata and deterministic reuse fingerprints.
- Added track-independent movement conflict analysis and action ID/cycle maintenance during sequence copy/cut.
- Verification: focused action tests 6/6 passed; final full suite passed 181 tests with 2 environment-dependent skips and no failures; TypeScript check, production build and diff validation passed. Browser suite could not start because Playwright Chromium is not installed in the environment. Full tests required localhost network permission for existing integration tests. npm dependencies installed from the checked-in lockfile into ignored `node_modules`; no tracked lockfile change intended.
- No live-provider or renderer call was made. Existing fixture/native benchmark evidence was not rerun; actual action artwork, transparency extraction and animation remain excluded and unverified.
- Review boundary: commit `7fd924b` pushed to `feature/comprehensive-creative-planning`; PR [#31](https://github.com/jeromeongcz/Wanderer/pull/31) is open against `main`. It has not been merged. Browser interaction remains unverified because Chromium is absent. Fine-grained downstream approval invalidation and actual animation capability verification remain governed by existing version/fingerprint paths and downstream production gates; no parallel approval or capability registry was added.

## Action-Driven Visual Production Enhancement — 2026-12-03

- Continued from requested base `feature/comprehensive-creative-planning` at `f8d91f5e56f5699c3043a5d957fad400f276fd49`. Implemented all five visual-production phases on the existing V3 pipeline, stopping at the Visual Production review gate.
- Phase 1: generation can scope project/scene/shot/subject/sequence/action/requirement/action-frame needs. Compatible effective production specifications deduplicate regardless of action names or frame indexes; lineage remains stable for version history. Unsupported articulated movement marked static is surfaced as unsupported.
- Phase 2: deterministic prompts include project, identity, style, scene, shot, sequence, action and asset state. Existing identity/style conditioning is reused; compatible accepted action frames are recorded as continuity/composition sources separately from identity references. No flattened shot-composition image artifact was added; shot composition is inspected in the existing preview.
- Phase 3: bounded multi-item preparation persists item results, supports targeted retries and restart recovery, preserves originals/approved versions, flags stale candidates and never auto-approves. Cutout editor now supports restore, redo, restore-all and original/edit comparison. Local fixture evidence does not establish live segmentation availability.
- Phase 4: extended Scene Assets / Artwork & Assets for action navigation/filtering, multi-select, batch correction/preparation, contact sheets, movement preview, original/prepared comparison and shot composition inspection. Per-item work uses the existing job system and bottom floating progress bar.
- Phase 5 evidence: `npm test` — 185 passed, 2 skipped, 0 failed. `npm run typecheck` passed. `npm run build` passed; Vite reports the existing large JavaScript chunk advisory (645.46 kB minified, 191.20 kB gzip).
- Forest Journey (8-second) native HyperFrames fixture rendered and fully decoded: 1280×720, 24 fps, 192 frames, 8.0 seconds; 14 planned image requirements, including 3 action-state requirements; action-state frames composed: 0; action-frame inference: 0; provider calls: 0. This verifies render plumbing with prepared fixture artwork, not action animation or new artwork quality.
- 60-second fixture app path passed with local test-only image protocol fixture: 6 scenes, 12 shots, 14 prepared image assets (11 legacy plus 3 action states), 1,440 frames, 17 captions, 180 references, no black samples/technical concerns, 0 provider requests. The action requirements were generated/prepared and explicitly approved in fixture flow; no animation composition occurred. Final rerun render took 120.3 seconds; this is not an M1 benchmark.
- Evidence classes: unit/integration automation and fixture/mocked pipeline results above; no live provider inference, no actual artwork generation, no M1 performance test, and no human artistic acceptance. Full suite required localhost network permission for existing integration tests.
- Browser evidence: `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed, including 13 sequence UI tests at desktop/mobile widths and Scene Assets/cutout controls. These are automated workflow checks, not human artistic review.
- Remaining gates: human Visual Production review; live local image service and model conditioning; actual artwork/transparency quality and movement preservation; M1 timing/memory. Do not proceed to Animation & Effects until review. No downstream action animation/composition claim is made.

## Animate Structured Actions in V3 — implementation — 2026-12-03

- Implemented the approved action-animation plan on the existing sequence and HyperFrames path. The review boundary is now the action-animation review gate; no main merge or unrelated animation-engine work was done.
- Reused `actionOccurrences` for authored timing, millisecond rounding, sequence speed, cycle phase and event boundaries. Action speed changes state cadence only inside an evaluated occurrence. Output-frame mapping never extends authored bounds; final-state display time is reserved inside each interval. Unpresentable states at 24/30 fps warn and block readiness.
- Added a persisted 24/30 fps project output rate. Rate changes recompile action timing, invalidate matching shot/composition approvals, and revalidate readiness. Shot and composition approval defaults now follow the stored output rate.
- Combined-pose requirements are built only for state combinations found in actual overlapping output frames and deduplicate by effective production specification. Their prompts carry active base movement and applicable attached-object direction. Composite states override only their spans and preserve attachment anchors; uncertain visual transitions cut. Crossfades require equal crop bounds/alpha and explicit alignment guidance.
- Preview playback, seeking and native HyperFrames export use the same `sequenceFramesAt`/`drawSequence` evaluator. Existing timeline, Jobs and progress flows remain in use. Forest Journey and 60-second fixtures now cover action scheduling and rate switching.
- Automated tests: `npm test` — 190 passed, 2 skipped, 0 failed. Typecheck and production build pass; current Vite bundle advisory reports 648.19 kB minified / 192.30 kB gzip.
- 8-second Forest Journey HyperFrames fixture passed: 1280×720, 24 fps, 192 decoded frames, 8.0s; 14 planned asset requirements, 3 action-state requirements, 3 scheduled action states, 0 inference/provider requests. Render: 27.3s. Offline prepared fixture art only.
- 60-second app fixture passed: 6 scenes, 12 shots, 14 prepared assets, 3 approved action-state requirements, 1,440 exported frames, 17 captions, 0 near-black samples, no technical quality concerns, 0 provider requests. It verified 24/30 fps revalidation and uses the local protocol fixture, not a live ComfyUI model. Render: 129.0s, not an M1 benchmark.
- Browser suite: `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed. The browser workflow checks and all 13 sequence control tests passed, including 1280px and 390px reviews and the 320px sequence header.
- Evidence classes remain separate: automated tests, browser automation and fixture/mocked inference passed; live inference, real generated artwork, human visual/artistic review and M1 performance were not performed. Stop at the action-animation review gate. Do not proceed to Animation & Effects.

## Product workspace integration — 2026-12-03

- Combined Creative Studio and Visuals & Animation into a single user-facing Creative Studio stage with internal Creative Plan and Visuals & Animation panes. The visual pane remains gated on creative plan approval.
- Kept persisted four-step project values and server gate contracts intact for compatibility; Compose and Refine and Export & Publish remain separate stages. Existing projects retain their current pane when opened.
- This workspace change does not waive or pass the Visual Production or action-animation review gates. No downstream production scope was added.
- Verification for workspace integration: `npm test` passed (190 passed, 2 skipped); `npm run typecheck`, `npm run build`, and `git diff --check` passed. `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed the full browser workflow and all 13 sequence control checks, including mobile layouts. The first sandboxed attempts could not bind localhost; reruns with the test's required localhost access passed. The build still reports the existing large JavaScript chunk advisory.

## Main integration — 2026-12-04

- At the user's explicit request, merged PR [#31](https://github.com/jeromeongcz/Wanderer/pull/31) into `main` as merge commit `199db77ab5dad4fdc11895a514cfd72c9586f17d`.
- This records code integration only. Visual Production and action-animation human review, live inference/artwork quality, artistic acceptance and M1 performance measurement remain open. The implementation stops at the action-animation review gate; Animation & Effects remains out of scope.

## Creative Studio workflow settings — 2026-12-04

- Moved Generation quality and the character, environment and frame consistency controls into the Workflow section. Moved the Image generation preferences disclosure to the bottom of Workflow; advanced generation settings and Quality inspection remain inside it.
- `npm run typecheck`, `npm run build`, browser workflow and 13 sequence-control checks passed. The build retains the existing large JavaScript chunk advisory.

## Direct entry to Creative Studio

- Create Video opens an unsaved draft in the Creative Plan workspace. Confirming generation creates the project with its brief and notes. Project title and story notes are editable in the two-column brief, which stacks on narrow screens. The Series shortcut presets the draft to Original series.
## Four independent workflow stages restored — December 4, 2026

## Action dependency scope repair — December 4, 2026

Subject resolution follow-up: production validation builds category-specific aliases from registered identity IDs, names and conventional ID prefixes. AI sequence/action subjects are resolved only for unique aliases; actions referring to registered characters or props also populate shot membership. Wrong-category and ambiguous subjects remain invalid. The latest `Core pulse` response (`lantern` versus `prop_lantern`, omitted shot prop membership) passes full AI validation and strict saved-plan revalidation in a read-only replay. Thirty-seven targeted tests and typecheck pass. No provider request or project write was made; changes remain local on `fix/creative-action-dependencies`.

Progression follow-up: AI interval progression timestamps recognizably expressed in shot time are converted to elapsed action time; other overflowing positive progression ranges are fitted proportionally into the valid timeline. Source responses and manual validation remain unchanged. The provider schema documents the time basis. Thirty-two targeted action, sequence and creative V2 tests pass. Replaying the latest saved response now gets past progression timing but fails on a separate object action referencing a character (`Lantern sway`); it has not been recovered or saved.

On `fix/creative-action-dependencies`, sequence actions now resolve references across sibling sequences within a shot using persistent IDs. Duplicate shot-wide keys are rejected. AI references to missing previous/next/concurrent actions become explicit review notes; missing requires/conflicts remain blocking errors and manual validation stays strict. The latest rejected three-scene response passes full AI validation and subsequent saved-plan validation without modifying the database or calling a provider. Thirty action, sequence and creative V2 regression tests passed; typecheck passed. The rejected response has not been saved into the project.

On `feature/ui-ux-enhancement`, removed the three-stage presentation mapping and Creative Studio workspace tabs. The main stepper now uses the shared four-stage definition directly, with saved stage indices and server gates unchanged. Visual production remains mounted exclusively at stage 1 (Step 2), with composition review at Step 3. Restored four columns on desktop and mobile and corrected Step 2 numbering. Focused browser navigation at 1440px and 390px plus workflow API tests passed (7 tests), covering unsaved Create Video, reload, stage gates, forward/back navigation and overflow. Typecheck and build passed. The broader legacy browser script stops at an unrelated project title/notes alignment assertion before workflow checks.

## Creative Plan validation repair — December 4, 2026

AI action timing now scales an entire action collection to its authored cycle or playback window when the model supplies shot-relative times. Relative phase timing is preserved; manual edits remain strict. Seventeen focused action, dialogue and timing tests pass. Replaying the latest rejected response passes cycle validation but still fails because object actions reference a character or environment. Those subject/category errors now identify the action and subject; the saved response has not been recovered.

On `fix/codex-plan-error-details`, AI plan validation now reconciles speaker names and character identity IDs, registers explicitly named dialogue speakers missing from the roster, and preserves their lines. Manual edits remain strict. Full-plan provider schemas now constrain explicit scene counts. Earlier changes constrain action channels, transparency and category details and improve Codex failure reporting. Targeted dialogue, timing, action and creative V2 tests: 24 passed. The latest rejected local response was inspected without changing its stored data; it also contains one scene against the current three-scene request. Live provider generation and recovery of that incomplete response remain unverified. Changes are local and uncommitted.

## Production Simplification V6 — Phase 2 initial slice — 2026-12-05

- Removed the production-format choice from the Creative Studio UI and advanced brief. Create Video forces the full-frame sequence format even when stale browser-local preferences contain a legacy value. The server continues to parse the historical marker for compatibility while the remaining retirement is in progress.
- Projects whose saved settings select the retired scene/layer mode now show an archive notice instead of entering its editor. Source is recoverable from the previously pushed `backup/legacy-production` branch. Shared rendering and sequence production paths are unchanged.
- Replaced the browser walkthrough that exercised the retired legacy editor with a full-frame-only workflow using synthetic V2 data: Create Video, AI planning fixture, shot review, approval, Visuals entry, and mobile layout. No live provider request or ComfyUI job was run.
- Verification: `npm run typecheck` passed; targeted creative/sequence/capability tests passed (30/30); `npm run build` passed; `npm test` passed (228 passed, 2 platform-dependent skips); `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed (full-frame browser flow plus 13 sequence controls). Playwright's default cached browser is absent, so the installed system Chromium is used.
- A local project database remains unavailable in this Cloud checkout (`WANDERER_DATA_DIR` unset and no `/workspace/Wanderer/workspace` directory). The authorized project-record cleanup has not run; global settings and credentials were not touched.
- **Phase 2 is incomplete.** Legacy-only server routes, asset-layer code, state, dependencies and database records have not been retired. No files or project data were deleted. Continue with dependency tracing and bounded removal; preserve shared artwork history, ComfyUI, timing, effects, audio, jobs, security and HyperFrames.

- Phase 2 follow-up: removed the legacy scene-picture preview/import, scene strip, legacy Visuals tabs, layer Motion Editor, scene-level approval, old scene timeline/composition, and orphaned legacy client components (scene Artwork editor, local scene-image generator, cutout gallery, and old timeline/motion/audio editors). The global Assets page retains the shared artwork library. Removed the obsolete scene preview/strip toggle from Sequence Production. New-project requests that include a brief now force the full-frame sequence plan server-side, even if the submitted config carries an old format marker. Unconfigured project records remain available to historical fixture paths; the normal Create Video flow submits a brief. Legacy server handlers, schemas, stored state, and project records remain under dependency review; archived projects still show the notice. Verification: targeted `creative-v2` tests passed (13/13); `npm test` passed (229 passed, 2 platform-dependent skips) before the final client-only deletions; `npm run typecheck`, `npm run build`, and `WANDERER_BROWSER=/usr/bin/chromium npm run test:browser` passed after the deletions (workflow plus 13/13 sequence controls). Build still reports the existing large JavaScript chunk advisory. No live provider, ComfyUI or render job was run.

## Codex structured-output schema compatibility — December 5, 2026

- A user-reported plan regeneration failed because the strict structured-output schema rejected the frame-sequence `poses` constraint. Removed the provider-side `uniqueItems` keyword, which is not accepted by all strict schema implementations. The prompt still requests distinct ordered poses, and `validateSequences` still rejects duplicate frame descriptions, so the production invariant remains enforced server-side.
- No plan regeneration, provider request, project write or artwork operation was run to verify this fix. Targeted tests verify the schema no longer emits `uniqueItems` and the server still enforces distinct frame states; see verification results in the commit report.

## AI motion-intent validation recovery — December 5, 2026

- A subsequent Codex plan was rejected as `Invalid motion intent fields`. The reported message did not identify which field failed, so the exact submitted value cannot be recovered from the user-visible error. Source inspection found that AI repair normalized sequence/action subjects and ordinary motion timing, but did not normalize motion-intent IDs, registered subject aliases, field lengths or timing after shot-duration repair.
- AI-only shot repair now resolves registered motion-intent subject aliases, includes known characters/props in shot membership, fits timestamps to the final shot duration, deduplicates or replaces invalid intent keys, bounds text and action references, and preserves the creative movement description. Manual edits remain strict; unknown subjects still fail. Validation errors now name the specific invalid field. The prompt explicitly requests registered identity IDs and in-shot subject membership.
- Targeted tests passed (13/13 across AI timing, production capability and creative approval); typecheck and `git diff --check` passed. No provider request, plan regeneration, project write or artwork operation was run; live provider behavior remains unverified.

## Repeating structured-action cycle recovery — December 5, 2026

- A later AI plan was rejected because a repeating sequence with structured actions omitted its required `actionCycle`. The AI-only repair now supplies the existing UI default cycle (one second, capped by sequence duration), zero phase and the validator's default `truncate` behavior when cycle metadata is missing or `null`. Valid authored cycle values are preserved and malformed fields are normalized within the supported bounds. Manual saves still require explicit cycle metadata.
- The planning prompt now calls out this contract. Regression coverage exercises missing and `null` cycle metadata, successful AI validation and unchanged strict manual validation. Targeted action, timing and sequence tests passed (35/35); typecheck passed. No provider request or project write was made, so live regeneration remains unverified.

## Full-frame designation and prompt routing repair — December 5, 2026

- Preserved the `fullFrame` flag when `repairShot()` reconstructs AI-generated sequences. Full-frame asset planning now passes an explicit full-frame prompt mode to `compileImagePrompt`; this avoids the background-layer template's automatic `environment only` / `no people` wording while retaining those constraints for actual background layers.
- Ordered character, object and environment identity details and shot continuity earlier in full-frame prompt context so they survive prompt compaction. Added regression tests for AI repair preservation, full-frame prompt contents, and unchanged legacy background-layer wording.
- Targeted AI timing, full-frame production and image asset tests passed (32/32); typecheck and diff checks passed. No ComfyUI generation or plan regeneration was run; no new live image request was made.

## feature/super-simple main integration checks — December 6, 2026

- The user explicitly requested a direct merge to `main`. The feature branch is based on `main` at `d048187`; the remote feature tip before integration is `155abb1`.
- AI repair now adds a complete still only when a generated shot has no visual sequences. Authored visual sequences are retained without an invented full-frame background. Updated the invalid-provider fixture to exercise an unknown environment, which remains a blocking error even though timing drift can be repaired. Prompt checks cover the current static and frame-sequence instructions.
- Focused tests passed (18/18). Full `npm test` passed (233 passed, 2 platform-dependent skips); `npm run typecheck` and `npm run build` passed. The build retains the existing large JavaScript chunk advisory. The Chromium browser workflow and all 13 sequence-control checks passed. No live provider, ComfyUI or render job was run.
- Phase 2 retirement remains incomplete as recorded above. Live visual consistency and artistic quality remain unverified; this integration does not mark the V6 roadmap complete.

## Object reference prompts keep the object's name — December 9, 2026

- Object reference prompts now start with the object's name. Before, a description replaced it, so "Blue Bicycle Bell" was prompted as "Nico's bell" and drew a large church-style bell. A name that says portrait or photograph also stops "face" being excluded. Character and location prompts are unchanged; saved identities, approvals and artwork are unaffected.
- Tests: 414 passed, 1 platform skip; the macOS narrator test failed in the full run and passed alone. Typecheck passed. No ComfyUI generation was run, so whether the new prompts draw better pictures is unverified.

## Artwork direction: appearance, state wording, prompt order, reference influence — December 9, 2026

- New scripts ask for each character's physical appearance, hair and clothing and save them as identity details. Written, approved or locked details are kept. Review shows a note for characters with none; it does not block approval.
- A scene plan that returns only a still-shot label ("Static composition", "No change") as a state description is refused. Existing plans are unaffected: their stills already carry a full description.
- The dispatched shot prompt now starts with what the picture shows; the wording is the same. Saved artwork is still matched on the compiled order, so nothing becomes outdated. A failed image job saved before this change must be started again rather than retried.
- New project setting "Reference influence on shots": Standard (unchanged) or Stronger.
- Tests: 419 passed, 1 platform skip; typecheck passed. No AI planning or ComfyUI generation was run, so whether any of this improves pictures is unverified. The new setting was not checked in a browser.

Scene Assets, References and Frame details cards share the review grid's layout: the picture fills the card and the actions line up along the bottom (CSS only; checked at desktop and phone width on a copy of a project).

Image queue: while an image job runs, further requests (single frame and reference Generate/Regenerate, and Regenerate Redo) wait their turn, up to 20, first in first out. A waiting job can be cancelled, is not generated if its direction, references or image settings changed, and does not start by itself after a restart. Bulk generate buttons stay locked while images run. Tested with a fake ComfyUI only; not yet run on the real one.

A picture already generating or waiting cannot be queued again: its buttons show Generating… or Waiting in queue, and the server refuses a repeat from any tab or device.

AI review and image generation are separate lanes: a running image job no longer disables Review, and a running review no longer disables Generate or Regenerate. Review Artworks header is split into Review, Results and Redo rows. Checked in a browser with a fake ComfyUI holding one image.

Artwork is one page with no sub-tabs: Scene Assets carries the artwork review toolbar and the shot readiness notes; the separate Review Artworks grid is gone. References stays its own tab and has its own review toolbar. The State text on scene asset cards is a toggle. The nine-item approval checklist is replaced by Accept picture / Reject picture inside the AI review; it saves the same record, so approval rules are unchanged. Prepare for approval is unchanged.

Accept picture / Reject picture is removed. Approve now also records that the picture's visual checks passed, so guided production keeps its acceptance gate; the record lives in the same table as before. Recorded generation evidence is renamed Generation Evidence.

Prepare for approval runs alongside image generation: it is local resizing, so it no longer takes the image lock. It still waits for a video render, another preparation, and other jobs in the same scene. Tested with a fake ComfyUI holding one image.

Shot planning no longer throws away a whole AI answer for a fixable slip. A repair step (`app/server/creative/auto-repair.mjs`) runs before the strict checks and fixes only lossless things: a registered character or prop that a state shows joins that shot's cast; a shot-length total that is off by a modest amount (up to 20% of the scene, at least 2 s) is rebalanced in proportion; out-of-order or screen-less state times are spread evenly. Descriptions, narration and dialogue are never touched, unknown identities and large misses stay errors, and every change is listed in the job's detail and notice ("Adjusted automatically: ..."). When real problems remain, all of them are reported together instead of one per run. The same compile step is used by "Review saved AI result · no new request", so saved answers benefit too. Tested with new unit tests and on a read-only copy of the saved failing answers from Half-Remembered: the "Her Smile" answer now compiles with one note; the older answer is still rejected for five unregistered IDs, reported together. Not yet run against the real app with Codex.

## Character Age required in narrative planning — December 9, 2026

- Staged narrative character fields now include `Age` as an explicit key (`appearanceFields` in `app/server/creative/staged.mjs`), and the narrative prompt asks for a concrete age range such as "early 30s" instead of folding age into Physical appearance.
- Existing drafts are not changed: characters whose Age is blank still block Review & Approval until Age is entered in Visual Identity and saved. No AI request or regeneration is needed for that.
- Regression: `tests/staged-creative.test.mjs` "narrative asks every character for an explicit Age…" (fails before the change, passes after; 29/29 in that file).

## Visual Identity shows missing character appearance on the card — December 9, 2026

- Character cards in Visual Identity now show a red "Needs Age, …" pill in the collapsed summary when Review & Approval would block on that character. Previously the only signal was the review blocker, and Age sat inside a collapsed card.
- Fields and saving are unchanged. Typecheck passes; no browser run on the Mac mini was done from this container.

## Blocking issues shown in their own tab — December 9, 2026

- Script Writing and Visual Identity now show their blocking issues at the top of the tab, each with a "How to resolve" line. Scene & Shot Planning's blocker panel moved above the scene outline, so it also appears when an unplanned scene is selected. Review & Approval still lists everything.
- New `app/client/creative-blockers.tsx` (`TabBlockers`). Resolution text is keyed by blocking code.
- Typecheck passes. Not yet checked in the running app.

## Age filled automatically during planning — December 9, 2026

- Narrative planning now copies the plan's appearance fields (Age, Hair, Clothing, Physical appearance) into an unapproved character identity. Before, the plan's values were discarded when the character already had an identity, so a blank Age stayed blank on replanning.
- If Age is still blank, an age phrase in Physical appearance ("late 30s", "in his 40s", "28 years old") fills it. Approved or locked identities are not changed.
- Existing drafts are updated only when the narrative is planned again, which sends an AI request. Use the planning action in Script Writing, or enter Age by hand.
- Regression tests in `tests/staged-creative.test.mjs` (30/30 in that file). The new test fails without the change.

## Batch confirmation of saved scene plans — December 9, 2026

- New action `confirm-scene-plans` (`POST /api/projects/:id/creative/confirm-scene-plans`, body `{version, confirm:true}`). It re-checks each saved scene plan that is no longer confirmed, locally and without AI. Passing scenes are confirmed in one save. Failing scenes are returned with their reason and left unchanged. Nothing is regenerated, and the plan is not approved.
- Shown on the Scene & Shot Planning tab, beside the generate actions, and in the Review & Approval plan bar, whenever a saved scene is pending.
- Approval still refuses until every scene is confirmed (`approve` requires a complete staging state).
- Logic in `confirmSavedScenePlans` (`app/server/creative/staged.mjs`). Tests in `tests/staged-creative.test.mjs` (31/31): one scene confirmed, one reported with its reason, plan not complete. Typecheck passes. The HTTP action is not covered by a test.

## Pending scene confirmation is highlighted — December 9, 2026

- When the selected scene's saved plan needs confirmation, its "Keep existing scene artwork requirements" block opens with a warning border and a "Needs attention" badge. Presentation only; no change to validation or confirmation.

## Scenes & Shots panel redesign and save-before-action — December 9, 2026

- Scene planning actions no longer wait for a manual Save Scene Draft. Each action saves pending brief and draft edits first (no AI), then runs on the saved version. Invalid draft JSON stops the action with a message.
- Panel regrouped: a status row (planned count, pending confirmation), "Check saved plans · no AI" actions, and "Generate with AI" actions. The primary button changes with state: confirm when scenes are pending, otherwise generate missing scenes.
- Typecheck passes; staged planning tests 31/31. Not yet checked in the running app.

## Stray punctuation in approved narration is repaired locally — December 9, 2026

- A shot-narration mismatch that differs only by punctuation the model inserted (for example "pills." before "and keeps…") is corrected during compile, without an AI request. The approved words must still match in order; any missing or changed word still rejects the scene with "must preserve the approved scene script verbatim". A note records the correction.
- Applies to saved responses through Reuse compatible saved response, so a rejected response of this kind can be reused after restart without another request.
- Regression test in `tests/staged-creative.test.mjs` (32/32 in that file). The live project on the Mac mini was not changed.

## Approved wording restored across shots, and stricter scene prompt — December 9, 2026

- Narration and dialogue that differ from the approved script only in capitalization, quote or dash style, spacing or punctuation are rebuilt from the approved text during compile, without AI. Any missing, added or changed word still refuses the scene with the existing verbatim message. Notes record each correction.
- The scene planning prompt now asks Codex to copy approved wording character for character and to split only at shot boundaries. The frozen legacy prompt that recognises saved receipts is unchanged, so existing saved responses stay reusable.
- Tests in `tests/staged-creative.test.mjs` (33/33 in that file): case, spacing, quotes, stray and missing punctuation, dialogue, and the unchanged rejection for changed wording. The live project on the Mac mini was not changed.

## Mistyped internal IDs corrected and approved speakers restored — December 9, 2026

- A shot's character, object, visible-subject, main-reference or subject-state ID that is one to three characters away from exactly one registered ID is corrected during compile. Ambiguous or unrelated IDs are unchanged and still refused.
- Dialogue speakers follow the approved script. When a line matches the approved wording, its speaker is set to the approved speaker, so a mistyped speaker ID no longer causes a "dialogue mismatch".
- Recovering a saved response with these errors uses Reuse compatible saved response. No AI request is needed.
- Test: "a mistyped internal ID is corrected…" in `tests/staged-creative.test.mjs` (34/34 in that file). It fails without the change. The live project was not changed.

## Shot warnings shown in Scene & Shot Planning with resolve options — December 9, 2026

- Warnings for scenes and shots (for example, animation readiness and missing motion) now appear in Scene & Shot Planning, above the scene outline, separate from blockers. They say they do not block approval.
- Resolve options: "Preview safe local fixes · No AI" for warnings that have a local fix, and "Review all shot repairs · AI" for the rest, which uses the existing bulk review and approval. Each warning also has its own repair button and a "Show shot" link.
- Typecheck passes. Not yet checked in the running app.

## Approve all for shot warnings — December 9, 2026

- The shot warnings panel in Scene & Shot Planning now has an **Approve all** button, next to the bulk review. The review popup refers to it, but it was missing when there were no blockers. It opens the same bulk approval flow as blockers and approves only usable proposals. Nothing is regenerated.
- Typecheck passes. Not yet checked in the running app.

## Shot warnings: approve button beside review, with count — December 9, 2026

- The shot warnings panel shows **Approve N usable repairs** next to **Review all shot repairs · AI**. N is the number of saved usable motion proposals plus reviewed background changes. It uses the same approval as the bulk review and approves nothing else. The button is hidden when nothing is usable.
- Replaces the earlier unlabelled Approve all. Typecheck passes. Not yet checked in the running app.

## Explicit retry for rejected shot repairs — December 9, 2026

- The shot warnings panel offers **Retry N rejected shots · AI** (up to 9, as one confirmed batch). It asks for confirmation with the shot list, sends one bounded AI request per shot, and never retries automatically. Disabled while usable proposals are waiting or the route is limited.
- Typecheck passes. Not yet checked in the running app.

## Approval appears when the AI motion repair finishes — December 9, 2026

- Saved motion proposals were loaded only on Review & Approval or when a repair view was open, so **Approve N usable repairs** appeared on Scene & Shot Planning only after opening the bulk review. The read-only saved-results load now also runs on Scene & Shot Planning, and re-runs when the repair job finishes. No AI request is sent.
- Typecheck passes. Not yet checked in the running app.

## Show completed artwork during generation — December 9, 2026

- Scene Assets refreshes when Wanderer saves a new image, even if the batch is still running. Results show as drafts under the existing filters; sampling steps do not refetch the gallery.
- Typecheck, production build, and a 390px Chrome test with simulated ComfyUI passed. The test loaded the first thumbnail while the second image was held, then verified both drafts without a refresh. No live generation or deployment was performed.
