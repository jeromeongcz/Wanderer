# Phase 8: production management

- The existing global Jobs panel combines local assets, creative runs and native exports and lets you filter activity by state. Local exports have a durable queue and exactly one rendering worker. Additional exports wait, with their original project, scene, media and export preferences frozen.
- Within Jobs, pause an export that has not started, resume a paused export, cycle its priority from 0 to 3, or cancel. High priority is selected first, then oldest request. Running native capture can cancel, not pause mid-frame. Local imports and provider calls keep their documented controls.
- An interrupted or failed export can retry just that saved snapshot. Successful artifacts and other jobs are not cleared or rendered again. Identical active exports are declined, and identical verified completed exports are reused.
- After server restart, previously queued exports are paused and a previously active render is interrupted. It takes an explicit resume or retry. Creative provider usage locks continue to require explicit release, and no inference automatically starts.
- Actual frame counts, dispatch stages, notifications, and previous diagnostic details persist. No estimated ETA or simulated percentages.

26 tests, TypeScript, build and desktop/390px Chromium checks passed, including pause/resume, priority ordering, cancellation, exact targeted retry and restart behavior with a controlled runner. The native video path was already verified by the Phase 6 and 7 real playable samples. True mid-render checkpoint resume, provider-specific pause and dependency-weighted estimates are not claimed.
