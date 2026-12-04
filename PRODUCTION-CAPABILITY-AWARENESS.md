# Production capability awareness: first implementation slice

Source snapshot: structured-action-states at 1d14f65. The original saved draft,
revision 2, was inspected read-only before implementation. The sanitized
regression baseline records 9 missing backgrounds, 5 rig sequences, 4 layered
sequences, 9 camera reports, 7 legacy artwork-workflow reports and 3 speech
warnings. No title, script, private assets or database contents are committed.

- Creative approval and sequence compilation share interval-based background
  coverage. Intentional background cuts are retained.
- Safe background repair needs a unique environment and explicit shot
  background direction. It never rewrites existing backgrounds or motion.
  Saved proposals are version-checked, re-derived on apply, and backed up with
  the SQLite online backup API before writing. Approved plans stay locked.
- The provider schema and prompt exclude unsupported rig and layered methods.
  Invalid frame motion is not silently converted to a static sequence.
- Sequence camera checks reflect the active 2D renderer; tracking, dolly and
  parallax approximations are disclosed. Shot compile refuses identical
  candidate artwork for all states of a multi-state action.
- Read-only dry-run: nine proposed background additions; background and
  sequence blocking findings decrease from 18 to 9; all original motion
  sequences remain byte-for-byte equivalent after JSON serialization.

New sequence plans can explicitly declare intended motion and link it to
typed actions. Approval checks identity, motion type, full interval coverage and
distinct frame-state descriptions. This is plan coverage, not artistic review.
Old drafts stay readable. Manual requirement edits do not request AI.
Legacy pose and expression notes no longer claim a known missing model simply
because a special asset type exists; generation still checks the real local recipe.

Remaining work: fuller
local hardware-backed capability and readiness classifications; plan-level
bounded AI repair; explicit consent for creative changes and selective
invalidation; fresh live-provider and local image verification; real shot
artwork, preview/scrub comparison and native MP4 acceptance. The stair descent
remains unresolved. No live draft or approvals were altered.
