# Creative Studio V4.3 — Motion Planning & Validation

Base: main `8dbdfbf`. Branch: `feature/motion-planning-validation`. Do not merge without explicit authorization.

| Phase | Implementation / evidence | Remaining gate |
|---|---|---|
| 1 — Baseline | Screenshot identifies six unresolved movements, four camera approximations and one missing motion intention. Synthetic diagnostic regressions added. | Inspect actual saved project (not available remotely); reproduce and explain each finding. |
| 2 — Scene planning | Strengthen bounded per-scene prompt, preserve prior scene dependency basis. No automatic retry or action quota. | Live provider acceptance; verify recovery compatibility. |
| 3–4 — Shared validation | Detailed temporal diagnostic codes and checks at 24/30 fps; existing renderer timing math reused. | Semantic meaning and actual movement require visual review. |
| 5 — Local repair | Unique missing-link proposals using existing versioned, selected local repair path; existing timing repair reused for technical blockers. | Full end-to-end receipt and rollback verification; ambiguous or stale links remain manual. |
| 6 — Targeted AI | Additive complete-state proposals through existing reviewed scoped repair workflow. Preserve authored states and approved speech; reject unresolved/regressive proposals. | Missing-intention creation and non-additive state rewrites remain manual; live provider verification. |
| 7–8 — Review | Informational camera notices and motion repair preview, review warnings independent of blockers. | Exact-head desktop/mobile verification. |
| 9–10 — Editor and cost | Direct timing fields, state roles and visibility summaries; use existing stable occurrence editing. No automatic additional requests. | State-specific finding navigation and usability acceptance. |
| 11–12 — Production and tests | Preserve full-frame generation, occurrence IDs, and existing HyperFrames path. Synthetic unit regressions and corrected browser locator. | Exact-head CI, real ComfyUI artwork review, preview/export comparison at both rates, local Mac acceptance. |

No live project data or media modified. Do not equate temporal coverage with semantic motion quality. This release is not signed off until remaining gates are satisfied.
