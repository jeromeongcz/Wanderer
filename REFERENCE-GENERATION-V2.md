# Wanderer — Reference Generation V2

Status: Phases 0–2 complete (Gates A and B passed). Phase 3 run; Gate C reviewed but not declared passed. Phase 4: no feature met its trigger. Flat text placement built. Gate D checked; see PROGRESS.md.

## Goal

References keep their intended identity without forcing their composition onto shots, and what the author wrote reaches the image model. See better images early; build larger features only if test images show they are needed.

## Working rules

- Base `main`, branch `feature/reference-generation-v2`.
- One phase at a time. Stop at each phase boundary for review (AGENTS.md).
- Pull request to `main`. Never merge without explicit approval.
- ComfyUI and native HyperFrames stay. Mac mini M1, 16 GB. No new mandatory provider or paid API.
- Never approve automatically, replace an approved reference, delete history or change live project data.
- Database changes are additive and safe to run twice.
- No live image generation outside the approved test budget (Phase 3).
- A failed mandatory gate is resolved before the next phase starts.
- Record actual results, and keep technical correctness separate from visual quality.

## Starting point (checked 2026-12-08, `main` at b0d326e)

Already done, not to be rebuilt:

- New candidates and "generate another" take unused seeds, including after discard.
- Reference candidates are read per project, so other projects no longer hide them.
- Full-frame reference conditioning is reduced (commit a6d1852): environment at most 0.35 as style transfer, character 0.30 (0.45 for portraits), delayed and ending early. An explicit selection keeps full strength.

Open problems seen in *The Elevator to Nowhere*:

| Problem | Evidence |
|---|---|
| Frames copy the environment image | 21 saved frames used a corridor reference at 0.65. All were made **before** a6d1852, so the current setting is untested on real output. |
| Clothing and hair never reach the character prompt | A 72-word limit is used up by style and instruction sentences. |
| Object reference shows a person | Newspaper prompt carries "natural anatomy" and does not exclude people. |
| Required text is suppressed | Positive says "no text", negative says "text". |
| Cutouts are damaged | Characters and objects get an automatic transparent copy; shirts and background are erased in patches. |
| One environment covers three places | Office, elevator and abandoned floor share one description. |

Known bug on `main`: manual seed mode is not reproducible. The unused-seed change moves a manual seed forward (1234, then 1235, 1236 on repeat generations). Fixed in Phase 1. Projects on automatic seeds are not affected.

Known failures before any change: 2 local-voice unit tests, 11 of 20 longer browser tests, and `tests/browser.mjs`.

## Phase 0 — Trustworthy tests

- Record the baseline commit; run typecheck, build, unit and browser tests.
- Find the cause of each existing failure before classing it as related or unrelated.
- Fix failures that affect reference generation, artwork review, approval, preview, seeking or export, whether the fault is in the test or the app.
- Document and isolate unrelated failures with their cause. Do not let them delay visual work.
- Do not weaken valid assertions.
- Save sanitized fixtures for the character, environment and newspaper cases.

**Gate A:** every related failure is fixed, every unrelated one is explained, and there are no new regressions.

## Phase 1 — Reference prompts

Give identity references their own prompt compiler, separate from shot artwork.

- Order: identity details first (clothing and hair for characters), then framing, then style.
- Remove instruction sentences such as "Follow this specified identity".
- Never cut a phrase in the middle. If something does not fit, say which field was left out.
- Character: one person, neutral pose, plain background, complete in frame.
- Environment: the one named location, no people unless required.
- Object: only the object, plain background, no anatomy wording, exclude people and hands.
- When the identity requires visible text, drop "no text" and the "text" negative. Do not claim the text is correct.
- Keep manual prompt overrides.
- Existing approved references stay valid when the compiler version changes.
- Cinematic shot prompts are unchanged.

### Seeds

| Case | Seed |
|---|---|
| Generate another candidate, automatic mode | Fresh |
| Regenerate a rejected image, automatic mode | Fresh |
| Generate after discarding, automatic mode | Fresh |
| Manual mode | Exactly the selected seed, every time |
| Reuse a previous seed | That seed and its settings |
| Lost connection | Recover the original request before submitting another |
| Interrupted generation retried (ComfyUI lost the job or image) | Original seed and recipe |

- Today a lost connection starts no automatic retry; add a test that keeps it so.
- Today a lost job or image retries with a new seed; change it to keep the original.
- Retries stay bounded. Add no new automatic retries.

### Inspect before generating

Before ComfyUI starts, show for each image:

- Positive and negative prompt, editable.
- Model and checkpoint, seed, resolution.
- Identity fields that did not fit the prompt.
- Conditioning reference, its strength and timing.
- Estimated time.

The values shown are the values submitted to ComfyUI. If the prompt, seed, model, conditioning or any other input changes after inspection, generation is refused until the recipe is inspected again. Full-frame generation already has such a check for a single inspected image; reference generation rebuilds the recipe when started. Extend the check to reference batches and require it there. Test that a change after inspection dispatches nothing.

The server stores the inspected recipe, or a fingerprint of it, covering every submitted value, including automatically allocated seeds and the revisions of the identity, reference and source assets used. Generating from an inspected recipe uses its seeds; it must not calculate a different unused seed. If an input or asset revision has changed, or an inspected seed has been used since, refuse and ask for a new inspection instead of substituting one. Test that the seeds submitted equal the seeds inspected.

Correcting a prompt here uses no image generation and no AI tokens. The server already has a preview request that dispatches nothing (`/imagegen/plan`) and stores prompt overrides; check what it returns and add only what is missing, mainly the screen.

## Phase 2 — No more cutouts

- All newly generated references **and full-frame artwork** are opaque, and no automatic background removal runs.
- Shot plans can still ask for transparency per sequence. Ignore it for new generation without rewriting saved plans, and test that existing artwork and approvals do not become outdated because of this.
- Reject a transparent import offered as full-frame artwork, with a clear message. Do not flatten it.
- The background-removal model is no longer reported as needed.
- Remove cutout controls from the active screens and refuse the retired operations in the API.
- Keep existing transparent assets and their originals readable. Do not flatten or swap them.
- Handle queued or interrupted legacy jobs safely.
- Deleting the unused segmentation code is a later, separate change.

**Gate B:** targeted tests, typecheck and build pass with no new failures.

## Phase 3 — Test with real images

Needs approval to generate. Maximum **10 submissions**:

| Test | Images |
|---|---:|
| Character reference | 1 |
| Office environment | 1 |
| Elevator interior | 1 |
| Future newspaper | 1 |
| Representative full-frame shots, including two consecutive ones | 4 |
| Targeted corrections | 2 |
| **Total maximum** | **10** |

- Every submission counts, including failures and retries.
- Turn automatic quality retries off. One job at a time.
- Work in a copy of the project: a separate copy of the workspace folder, without the API key file. The one-job lock is per workspace, so do not generate in the live app at the same time.
- Add the office and elevator as separate environments by hand. No new data model.
- Exceeding the budget needs explicit approval.
- If shots still copy the reference, spend corrections on strength and end point, or on text only for environments.

### Gate C — visual acceptance

| Type | Must show |
|---|---|
| Character reference | Intended identity; authored clothing, hair and appearance; sound anatomy, complete in frame; no other subjects or cutout artifacts |
| Environment reference | Intended location; fitting architecture, materials and lighting; consistent style; no unrelated subjects |
| Object reference | Intended object, completely visible; no people, hands or scenery; fitting shape, materials and distinguishing features |
| Full-frame shot | The story beat; its own composition, not the reference's; recognizable character and place; believable progression and continuity |

Pass mark: all four references and at least 3 of 4 shots. Both consecutive shots must pass, so the one allowed failure is elsewhere. The pair must also work together, judged by playing them in preview: same face, clothing, room and lighting, with only the intended change between them. If the budget runs out before a fair judgement, record the gate as **inconclusive**, not failed: one image cannot separate a bad prompt from bad luck.

Readable newspaper text is not needed to pass this gate.

You review the images. Mocked tests cannot pass this gate. Without approval to generate, report "visual quality not verified" and stop.

## Phase 4 — Optional work

Nothing here starts automatically. Build a feature only when Phase 3 shows the need, and plan and approve each one on its own.

| Candidate | Build it if |
|---|---|
| Identity variants (views and places under one identity) | Separate identities by hand are too awkward or lose consistency |
| Variant-aware reference selection | Variants are built |
| Reference-specific review checklists | Bad references are being approved |
| History pagination, comparison and restore | Existing history controls fall short |
| Workspace and preflight cleanup | New controls make the current screens hard to use |

### Exact text composition

Final artwork that depends on exact text must not be approved until the text is correct. *The Elevator to Nowhere* needs two readable texts, as authored in its plan:

- Newspaper headline: “Missing Office Worker Finally Found After 20 Years.”
- Phone message: “Don't get off at the ground floor. That's where they found your body.”

This is a **mandatory follow-up for that project's production readiness**, even if the Phase 3 reference tests pass. Plan it first after Gate C, starting with flat placement of the authored wording; perspective-aware placement comes later if needed. The result stays opaque and editable, with version history.

It does not block delivery of the reference work: that can ship with text listed as a limitation, while the project stays not production-ready. Until placement exists, text can be added in an image editor and the finished opaque frame imported.

The newspaper is described only as dated twenty years ahead. Do not invent a date; if one must be visible, the author supplies it.

## Gate D — Production integration and delivery

After Phase 3 and any approved Phase 4 work, verify:

- Creative Studio integration.
- Required reference counts match what can be generated.
- Reference review and approval.
- Full-frame generation, and review and approval in Scene Assets.
- Preview, timeline seeking and native HyperFrames export.
- Historical artwork and references still open; existing approvals preserved.
- Typecheck, production build and final regression results against the Phase 0 baseline.
- IMAGE-GENERATION.md, UI-UX.md and PROGRESS.md updated.

Then open a pull request to `main` listing results, test images and remaining limits. Do not merge without explicit approval. Do not call the work production-ready while any mandatory check is incomplete. Do not call *The Elevator to Nowhere* production-ready until both texts are correct in its approved artwork.
