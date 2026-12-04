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

Scoped creative repairs use one provider call per explicit confirmation. A draft
can request another proposal after the prior job finishes, subject to provider
limits. A new request replaces the prior unapplied proposal but keeps Jobs history.
Review never calls the provider. The provider cannot replace unselected
shots, rewrite authored action timing, silently downgrade to a static still, or
apply its own proposal. Applying an accepted result requires the same plan
revision and a consistent backup. Failed, interrupted or incomplete requests
never automatically retry, and repair jobs cannot be retried from the general
Jobs queue. Remaining requirements stay open in Review & Approval.

Remaining work: richer capability discovery in planning; live-provider and
local pose-art verification; real stair artwork, preview/scrub comparison and
native MP4 acceptance. The stair descent
remains unresolved. No live draft or approvals were altered.


## Technical stair acceptance fixture

`tests/browser-action-render.mjs` imports a locally authored 3-pose character
fixture and a staircase plate into an isolated 9:16 project. The test checks
the image sequence in Wanderer’s browser at 0, 0.5, 1, 1.5, 2 and 2.5 seconds,
then compares the same foot-contact marker in the actual native 720×1280
HyperFrames H.264 output (90 frames, 30 fps). Placement tolerance is 2% of
frame dimensions. The renderer stages action-only frames as well as base
frames and transitions, so native export no longer drops the action artwork.
Pose anchors optionally use the source contact pixel and the destination tread
position without changing the approved artwork’s generation fingerprint.

Read-only replay of the current project’s revision 2 found nine background
proposals. One proposed staircase frame action preserved the authored braced,
passing and settled visual states and the three-second shot. It passed
planning coverage in memory; eight other sequence blockers remain after this
hypothetical change. The live draft is unchanged. The technical fixture is
not Mara’s final shot. ComfyUI was reachable on the Mac, but reported no
ControlNet models or OpenPose preprocessor. There are no saved Mara references
or prepared staircase frames in that project. Cinematic visual acceptance and
live image-generation consistency remain unverified.
