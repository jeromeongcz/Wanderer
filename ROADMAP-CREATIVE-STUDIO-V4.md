# Creative Studio V4 — Staged generation and recovery

Base main: d64094aeb07eeffcf85b6f765f7c3411babe08f1 (Visual Production V5.2).
Branch: feature/creative-studio-v4.

## Workflow
1. Generate Creative Plan: narrative-only contract (title, hook, story arc, script structure, scene beats/durations, narration/dialogue, story identities and props). No provider-generated production sequences or action records. Validate exact requested duration and explicit scene count.
2. Script Writing: independently editable script and explicit script approval, bound to narrative and brief fingerprint. No automatic provider call.
3. Scene & Shot Planning: generate one selected or next missing scene, or a deliberate batch of up to three missing scenes. Separate AI route. Each scene's compact shot schema contains complete ordered visual states, optional visible-identity/state overrides, creative motion intents and exact approved speech allocation. Compile persistent IDs, full-frame sequences and speech cues locally; no redundant action timing records. Validate one scene's duration, scope and speech before saving. Batch saves each valid scene before the next call and stops at failure. Failed stage recovery uses the saved response and exact draft revision.
4. Review & Approval: require current script approval and completed scene planning before normal production validation. Existing four-stage main workflow unchanged.

## Implementation tracking
- Implemented narrative/production schemas, script generation, script editing and approval, independent scene generation, bounded batches, local full-frame compiler, stage/revision gate, separate provider routing, progress, recovery integration and legacy plan isolation.
- Existing deterministic local repair and strict validation remain in use. Added read-only diagnostics for overlapping complete-shot compositions incorrectly nested inside one shot and missing duration. Reports a possible grouping without silently splitting creative content.
- Local compiler avoids generating redundant movement-channel actions; a general scheduling solver for arbitrary legacy actions and automated structural split/repair proposals remain separate work. No new AI repair calls.
- Manual identity editing and V5.2 state override support retained. Initial speech timing is proportional to word counts, not measured synthesized speech; review and adjust it. The compact schema uses existing story identity registrations; detailed global art direction remains editable. Minimum structured-action-count briefs must remove that requirement to use compact scene planning.
- Existing saved drafts remain usable in the legacy workflow unless the user chooses staged regeneration. Previous versions/media are retained. Changes to narrative or relevant brief invalidate approval; individual changed scene bases become pending.
- Added compiler and structural tests and updated browser test to exercise script approval and per-scene planning. Combined CI 47918256307 passed before the final isolated-compiler, bounded batch and diagnostics slices; exact-head CI still required.
- No main merge, Mac sync, live Codex/Claude/OpenRouter requests, or artwork generation in this implementation session.

## Acceptance
Verify full typecheck, build, unit and mocked browser suites at exact branch HEAD. Verify new 187-second story returns complete narrative; script approval uses zero extra provider calls; each selected scene compiles into independent shots; failed batch preserves completed scenes and exact recoverable response; no premature final approval. Verify old projects load without regeneration and test mobile layout. Live provider token/quality comparisons are unmeasured. The supplied 30-second failed response is represented by a reduced structural regression fixture, not the full private raw JSON.
