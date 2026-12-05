# Wanderer — Production Simplification V5.1

V5.1 supersedes conflicting requirements in earlier simplification drafts. This roadmap preserves existing production paths and project data while making complete full-frame artwork the standard for new Still and Animated Shots.

## Project and governance

- Repository: `jeromeongcz/Wanderer`
- Reviewed baseline: `main` at `d048187a0e250eef043b508d10ffd917fe8a7c01`
- Implementation branch: `feature/super-simple`
- Default PR target: `develop`; reconcile `main` and `develop` before a PR.
- No automatic merge. Do not merge to `main` without separate explicit authorization.
- Preserve unrelated work and follow repository safety/security requirements. The user has explicitly authorized continuing through all roadmap phases without pausing at each phase gate; this authorization does not allow destructive handling of unavailable real project data, live provider calls outside the defined scope, committing, or merging.
- The actual Mac project workspace is unavailable in this environment. Real-project backup/restore checks are deferred; do not infer their success from fixtures.

The user has authorized implementation and decision-making. This does not authorize destructive changes to a sole copy of real project data. Do not modify Wander Studio.

## Product direction

Wanderer is an AI-directed cinematic storytelling studio, not a general animation engineering or 3D filmmaking platform. Preserve satisfactory ComfyUI quality and native HyperFrames export. Standard production is:

`Scene → Shot → Complete Visual States → Animation → Composition → Export`

A Still Shot uses one complete illustration held for its authored duration. An Animated Shot uses an ordered set of consistent complete illustrations. Optional layers remain available for advanced and legacy workflows. Character, environment, object, style and shot continuity are essential objectives, but technical tests do not prove artistic consistency.

Retain the four-stage workflow: Creative Studio; Visuals & Animation; Compose & Refine; Export & Publish. Simplify production code before major UI redesign. Do not add a competing asset planner, production representation, renderer, or movement registry.

## Phase 0 — Baseline and operational boundary

### 0A: source and documentation assessment

Record the exact commit, branch, worktree, source paths, existing validators, renderer and fixture evidence. Reconcile implementation against source rather than relying on old roadmap claims. Identify the representative project, but do not inspect or modify unavailable real data.

### 0B: operational recovery

Requires the Mac workspace. Create a consistent backup, restore it in isolation, verify project and asset integrity, and record recovery evidence before real-data migrations or repairs. Measure only necessary local production operations; respect ComfyUI/render exclusivity and provider budgets.

**Gate:** source baseline and fixture procedure are reviewed. Real-project recovery remains deferred until the Mac workspace is available. No application change is justified by assuming the real project is safe.

## Phase 1 — Bounded implementation

Proceed in small compatibility-preserving slices:

1. **1A — Focused inspection:** identify current full-frame/layered paths, authoritative artwork planner, readiness checks, timing evaluator, renderer, confirmed duplication and obsolete code.
2. **1B — Full-frame coverage:** extend the existing planner/readiness/render integration for complete still images and ordered complete states. Preserve legacy layered background coverage. Test missing artwork, timing gaps, final hold, frame visibility and preview/export parity using fixtures or synthetic data. Do not redesign the UI.
3. **1C — Creative validation:** remove unnecessary movement whitelists from creative approval while preserving concrete provider, generation and renderer checks.
4. **1D — Consolidation:** consolidate only confirmed duplicated production logic relevant to this path; preserve adapters and existing behavior.
5. **1E — Cleanup:** remove only confirmed dead or obsolete code that is not required by legacy projects.

**Phase 1 gate:** full-frame coverage is recognized by existing checks; missing coverage blocks production; legacy layers remain compatible; creative approval is open-ended; execution safeguards remain; focused tests and typecheck pass. Implemented on this branch; evidence and caveats are recorded in `PROGRESS.md`.

## Phase 2 — Creative Studio

Keep existing workspaces: Research & Ideas, Script Writing, Scene & Shot Planning, Visual Identity, Review & Approval. Preserve versioned plans, factual sources, targeted refinement and undo/redo. Use one unified plan request where practical. Make shots primary and technical sequence/action scheduling optional. Derive Still/Animated classification and visual states from shot intent. Keep creative-plan approval independent of artwork, animation and export readiness. Missing artwork or unverified artistic motion is not a creative-plan defect.

**Gate:** ordinary plans can be reviewed without advanced controls; old plans remain compatible; timing and structure remain valid. Partial implementation: shot summaries, visible movement direction and collapsed advanced details are present. Full simplified shot editing is not complete.

## Phase 3 — Identity and continuity

Carry applicable character, environment, recurring object and project art-direction specifications into shot prompts. Preserve approved references and reuse. Permit intentional story changes. Inspect installed ComfyUI workflows before selecting available conditioning; never download models automatically or claim that seeds/references guarantee visual consistency.

Technical tests may establish reference inheritance, prompt continuity, reuse and selective invalidation. They cannot establish newly generated artistic consistency. No new artwork or benchmark is required solely for verification.

**Gate:** identity instructions and dependencies are preserved without forcing unused turnarounds, expression sheets or empty backgrounds. Prompt inheritance and dependency behavior are fixture-tested; generated artistic continuity remains unverified.

## Phase 4 — Full-frame artwork

Use the authoritative planner and existing ComfyUI integration. Generate one complete image for a Still Shot and only the meaningful complete states needed for an Animated Shot. Reuse compatible approved assets. Keep separate layers, alpha preparation, background removal, masking and inpainting optional. Preserve originals, approvals and history. Support missing-only and targeted generation, cancellation, retry and restoration.

**Gate:** full-frame is standard; legacy layered projects still work; missing-only planning and version history remain correct. Full-frame generation is supported through existing planner/ComfyUI workflow and missing-only generation controls. Live generation is not part of this roadmap and remains unverified.

New projects now default to the full-frame sequence format, and new manually added scenes/shots start with one complete still image requirement. The legacy scene workflow remains selectable. Existing saved projects and their format settings are not migrated or rewritten.

## Phase 5 — Animation

Reuse existing animation, timing, preview and HyperFrames paths. Hold a Still Shot image for the authored duration; optionally apply existing camera/effects. Schedule Animated Shot states in order, with valid shot-relative times, each state visible until its successor and the final state held through shot end. Require no blank-frame gaps; report authored timing gaps. Verify state visibility at output FPS. Preview, scrubbing and export use the shared evaluator. Avoid inappropriate crossfades and do not describe image translation as articulated motion.

Do not require skeletal rigs, layers or new interpolation/GPU engines. Allow targeted state replacement, timing correction and selective regeneration.

**Gate:** still and animated coverage, timing, final hold and preview/export parity pass fixture tests; no competing animation engine. Fixture verification is recorded; rendered artistic quality is not asserted.

## Phase 6 — Interface simplification

Only after production code and workflow are simplified, organize Visuals & Animation around References, Artwork, Animation and Scene Preview. Present shots and complete states by scene; keep detailed sequence/action editing optional. Consolidate generation and approval controls, use authoritative missing-asset counts, preserve Jobs, notifications, progress, retry and cancellation. Keep controls truthful and usable on desktop and mobile.

**Gate:** standard production does not require layer management; existing advanced controls and operations remain available. The four requested workspaces are primary navigation. Secondary artwork preparation, history and approval controls are collapsed by default, with browser coverage for reveal and use. Sequence/action tools remain under the explicit advanced details control in Creative Studio.

## Phase 7 — Compose & Refine

Preserve native composition. Retain whole-video preview, scene/shot timing, narration/dialogue, captions, music, ambience, effects, transitions, essential trim/reorder, audio levels, ducking, caption styling and supported undo/redo. Mark estimated caption timing accurately. Do not build a professional multitrack editor or regenerate unrelated artwork.

**Gate:** existing composition works with still and animated full-frame shots; affected timing updates are selective. Existing composition was retained; no separate editor or unrelated redesign was introduced.

## Phase 8 — Export & Publish

Retain HyperFrames, supported resolution/frame rate/aspect ratio, MP4/SRT, caption options, progress, cancellation/retry, output inspection, export history and publishing kit. Export remains deterministic and does not call a language model. Preserve technical coverage and stale-export validation.

**Gate:** existing native export remains functional for complete full-frame artwork and legacy layered projects. Native renderer integration is reused; no new sample render was produced under V5.1.

## Phase 9 — Integration and verification

Remove only confirmed obsolete code. Use existing fixtures and necessary targeted unit/integration/browser tests, typechecking and production build. Preserve old projects, plans, assets, approvals, ComfyUI settings, jobs and rendering. Document verified, partially verified, open and deferred requirements. Do not create new cinematic samples, artwork benchmarks, artistic scoring exercises or reference-video comparisons.

**Completion:** full-frame is standard; separate layers are optional; animated states maintain timing and visual coverage; creative direction is open-ended; technical execution remains validated; legacy projects and approved artwork remain compatible; targeted verification passes; no duplicate production system exists. Human artistic consistency remains unverified unless established during ordinary user production.

## Verification and evidence

Separate technical availability, automated tests, fixture/rendered evidence, live operations and human artistic acceptance. A passing test or render does not prove visual quality, natural movement or identity consistency. Preserve historical Forest Journey and 60-second fixture evidence without expanding it. Real Mac backup/restore and operational checks remain open. Do not claim unverified requirements complete.

## Deferred scope

Do not expand Three.js, Blender, text-to-3D, custom 3D, photorealism, auto-rigging, motion capture, advanced physics, professional multitrack editing, new GPU-heavy engines, mandatory paid APIs or Series Studio expansion. Preserve existing compatible experiments.
