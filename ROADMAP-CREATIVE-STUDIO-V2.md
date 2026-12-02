# Creative Studio V2
Base: Wanderer main at `1cec33b`. Branch: `feature/creative-studio-v2`. Review into main only; no merge without approval.

## Baseline
Main already has the four-stage project workflow, server workflow gates, editable unified script/scene draft, reviewed sources, manual mode, AI confirmation, three provider adapters, version compare-and-swap, caching, persistent jobs/notifications, and ComfyUI asset lists. It has a name-based cast and positional production scene links; the storyboard is one text specification per scene. Reuse these instead of building parallel engines or job queues.

## Milestones
- [ ] CS-01 Enhanced production brief and reusable presets
- [ ] CS-02 Versioned unified plan and targeted generation
- [ ] CS-03 Script editing, scene operations and history
- [ ] CS-04 Multi-shot editor and safe migration
- [ ] CS-05 Visual identity bibles
- [ ] CS-06 Art direction and style inheritance/locking
- [ ] CS-07 Structured animation direction and capability labels
- [ ] CS-08 Deterministic asset dependencies and reuse
- [ ] CS-09 Resource estimates and budget checks
- [ ] CS-10 Validation and version-specific approval
- [ ] CS-11 Existing jobs, progress and recovery
- [ ] CS-12 Compatibility, targeted/integration verification

Creative Studio plans production. No new ComfyUI workflow, runtime motion/audio rendering, or downstream stage redesign. Manual editing, calculations, saving, review and approval never dispatch AI.
