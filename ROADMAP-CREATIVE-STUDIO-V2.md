# Creative Studio V2
Base: Wanderer main at `1cec33b`. Branch: `feature/creative-studio-v2`. Review into main only; no merge without approval.

## Baseline
Main already has the four-stage project workflow, server workflow gates, editable unified script/scene draft, reviewed sources, manual mode, AI confirmation, three provider adapters, version compare-and-swap, caching, persistent jobs/notifications, and ComfyUI asset lists. It has a name-based cast and positional production scene links; the storyboard is one text specification per scene. Reuse these instead of building parallel engines or job queues.

## Milestones
- [x] CS-01 Enhanced production brief and reusable presets
- [x] CS-02 Versioned unified plan and targeted generation
- [x] CS-03 Script editing, scene operations and history
- [x] CS-04 Multi-shot editor and safe migration
- [x] CS-05 Visual identity bibles
- [x] CS-06 Art direction and style inheritance/locking
- [x] CS-07 Structured animation direction and capability labels
- [x] CS-08 Deterministic asset dependencies and reuse
- [x] CS-09 Resource estimates and budget checks
- [x] CS-10 Validation and version-specific approval
- [x] CS-11 Existing jobs, progress and recovery
- [x] CS-12 Compatibility, targeted/integration verification

Creative Studio plans production. No new ComfyUI workflow, runtime motion/audio rendering, or downstream stage redesign. Manual editing, calculations, saving, review and approval never dispatch AI.

## Milestone evidence
1. **Foundation:** Shared V2 schema extends the saved draft. Bounded server validation, legacy upgrade, preserved brief settings, optional advanced preferences and reusable device presets. One configured AI call returns the comprehensive plan. Verified compatible older replies are upgraded locally and flagged for review; there is no automatic second call.
2. **Story and shots:** Structured beats, script/dialogue, local draft undo/redo, saved-version restore, scene/shot move controls and drag/drop, duplication/removal, shot splitting and computed timings. Targeted narration, scene and shot requests use explicit confirmation. Approval preserves mapped production scene IDs and existing media. Removed planned scenes are hidden, not deleted; an older draft can restore them after reapproval.
3. **Visual consistency:** Character/environment/prop bibles, approved library references, future conditioning metadata, project style and scene/shot overrides. A locked specification must be unlocked and saved before editing; project or individual specification history can be restored without AI.
4. **Production intelligence:** Per-subject timed motion, camera, environmental and audio direction; local capability and budget checks; shot-to-identity/style/asset dependencies and serial Draft estimates. Report marks changed dependencies for review and leaves unrelated approvals/media intact.
5. **Reliability:** Server recomputes structural readiness at approval, checks the exact saved version and advances only after a valid approval. Retry from Jobs is explicitly confirmed and uses the same request and route only if the saved plan is unchanged. Browser refresh and process restart do not resubmit jobs. Creative requests cannot be suspended or resumed mid-inference; supported operations are cancel and a new confirmed retry.
6. **Integration:** `npm run typecheck`, `npm run build`, `npm test` (77 passed), and Chromium desktop/390px end-to-end passed. Covered all five workspaces, manual editing, shot timing, plan gating, artwork/motion preservation, downstream motion/audio and mocked native export queue. No account-backed AI request, ComfyUI generation or paid image call was made.

## Boundaries and limitations
- The four downstream production stages/navigation remain unchanged. Shot direction and style overrides are *pre-production only*: they do not add a shot compositor, a shot-level export path, rigging, dialogue synthesis or reference-conditioned ComfyUI execution. Scene-level playback/export still uses the established renderer. Camera directions beyond Static are flagged where the runtime has no direct match.
- Asset matching uses explicit approved library references, previously adopted assets and existing scene media. It cannot infer visual likeness, automatically bind arbitrary shot references, or regenerate assets. Changes to a linked scene's planned duration mark only that scene's saved motion stale; scene roster/order/timing changes invalidate composition approval, not media or unrelated scene motion. An independently edited composition timeline keeps its own editing order.
- AI-assisted research is an explicit source-suggestion request, not automatic web retrieval. Factual approval always needs reviewed source references and user confirmation, even in Manual mode. Fiction may skip research.
- Estimates are serial Draft estimates, using recent local observations when available and a clearly labeled approximate M1 fallback otherwise. Per-model/quality performance, future storage and memory pressure are not predicted. Unsupported asset requests are not counted as runnable image jobs.
- Confirmed provider routing, schema, failure, limit, cancellation and retry were tested with fixtures. Live Codex, Claude Code and OpenRouter Free schema compatibility, real external account usage, hardware timing and Apple Safari/touch drag were not verified. Touch/keyboard move buttons are available. Browser export regression used a fixture worker; separate native rendering was not rerun because rendering logic was not changed.
- Version history retains 30 recent revisions plus the last approved snapshot; custom brief presets are reusable on the current browser. Vite reports a non-blocking main bundle size advisory.
