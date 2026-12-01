# Universal Action Progress System
Mandatory from phase 1. Every asynchronous generation, regeneration, research, import, save, correction, preview, inspection, audio, composition, rendering, export, series and asset processing action has visible progress and completion/error feedback. Instant actions need no artificial delay. Inline at action button, asset, scene, step, project and persistent global indicator; expandable queue accessible from all pages.
Determinate: completed units/total (e.g. 1350/1800 frames). Stage-based: actual stage and completed stages. Indeterminate: animated bar and elapsed time when provider gives no percentage. Never fabricate percentages or ETA; explicitly label estimates. Aggregate from real dependency-aware work, avoid double counting. Local events, zero extra AI calls.
States: queued, running, paused, awaiting approval/import, limit reached, completed, failed, cancelled. Show task, scene, provider/model, elapsed, ETA if justified, input/output tokens and image usage if reported, completed components, diagnostic logs. Pause/resume/cancel only where supported; prevent duplicates, targeted retry, restore persisted state on refresh/interruption.
## Requirements
- [ ] PRG-01 Universal reusable progress component
- [ ] PRG-02 Every asynchronous action
- [ ] PRG-03 Inline action-button progress
- [ ] PRG-04 Individual asset progress
- [ ] PRG-05 Individual scene progress
- [ ] PRG-06 Workflow step progress
- [ ] PRG-07 Overall project progress
- [ ] PRG-08 Persistent global indicator
- [ ] PRG-09 Expandable job queue
- [ ] PRG-10 Real-time updates
- [ ] PRG-11 Elapsed time
- [ ] PRG-12 ETA where available
- [ ] PRG-13 Determinate progress
- [ ] PRG-14 Animated indeterminate progress
- [ ] PRG-15 Stage-based progress
- [ ] PRG-16 Provider/model information
- [ ] PRG-17 Token/image consumption
- [ ] PRG-18 Pause/resume/cancel where supported
- [ ] PRG-19 Targeted failed-task retry
- [ ] PRG-20 Persist status across refresh
- [ ] PRG-21 Completion/failure notifications
- [ ] PRG-22 Provider-limit notifications
- [ ] PRG-23 Theme-aware indicators
- [ ] PRG-24 Generation history
- [ ] PRG-25 Expandable diagnostics
- [ ] PRG-26 Prevent duplicate requests
- [ ] PRG-27 Interrupted-job restoration
- [ ] PRG-28 Dependency-aware progress
Acceptance: no long-running feature complete without visible progress, meaningful status, error handling and completion feedback.

PRG-16 extension: include actual execution provider/model/reasoning and process in all AI job events and persistent header; distinguish configured defaults, requested model and reported actual model; local jobs show Local, unavailable metadata shows Unknown. Multiple active jobs expand individually. No additional AI calls for status.
