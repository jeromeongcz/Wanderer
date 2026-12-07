# Visual Production V5 — production reliability

Base: feature/visual-production-v4 at 64365b86a6efe6d5453d6e92368f6061f2c81d5d.
This branch is incremental. Keep four stages, full-frame art, ComfyUI, native HyperFrames, existing project and artwork history, provider choices and local-first processing. No main merge or live image generation without authorization.

## Implementation tracker

| Phase | Status | Evidence / remaining work |
| --- | --- | --- |
| 1 Baseline | Initial | Branch created; V4 source review and baseline CI established. Mac historical generation evidence still unavailable. |
| 2 Unified visual states | Partial | Static directions use same controls as animated states; trimming preserves applicable direction. Repeated timed descriptions now trigger a matching readiness and asset-planning error instead of silently losing or misaligning occurrences; distinct descriptions remain an interim requirement. Persistent state IDs, true repeated-occurrence support and migration across description edits still open. |
| 3 Creative Studio | Partial | Provider schema and prompt support static specifications and explicit shot-description replacement. Deeper schema simplification, deterministic repair and provider usage comparison open. |
| 4 Preflight | Partial | Scoped, read-only prompt and visual-review findings alongside existing references, opening dependencies and estimates. Live capability preflight and richer finding navigation open. |
| 5 Prompt compiler | Partial | Explicit shot-description override replaces inherited contradictory prose and suppresses mixed legacy artwork guidance; unrelated historical artwork preserved. Typed effective specification and checkpoint-specific compilation/tokenizer work open. |
| 6 Reference architecture | Partial | V4 purpose-specific selection retained; explicit off-state reference overrides now appear in selection diagnostics with an unverified-suitability warning, stale style references are rejected. Suitability-based readiness, actual dependency calibration and live verification remain. |
| 7 Generation recipes | Partial | Short-lived revision lease captured before planning and checked through asynchronous preparation, including candidate/review changes. Dispatch-time dependency revalidation and race regression coverage open. |
| 8 Guided continuity | Partial | Opt-in guided mode requires accepted opening anchor and selects accepted bound sources; fast mode preserves existing projects. Default for new projects and comprehensive dependency/retry tests open. |
| 9 Visual acceptance | Partial | Guided shot approval requires current reviews or recorded exceptions; explicit rejected artwork excluded from automatic source selection. Criterion applicability and version lifecycle refinements open. |
| 10 Production UX | Partial | Static editor, guided selector and scoped preflight integrated in existing screens. Full responsive overview and status simplification open. |
| 11 Resource optimization | Open | Existing deterministic compilation, selective generation and job coordination retained; new performance and usage measurements open. |
| 12 Acceptance | Partial | Added static composition and guided gate unit regressions. Full V5 CI and actual Mac/ComfyUI artistic acceptance not established. |

## Acceptance
Run typecheck, build, unit and browser suites and native export regressions. Live acceptance must use the existing After Hours door reveal only when authorized and local workspace accessible. Inspect exact recipes, closed/partially open/open compositions, identity and geometry, and preview/scrub/export agreement. Do not represent successful mocked tests as artistic acceptance.

## Compatibility
Existing projects retain fast policy unless explicitly changed. Static state directions use the exact key "Static composition"; persistent IDs remain future work. Explicit new state overrides disable historical aliases for changed artwork requirements. Do not delete project media, regenerate existing assets automatically or merge to main.
