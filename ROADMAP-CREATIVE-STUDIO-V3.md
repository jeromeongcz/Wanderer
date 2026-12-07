# Creative Studio V3 — Fix All Blockers
Branch: feature/creative-studio-v3. No main merge without authorization.
## Phase 1: deterministic full-frame endpoint repair
- Implement shared pure final-pose boundary correction, explicit revision-bound preview and selected apply, generation-time normalization, and consistent structural pose-timing blockers.
- Verify against the actual shared frame evaluator at both 24 and 30 fps. Preserve durations, pose descriptions, media and existing reference approvals. Reuse existing versioned persistence; no AI dispatch.
- Synthetic twelve-shot regression supplied; actual After Hours project data is not available through the repository.
- Phase 1 CI passed typecheck, build, unit and mocked browser suites (run 47755554460). Actual saved draft remains unavailable.
## Phase 2: classification and grouped boundary corrections
- Implement stable blocker codes/IDs, explicit repairability categories, shared counts, unresolved issue review and grouped first/final floating-point boundary repairs.
- Add synthetic API tests for selection, confirmation, stale revision/receipt, no unintended edits, version history, current artwork fingerprint reuse, zero provider requests and partial repair. Phase 2 CI passed typecheck, production build, unit and mocked browser suites (run 47756286915).
## Phase 3: action clock and derived-field repair
- Reuse actual wall-clock millisecond conversion in action validation and playback. Reject true overruns.
- Add reviewed fixes for invalid full-frame count hints and explicitly static zero-speed holds; reuse in generation normalization. Preserve partial repairs only when pre/post structural diagnostics demonstrate no new errors.
- Synthetic regression coverage added; Phase 3 CI passed typecheck, production build, unit and mocked browser suites (run 47757201203).
## Phase 4: exact identity aliases and duplicate ID safeguards
- Group exact unique registered references by shot; preserve roles, roster identities, approved reference media and all authored text/timing. Unknown or ambiguous references and duplicate persistent IDs remain manual blockers.
- Share registered alias resolution with AI normalization. Keep existing generated cross-shot sequence remapping when local links resolve, reject ambiguous same-shot linked duplicates. Never rename existing persistent IDs without verified lineage.
- Synthetic API/unit coverage added; Phase 4 CI passed typecheck, build, unit and mocked browser suites (run 47758120949).
## Phase 5: authoritative derived motion coverage
- Share the actual action occurrence evaluator and recompute current motion coverage for creative review, editing, approval normalization and animation compilation. Do not treat scheduled state changes as proof of visible physical action.
- Add regression coverage for stale flags, excluded endpoint states, short states, frame-rate differences, repeating event offsets and selective downstream approval behavior. Phase 5 run 47759145011 passed typecheck/build but failed two tests (incomplete action fixture and missing preview scope); corrected in Phase 6.
## Phase 6: integration hardening
- Correct Phase 5 regression fixtures to supply valid action speed/transition and explicit whole-project preview scope. Keep all original coverage and downstream assertions.
- Bind repair receipts to project context and exact offered edits. Compare selected proposals again before persistence and recheck current draft inside the transaction.
- Add injected SQLite write-failure regression and changed-project-context receipt regression. Phase 6 CI passed typecheck, build, unit and mocked browser suites (run 47759647551), including the Phase 5 downstream approvals and export-gate regression.
## Phase 7: historical artwork and native acceptance
- Match retained approved full-frame timestamp variants against the complete current legacy recipe, including current reference revision. Reuse only an existing matching key; do not change old bindings or metadata. Bounded to the latest 30 retained approved snapshots, and only used when current requirements are missing and unmatched approved bindings exist. If history is unavailable, do not guess.
- Add synthetic historical-key regression and a loopback-only native HyperFrames MP4 and browser scrubbing test using local color plates, not generated art. Phase 7 CI passed (run 47760402725): 268 unit tests, two platform skips, 13 mocked browser tests, browser smoke and native repair export test.
## Phase 8: mobile repair acceptance
- Surface before/after counts, affected scene/shot counts and zero AI usage. Test real UI cancellation, partial selection and explicit approval on mobile. CI pending.
## Further phases (not implemented)
- Add further independently safe structured action and derived-field repair rules. Coverage values now refresh through validation and are derived live; explicit repair does not rewrite unrelated saved derived fields. Duplicate historical identifiers require a verified dependency graph before any rename; do not guess ambiguous changes.
- Broader cross-rule grouping, actual saved After Hours regression, historical fingerprints without retained evidence and real project visual acceptance remain open.
- Keep creative and ambiguous changes manual or explicitly AI-assisted; ordinary review is non-mutating. Never regenerate a plan or approve it automatically.
Review at the phase boundary per AGENTS.md.
