# Visual Production V4 acceptance procedure

Status: implementation on feature/visual-production-v4; CI and live Mac acceptance must be verified before sign-off. Synthetic/mocked tests prove policy, persistence, UI and playback contracts only, not artistic quality.

## Read-only baseline
- Check out the feature branch only when authorized; do not overwrite dirty local work.
- Run the existing read-only diagnostic: `node scripts/inspect-visual-production.mjs "After Hours"` (optional actual workspace database path as second argument).
- Keep the report private. Capture any retained ComfyUI history from the original failures separately. Never reconstruct missing historical graphs as observed facts.
- Inspect local model and node capabilities using Wanderer's existing Image Generation Settings. No download or installation is authorized by this acceptance procedure.

## First live test, only with explicit generation authorization
1. Keep the approved creative plan and old draft/approved artwork. Select Scene 1, **Doors begin to open**, and no other shot. Confirm authored current visual states, framing, visual focus, visible text if needed, and the preserved geometry/lighting. If the approved plan must change, unlock/reapprove explicitly rather than silently modifying it.
2. Enable Approve opening frame first when configuring the project (optional; currently defaults off for legacy compatibility). Do not batch the whole scene.
3. Inspect the opening generation request. Check actual checkpoint, complete positive and negative prompt, selected/omitted identity and style references, conditioning purpose/window/weight, independent source, and compiler omissions. Resolve essential prompt omissions before dispatch.
4. Generate one opening candidate only. Inspect on a phone with audio off: closed doors, complete elevator interior, correct camera/architecture/light, no character-reference portrait or replicated corridor. Save the separate visual assessment. If it fails, keep the candidate and correct only that request; do not generate dependent states or approve failed art.
5. Prepare/approve only the accepted opening image. Generate the partially open state first, inspect its actual source and change magnitude, then the open state. Use the per-state preservation direction and explicit change magnitude where necessary. Stop on any mismatch; retain drafts and selectively regenerate only with confirmation.
6. Inspect all three versions side by side and scrub/play the shot. The doors must visibly progress from closed to partly open to open, the same location and camera must remain recognizable, and the intended reveal must be legible muted on a phone. Record the actual visual assessment of each chosen version.
7. Explicitly approve only the reviewed artwork and shot. Export the selected scene/shot using the existing native pipeline where applicable; check timing, sampled state boundaries and visual agreement with preview. Export success alone is not acceptance. Do not batch the other shots until the real reveal passes.

## Integration-hardening checks before live generation
- Confirm the latest combined CI is green; do not confuse pushed implementation with verified acceptance.
- Confirm artwork with a replaced source is Outdated, not Approved; history remains accessible. Reference changes invalidate only dependent current recipes. Older multi-reference versions without complete evidence may require review/regeneration, never deletion.
- In Creative Studio, explicitly list visible identities for each state (unset inherits shot membership, empty means none), and override any changing foreground/background/composition/text. Do not force the whole shot cast into every prompt.
- Inspect the exact one-frame recipe before requesting targeted generation. If settings/references/source changed, re-inspect. Normal batch generation still records the saved recipe and resolved dispatch graph.
- Click artwork thumbnails in Visuals & Animation: the modal must show the exact saved version, not a different image. Compare original/prepared where available; use Escape/Close, including mobile. A CSS thumbnail does not imply separate low-resolution derivative storage.
- A failed visual review blocks shot approval even if technical playback succeeds. Resolve it or record an explicit version-specific acknowledged exception; do not mistake an acknowledgement for an artistic pass. Reapprove shot and composition separately.

## Expected evidence
- Original generation records or documented absence.
- Actual installed node capabilities and checkpoint.
- Three selected candidate IDs and exact confirmed workflows, visual assessment results and any corrections.
- Preview/scrub/export verification and phone-muted review.
- Count local image generations and any explicitly authorized provider calls. This implementation invokes no live image generation or AI provider itself.
- No claim of isolated identity, exact text rendering, region masking, interpolation or universal artistic success without measured evidence. Current adapter has one whole-image identity branch; its reduced conditioning window is a hypothesis to test, not proof.

## Current blockers
This environment cannot access the user's Mac workspace, After Hours saved plan/assets, or installed ComfyUI. Actual visual acceptance, calibration and original generation metadata remain open; don't merge solely on the basis of a successful mock render.
