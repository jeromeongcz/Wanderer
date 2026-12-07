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
