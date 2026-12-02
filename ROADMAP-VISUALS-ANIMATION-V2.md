# Visuals & Animation V2

Repository: Wanderer. The required Creative Studio V2 handoff is [PR #17](https://github.com/jeromeongcz/Wanderer/pull/17). At audit, main is `1cec33b` and does not contain it; the local Visuals working branch uses the verified PR #17 tree. Do not publish a PR to a different base or merge without explicit approval.

## Baseline
Reuse the existing approved creative plan and stable scene mapping, requirement list, SDXL/Animagine ComfyUI queue, targeted cancel/reattach, native heavy-job lock, local procedural artwork, PNG matte, deduplicating library, current motion/audio and HyperFrames pipeline. Baseline requirements were name/scene based; there was no shot composition store or independent visual approval. Existing motion implementation is unchanged until the separate approval gate.

## Visuals on feature/visual-production-v2
- [ ] V-01 Assets Needed and approved-plan handoff
- [ ] V-02 Reusable Asset Library
- [ ] V-03 Advanced ComfyUI generation and capability detection
- [ ] V-04 Non-destructive refinement
- [ ] V-05 Layered Scene Builder
- [ ] V-06 Visual Review and Approval

## Animation on feature/animation-v2 (not started; requires approval)
- [ ] A-01 Motion Editor
- [ ] A-02 Character and Object Animation
- [ ] A-03 Camera and Environmental Effects
- [ ] A-04 Voice and Audio
- [ ] A-05 Scene Preview and Motion Inspection
- [ ] A-06 Animation Review and Approval

## Shared
- [ ] VA-01 Shared Scene and Shot Management
- [ ] VA-02 Dependency-aware production
- [ ] VA-03 Jobs, progress and notifications
- [ ] VA-04 Non-destructive versioning
- [ ] VA-05 Local-first performance
- [ ] VA-06 AI token optimization
- [ ] VA-07 UX and accessibility
- [ ] VA-08 Compatibility and real visual verification

Stop after Visuals review; do not start Animation V2 before approval.
