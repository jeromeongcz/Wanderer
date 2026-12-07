# Creative Studio V4.1 — Reliability hardening

Base: V4 4c02777e19b1981faf06afb9479c542e854ef669 (CI 47921474303 passed).
Keep staged narrative and bounded scene generation, four-stage workflow, local full-frame compilation, existing identity and artwork history, and explicit provider authorization.

| Phase | Status |
| --- | --- |
| 1 Durable responses | Implemented database receipts before compiler validation, one per adapter response including batch constituents; retain failed responses without global five-result eviction. Exact provider transport errors or responses never returned by the adapter cannot be recovered by this layer. No automatic re-request. Full raw-history browsing and configurable retention UI remain open. |
| 2 Authoritative validation | Core staged compile and recovery paths shared; legacy targeted refinement, manual edit and older repair paths retain existing validators. Full unified registry is incomplete. |
| 3 Narrative completeness | Exact duration and requested count for staged narrative/approval; large missing positive duration and malformed hierarchy guarded in legacy full-plan generation, cache and recovery. Legacy minor timing repair remains; not a semantic completeness guarantee. |
| 4 Revision/dependency fingerprints | Separate story/production inputs, effective scene planning prompt basis, exact revision/context guards for batches, adjacent continuity and visual preferences. Existing V4 staged receipts may need explicit script reapproval and scene reconfirmation; no forced regeneration. |
| 5 Recovery preview/apply | Same compiler and exact reviewed snapshot retained by bounded preview cache, bound to source and draft revision. Re-preview after restart/eviction. |
| 6 Identity/art direction | Preserve recognized recovered canon fields and existing approved identities; include visual guidance and production preferences in scene planning. Visual Identity tab before Scene & Shot Planning. No additional mandatory AI stage. Detailed identity establishment remains an editable user/refinement task. |
| 7 Scene compiler | Explicit script approval gate, strict shot durations, duplicate/invalid field checks, scoped clone/validation, exact speech match. Presentation-frame and semantic artwork validation remain existing downstream checks. |
| 8 Playback conflicts | Shared playback occurrence overlap evaluator for validation/repair; bounded scheduling remains conservative for cycles/events/ambiguous dependencies. |
| 9 Repair integration | Existing local repair controls available with completed staged scenes; strict safeguards remain. General structural repair registry/complete scope isolation still open. |
| 10 Cache and token scope | Versioned compact planning inputs, explicit no-provider compatible scene reuse, provider-supported OpenRouter Free output budgets (8k narrative / 12k scene, endpoint must verify capacity). Codex/Claude rely on bounded schema/context; live caps and usage not measured. |
| 11 Production handoff | Exact approved speech cue content verified; proportional speech cue duration is estimated. Existing camera and motion execution paths retained; no new semantic motion verification or measured audio/camera calibration. |
| 12 UI and approval | Explicit script unlock, identity-before-planning tab order, scene reconfirmation and cache reuse; existing plan remains visible. Final mobile verification pending. |
| 13 Compatibility | Retain legacy plans, media and previous revisions. Reconfirm stale staged plans locally where valid. Actual local database compatibility and old-version restoration beyond tests remain unverified. |
| 14 Regression | Added focused tests for visual dependencies, canonical recovery, receipt durability and cache reuse; existing staged and batch recovery regressions retained. Core combined CI 47923356521 passed before later UI, cache and snapshot changes. Final exact-head CI required. |
| 15 Live acceptance | Not run. Requires authorized local Mac/provider access and actual project data. |

## Release gates
Check exact-head CI, including typecheck, production build, unit and mocked browser suites. Verify that interrupted stages retain their received response, failed batches retain prior completed scenes, no-token recovery uses the exact reviewed draft, stale dependency changes never silently preserve approval, and cached response reuse never falls back to provider dispatch. Test full 187-second narrative and four independent After Hours shots on the local Mac. Inspect actual image/motion/audio quality and token usage. Do not merge before verification and explicit user authorization.
