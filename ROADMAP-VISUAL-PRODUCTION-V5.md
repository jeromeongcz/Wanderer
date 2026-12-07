# Visual Production V5 — production reliability

Base: feature/visual-production-v4 at 64365b86a6efe6d5453d6e92368f6061f2c81d5d.
Incremental changes only. Keep four stages, full-frame art, ComfyUI, native HyperFrames, existing project and artwork history, provider choices and local-first processing. No main merge or live image generation without authorization.

## Implementation tracker

| Phase | Status | Evidence / remaining work |
| --- | --- | --- |
| 1 Baseline | Established | V4 source review and baseline CI recorded; original Mac generation evidence unavailable. |
| 2 Unified visual states | Implemented slice | Static and animated direction controls; persistent occurrence IDs on explicit edits, deterministic sequence-scoped IDs for legacy plans, ordered repeated states supported in asset planning, readiness, timing and assembly. Trim and manual edits preserve direction IDs. Full migration of all historical/provider plans and end-to-end verification remain. |
| 3 Creative Studio | Partial | Provider prompt separates stable facts from current-state changes, avoids redundant structured actions and repeated guidance. Existing local repair preserves state IDs. Deeper schema simplification and measured provider usage comparison remain. |
| 4 Preflight | Implemented slice | Read-only prompt/review findings, reference and opening dependencies, eligible/deferred counts, budget and measured sample count. User-triggered installed-capability check uses existing status endpoint; actual recipe rechecks at dispatch. Richer conflict diagnostics and mobile verification remain. |
| 5 Prompt compiler | Implemented slice | Effective visual fragments resolved independently, inspectable overrides, conservative actual-checkpoint formatting (Animagine anime quality tags, SDXL descriptive fragments, explicit prompts untouched), no claim of exact token counts. Full typed mutable-fact conflict resolution and artistic validation remain. |
| 6 Reference architecture | Implemented slice | Guided primary conditioning identity selected before availability; readiness and planned reference revisions follow that identity; other visible subjects remain textual guidance. Fast mode retains legacy multi-identity readiness. Explicit off-state overrides disclosed; stale style references rejected. Actual multi-reference calibration and alternative-reference dependency refinement remain. |
| 7 Generation recipes | Implemented slice | Compilation revision lease plus persisted dispatch revision checked before upload and before each new submission. Changed inputs stop remaining dispatches and keep completed drafts; already submitted recovery remains supported. New race regression awaiting final CI. |
| 8 Guided continuity | Implemented slice | Guided default for new Create Video drafts; saved projects preserve existing settings. Accepted opening and reviewed bound sources required; fast mode retains disclosed provisional continuity. Live calibration remains. |
| 9 Visual acceptance | Implemented slice | Guided mode requires applicable identity, environment, progression, text and reference checks; unreviewed/skipped applicable assessments do not pass the guided gate. Exact-version exceptions remain separate. Fast-mode legacy acceptance preserved. Integration verification remains. |
| 10 Production UX | Partial | Row-level state editor, resolved specification disclosure, local capability preflight and context-specific review controls added to existing workspaces. Full responsive overview, navigation and status simplification remain. |
| 11 Resource optimization | Partial | Avoid redundant planning directions and lower-priority reference generation blockers; expose measured sample count and saved generation budget; retain selective generation and heavy-job coordination. Actual Mac throughput and provider usage measurement remain. |
| 12 Acceptance | Partial | Added repeated-state, edit/trim identity, checkpoint formatting, guided reference, review applicability and changed-input dispatch regressions. Full combined CI and actual artistic acceptance must be verified. |

## Verification
- V5 initial CI 47809876287 and prior interim guard CI 47811461587 succeeded.
- Occurrence-ID typecheck issue corrected; CI 47813401485 succeeded.
- Checkpoint-formatting CI 47813532720 succeeded.
- CI 47813755559 passed typecheck and build, but unit suite reported 290 pass, 2 skip and 1 timeout in the existing automatic character cut-out test. Do not assume this is transient without successful rerun.
- Latest combined verification pending; no production sign-off.

## Acceptance
Run typecheck, build, unit and browser suites and native export regressions. Live acceptance must use the existing After Hours door reveal only when authorized and local workspace accessible. Inspect exact recipes, closed/partially open/open compositions, identity and geometry, and preview/scrub/export agreement. Do not represent successful mocked tests as artistic acceptance.

## Compatibility
Existing projects retain fast policy unless explicitly changed. New Create Video drafts default to guided. Legacy IDs are deterministic within a sequence and persisted on manual state editing; copy scope is the sequence ID. Repeated descriptions are supported but ambiguous old description-only directions need an explicit occurrence assignment. Explicit new state overrides disable historical aliases for changed artwork requirements. Guided primary-reference policy can change the dependency key for older guided artwork; history is retained. Do not delete project media, regenerate existing assets automatically or merge to main.
