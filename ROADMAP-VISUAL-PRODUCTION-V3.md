# Visual Production V3

## Reference Readiness & Generation Synchronization

Baseline: main at 7f86a0e; implementation branch feature/visual-production-v3.

Implemented in this slice:
- Backend reference statuses distinguish missing, outdated, current candidates awaiting approval, approved and failed. Historical images alone cannot satisfy readiness.
- Full-frame readiness resolves visible shot characters, the shot environment and required objects independently of the sequence primary subject. Character and environment consistency preferences are independent.
- Project Selection uses a responsive six-count layout with tappable identity attention rows and counted generation controls. Scoped artwork summaries expose separate status counts. Reference cards use the same backend status. Generation controls distinguish missing, updated and all required references; current review candidates are kept.
- Existing approved reference versions and media remain preserved. The Night Office Tower/Mateo synthetic regression demonstrates two blockers: one outdated, one missing.

Remaining review/implementation work:
- Rich confirmation with individual checkbox selection and bulk candidate approval.
- Active generation status presentation and explicit Not Required labels in the project identity inventory.
- Comprehensive consistency-preference and explicit conditioning selection alignment in the dispatch inspector, plus coverage of every scenario in the requested verification matrix.
- Browser acceptance on mobile and desktop and verification against the real Mac project.
- Regeneration & Asset Lifecycle Management remains deferred; no Trash or replacement lifecycle added.

Verification: 31 image-generation integration/unit tests, typecheck and production build passed for this slice. No live image generation or benchmark video. Build retains the existing bundle-size advisory.

## Universal Prompt & Reference Conditioning V2

### Baseline and reference-selection slice (implemented)

Baseline 0e6e63b on feature/visual-production-v3. The existing sequence planner, reference requirements, workflow and generation inspector remain authoritative. The reported After Hours saved images/metadata are not available in this Cloud checkout; historical settings were not verified. No live generation was run.

Full-frame planner rows now carry derived shot framing, current state and visible identity names/kinds. Selection considers current approved references for those identities, independently respects character/environment consistency settings, ranks relevance to framing and named subjects, and retains explicit user reference overrides. The current single-identity-image limitation and each candidate's selection/omission reason are exposed in the existing inspector and retained in newly generated image metadata. Environment images retain the existing style-only automatic conditioning behavior.

Verified: 33 image-generation tests, typecheck and production build. Cases cover character, object and environment focus, disabled settings, unavailable references and actual full-frame character-reference dispatch. Technical evidence does not prove artistic composition. The ranking is a deterministic heuristic over existing framing fields, not semantic visual understanding.

### Remaining implementation order

1. Structured visual prompt compilation, state isolation and complete-fragment budgeting with recorded omissions.
2. Adaptive conditioning based on structured visual changes; independent compositions per shot.
3. Optional opening-frame approval gate with normal batch mode retained.
4. Exact-text requirements, verified overlay integration or explicit limitation reporting.
5. Requested recipe versus finalized dispatched-workflow metadata, fingerprint and inspector presentation.
6. Full acceptance matrix, browser review, and approved ordinary-production artwork review when live generation is separately authorized.

Regeneration & Asset Lifecycle Management remains deferred. Existing approved artwork and metadata are preserved; no automatic artwork regeneration, model download or creative-plan request is performed.

## Rendering Style Library & Visual Selector — 2026-12-07

The authoritative registry is app/shared/rendering-styles.ts (version 1). All six legacy names are preserved and twelve new names are accepted by the existing config validator. It defines stable IDs, categories, local preview assets, concise positive/negative guidance, initial model-family recommendations, prompt-format preference and use cases.

Creative Studio reuses SampleGrid: six featured styles, View all 18, grouped categories, current selection retained when collapsed. Technique, genre, visual theme, quality and checkpoint remain distinct settings. Local SVG previews are original, schematic technique illustrations and are not generated checkpoint examples. They require no runtime AI or external image URLs.

Style guidance is included in creative planning, reference prompt compilation and full-frame prompts. New generation metadata records requested/effective rendering style, registry version, theme, style guidance and requested/actual checkpoint. Explicit checkpoint support checks remain enforced; no model download is introduced. An existing reference with recorded style differing from the explicit current style becomes outdated without deleting its versions. Unknown historical styles remain unknown.

Verification: 48 focused Creative V2/image-generation tests passed; typecheck and production build passed. A focused browser check at 1440×900 and 390×844 verified six featured styles, expansion to 18, selectable cards, local thumbnail decoding and no horizontal overflow. All 18 thumbnail files and server config/style compilation values are covered by regression checks. The build retains its existing bundle advisory.

Limitations: artistic output of new techniques has not been verified with live generation. Schematic thumbnails are not photorealistic model output samples. Comprehensive visual production V2 compiler/metadata and asset lifecycle work remains tracked separately; no automatic artwork regeneration or deletion was performed.
