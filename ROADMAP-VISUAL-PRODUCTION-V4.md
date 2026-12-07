# Visual Production V4 — Composition-First Generation, Visual Fidelity & Motion Continuity

Base: main cb30a34c13f48429060f0e36a340fe047f671d92. Branch: feature/visual-production-v4.
Supersedes overlapping unfinished V3 prompt/reference work, not Creative Studio V3 technical repair. Keep existing four-stage workflow, full-frame standard artwork, local SDXL/Animagine XL, native HyperFrames, existing progress/jobs, asset versions and approval controls. No mandatory 3D/layers, new model downloads, paid providers, automatic regeneration or main merge. One phase at a time; stop for review.

## 1 — Baseline and investigation
- [x] Preserve observed preview failure and source-level findings in docs/VISUAL-PRODUCTION-V4-EVIDENCE.md.
- [x] Add local read-only evidence collector with regression test.
- [ ] Capture actual project generation-time records and available historical ComfyUI graph on Mac. No fabricated parameters or inferred graph labeled as observed. Live access unavailable here.
- [x] Phase 1 typecheck/build and unit tests passed; five existing merged-main browser regressions remain (run 47782535406).

## 2 — Purpose-specific references
- [x] Add conservative automatic whole-image conditioning caps and delayed windows for character/object references; retain explicit choices and environment style guidance. Check style capability before dispatch, and expose purpose/weight/window/reason. No claim of isolated identity or live artistic success. Phase 2 typecheck/build passed, one mock capability fixture failed (run 47783041900); corrected in Phase 3.
- [ ] Separate readiness from actual conditioning suitability. Character identity, location, object, style and composition are distinct purposes.
- [ ] Verify installed node capabilities; use supported modes/crops/masks only with evidence. One identity branch is a real constraint. Expose omissions, purpose, actual weight and limitation; never silently drop a requested reference.
- [ ] Keep explicit selection and consistency preferences independent; do not force a portrait or hallway composition. Test both failure families.

## 3 — Structured composition-first compiler
- [x] Implement a separate full-frame compiler with current-state priority, explicit shot fields, complete-fragment budgeting and omissions, visible text diagnostics, explicit visual focus and legacy fingerprint aliases. Legacy mixed action prose is not inherited into animated states. Test coverage added; Phase 3 unit/typecheck/build passed (run 47783717838), baseline browser failures remained.
- [ ] Explicit visible subjects, placement/scale, environment, camera/framing, current state, unchanged continuity, style/light; preserve open-ended creative motion. State-specific prompts, no future action or audio notes. Complete fragments and record omissions; do not clip critical fields.
- [ ] Distinguish visible exact text from captions and narrative; don't contradict authored indicator/text. Only use deterministic overlays where placement/perspective is actually supported; otherwise disclose.
- [ ] Preserve historical artwork/version compatibility; effective prompt and compiler version are inspectable, no global invalidation.

## 4 — Opening frame
- [x] Add optional project approval gate (default off for compatibility), server-enforced opening-only batch scope, deferred counts, approved-opening fallback, and no auto-approval; regression fixture added. Fix missing-reference counting for unsynchronized requirements and use stable keys in reference generation. Phase 4 unit/typecheck/build passed (run 47784164332); four browser failures remained after reference-readiness fix.
- [ ] Independent composition for each new shot. Optional approve-opening-frame-first setting, including batch mode off/on, exact dependencies, pause on failure and selective regeneration. Never auto-approve.

## 5 — Adaptive continuity
- [x] Full-frame-specific generation policy with explicit subtle/structural/new composition override, conservative unknown magnitude, no action-keyword routing for complete shots. Record the finalized graph by prompt ID before dispatch, confirm on acceptance/result, retain resolved source and expose choice. Existing isolated asset policy remains compatible. Tests added; Phase 5 unit/typecheck/build passed (run 47784578420); four existing browser failures remained.
- [ ] State-aware reference selection/weight, source image, denoise, seed, graph method using authored visual change rather than keyword whitelist. Keep explicit overrides; validate capabilities and expose unsupported choices.
- [ ] Persist requested recipe and finalized dispatched graph/parameters, including resolved dependency, effective conditioning and actual checkpoint. Unknown historical fields stay unknown. No extra automatic generation.

## 6 — Action progression
- [x] Optional exact-description state directions with change magnitude and preservation notes, validated on save, preserved across timestamp-only repair and filtered when poses are edited/trimmed. Ordered initial/intermediate/final state metadata; state-specific prompt and generation policy. No movement whitelist or automatic interpolation. Phase 6 unit/typecheck/build passed (run 47785178538), browser failures remained.
- [ ] Initial/intermediate/final visual states with visible differences, unchanged elements, timings and composition changes. Preserve creative approval separation. Interpolation/procedural tools only if verified and appropriate; camera motion/crossfade is not physical action.

## 7 — Visual acceptance
- [x] Local sampled blank/uniform luminance warnings, existing integrity/duplicate checks and explicit semantic uncertainty. Persist separate manual criterion-by-criterion assessment for exact current full-frame candidate and review basis; reject stale/cross-scope requests. Technical approval remains unchanged. API regression passed; Phase 7 unit run had one outdated semantic-category-count assertion (run 47785469359), corrected in Phase 9. UI follows in Phase 8.
- [ ] Technical checks: integrity/dimensions, blank and near-duplicate evidence; meaningful visual change and human/explicit vision review. Never claim artistic verification from generation success.
- [ ] Version-specific inspection for intended composition, identity/clothing, location, framing, action, cropping, unwanted reference composition, required readable text. Keep technical readiness and subjective review separate.

## 8 — Existing production UI
- [x] Add candidate-specific visual assessment and recorded effective prompt/settings/graph details to Frame Details and Scene Assets; show authored state/preserve direction. Restore explicit reference-review navigation, scoped headings and accessible generation controls. CI pending.
- [ ] Effective prompt/graph and reference selection/omission, dependency, version comparison and selective regeneration in existing Frame Details/Artwork/Animation. Mobile responsive, real progress and explicit approvals. Preserve old assets and candidates.

## 9 — Acceptance
- [x] Add multi-style/current-state regressions, phone visual assessment test, and extend native playback fixture to retain state directions across repair. Document the controlled single-shot Mac acceptance procedure. CI pending; real visual acceptance remains blocked.
- [ ] Synthetic regressions across genres, styles, subjects, composition and open-ended motion; typecheck/build and targeted tests.
- [ ] Real project: After Hours, Doors begin to open, only when workspace accessible and generation explicitly authorized. Closed/partly open/open with matching elevator geometry, camera and light, clear reveal, no portrait replication; phone muted inspection. Preview, scrub and native export agree. No batch until this passes. Actual artistic quality cannot be established by synthetic tests.
- [ ] Report tested/untested capabilities, actual usage and changed files; update PROGRESS.md. Commit and push each reviewed phase. No main merge without authorization.

## Integration hardening (review of 6cae6d8)
- Phase A — artwork lifecycle: shared status projection, separate historical binding from current approval, known source lineage staleness, exact/bulk approval safeguards, selective generation and UI counters. Unit regression fixture corrected and extended. CI pending.
- Phase B — collect all enabled full-frame identity and explicit library/style revisions; persist actual dependency vector; reject changed actual reference assets and stale prior-state lineage. Existing single-primary revision keys remain compatible; unproven multi-reference legacy versions remain historical. CI pending.
- Phase C — schema, prompt, validation and manual editors support explicit visible IDs, framing, placement, expressions, changes, focus and visible text. State-specific visible identity refs and readiness; old plans inherit membership. CI pending.
- Phase D — shared opening/reference readiness resolver on direct and bulk generation, inspect diagnostics and consistent budget check. Capability and heavy-job gates still shared by image engine. CI pending.
- Phase E — server-recomputed inspected single-frame receipt, binding/reference/settings revision checks, exact resolved sampling/conditioning and seed. Batch uses existing recorded immutable job recipe and dependency resolution; no forced inspector on batch. CI pending.
- Phase F — explicit per-state composition and foreground/midground/background overrides, current-state precedence, essential-fragment budget priority, V6 fingerprint alias for unchanged recipes, and explicit one-frame composition-only option. CI pending; semantic conflicts and conditioning calibration still require live review.
- Phase G — rejected active visual assessments block shot approval and gated opening dependencies; explicit exact-review acknowledgement with reason remains an exception, not a pass. Preview stays available, technical binding preserved, affected shot/composition approvals revoked. CI pending.
- Phase H — combined automated acceptance coverage added, including visual rejection -> blocked approval -> explicit corrected review -> native export; phone thumbnail exact asset/dimensions/modal checks. Final CI pending; original Mac/After Hours evidence, real visual calibration and artistic acceptance remain blocked by inaccessible local workspace.

### User-requested thumbnail viewer
- Compact clickable artwork thumbnails in reference candidates/approved/history, action states, consistency comparison, contact sheet, and existing frame/gallery views. Same exact saved asset in the modal, original/prepared toggle when both exist, keyboard and phone support. No new media or backend thumbnail derivative; CSS-sized preview. Browser regressions added; CI pending.

### Combined verification — December 7, 2026
- Final hardening implementation commit `36c4f538cf3b07016bd58cd5e97d5cbb74a1474d` passed [CI run 47801157609](https://github.com/jeromeongcz/Wanderer/actions/runs/47801157609): dependency installation, typecheck, production build, unit and mocked browser suites all succeeded. This supersedes the earlier pending CI notes above.
- A–H and the thumbnail viewer are implemented and combined automated verification passed. Live Mac workspace inspection, installed ComfyUI capability checks, actual generation calibration and the After Hours shot acceptance remain open. Do not mark artistic acceptance complete or merge to main on CI alone.
