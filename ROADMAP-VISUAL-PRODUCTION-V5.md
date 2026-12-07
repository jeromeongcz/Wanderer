# Visual Production V5 — production reliability

Base: feature/visual-production-v4 at 64365b86a6efe6d5453d6e92368f6061f2c81d5d.
Incremental changes only. Keep four stages, full-frame art, ComfyUI, native HyperFrames, existing project and artwork history, provider choices and local-first processing. No main merge or live image generation without authorization.

## Implementation tracker

| Phase | Status | Evidence / remaining work |
| --- | --- | --- |
| 1 Baseline | Established | V4 source review and baseline CI recorded; original Mac generation evidence unavailable. |
| 2 Unified visual states | Implemented; verify latest | Persistent occurrence IDs through explicit row edits, repeated states, timing/trim and new AI normalization. Unambiguous same-scope AI occurrences retain identity. New artwork keys are occurrence-based; exact old positional bindings can be recovered from retained approved snapshots. Historical ambiguous states require explicit assignment; no destructive migration. |
| 3 Creative Studio | Implemented core | Planner uses concise current-state instructions, state indices and explicit mutable-field overrides; local validation normalizes IDs and preserves unrelated directions. Existing local repair retained. Comparative provider token measurement on actual equivalent plans is open. |
| 4 Preflight | Implemented core | Scoped prompt/review findings, reference and opening dependencies, eligible/deferred counts, budget, measured samples, recorded usage, on-demand local capability checks and navigation to affected artwork requirements. Semantic free-text conflicts remain manual review. |
| 5 Prompt compiler | Implemented core | Independent effective specification, structured replacement of shot description, composition, foreground/midground/background, lighting, atmosphere, perspective, camera direction and continuity. Actual-checkpoint formatting, explicit corrections unchanged. Arbitrary free-text contradictions cannot be resolved reliably without review; exact tokenizer and artistic calibration remain unverified. |
| 6 Reference architecture | Implemented core | Guided primary conditioning identity, corresponding readiness/dependency planning, text-only secondary identities, explicit off-state warnings and stale style reference rejection. Alternative-reference revisions remain conservative; actual conditioning calibration open. |
| 7 Generation recipes | Implemented core | Compilation revision lease and persisted dispatch revision before upload and submission; stale inputs stop new submissions and keep drafts. Changed-input regression passed in combined CI 47814757127. |
| 8 Guided continuity | Implemented core | New Create Video drafts default to guided; existing projects preserve settings. Accepted opening and bound sources required; fast provisional mode retained. Live artistic calibration open. |
| 9 Visual acceptance | Implemented core | Applicable visual checks required in guided mode; visual status distinct from technical approval; exact-version exceptions remain recorded. Combined CI 47814757127 passed. |
| 10 Production UX | Implemented core; verify latest | Row-level state editing, preflight and recipe inspection, scoped visual acceptance counts, status filters and exact artwork popups. Added 320/390px gallery filter regression; latest CI pending. |
| 11 Resource optimization | Implemented core | Local deterministic work, selective artwork reuse, lower-priority reference blockers reduced, actual recorded local image seconds and provider-reported input/output/reasoning tokens by process. Missing usage explicitly unknown. Actual Mac measurements and controlled provider comparison open. |
| 12 Acceptance | Automated baseline passed; latest pending | Combined CI 47814757127 passed. CI 47817034473 passed new structured overrides, occurrence normalization and usage regressions. Latest occurrence-key migration, mobile gallery filter/navigation changes require final combined CI. Actual Mac/ComfyUI artistic acceptance blocked by unavailable workspace. |

## Verification
- V5 initial CI 47809876287, interim guard CI 47811461587, occurrence-ID CI 47813401485 and checkpoint-formatting CI 47813532720 passed.
- CI 47813755559 reported one automatic cut-out timeout; later CI 47814016527 succeeded.
- Combined CI 47814757127 succeeded, including guided reference and dispatch/review regressions.
- CI 47816253899 (structured overrides), 47816754852 (provider occurrence identity and gallery controls) and 47817034473 (new resource and override regressions) passed.
- Latest combined verification for occurrence-key compatibility, responsive filters and final preflight navigation is pending. Do not claim complete production acceptance.

## Acceptance
Run typecheck, build, unit and browser suites and native export regressions. Live acceptance must use the existing After Hours door reveal only when authorized and local workspace accessible. Inspect exact recipes, closed/partially open/open compositions, identity and geometry, and preview/scrub/export agreement. Do not represent successful mocked tests as artistic acceptance.

## Compatibility
Existing projects retain fast policy unless explicitly changed. New Create Video drafts default to guided. Legacy IDs are deterministic within a sequence and persisted on manual state editing or new AI normalization; copy scope is the sequence ID. Occurrence artwork keys preserve compatible legacy bindings where exact fingerprints or approved historical positions prove the same recipe. Repeated descriptions are supported but ambiguous old description-only directions need an explicit occurrence assignment. Explicit new state overrides disable historical aliases for changed artwork requirements. Guided primary-reference policy can change the dependency key for older guided artwork; history is retained. Do not delete project media, regenerate existing assets automatically or merge to main.
