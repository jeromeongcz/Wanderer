# Phase 1: application foundation and UI

## Available
- Five-step project workspace with a large scene preview, timeline-style scene strip, right-side progress and job queue, and global notifications and AI status. Desktop and phone layouts follow the approved simpler hierarchy. Home, Create Video, Projects, Assets, Series and Settings are accessible; Series is explicitly a later phase.
- Validated project metadata, editable and persistent story notes, one-click scene creation, local safe media import and standard browser playback. SQLite holds project metadata, import state and notification history. Failed replacements keep the previous preview.
- Dark/light/system, stock or custom HEX accents, compact layout, collapsible desktop sidebar, and reduced motion. Semantic success/warning/error colors are separate. Appearance does not alter preview bytes.
- Real transferred/total bytes while receiving a file; stage-based indeterminate progress at save. Scene/file progress, scene preview readiness across the project, visible workflow selection and inline pending indicators. The global queue and bell use live event updates; history survives a reload. Readiness is a count of saved local previews, not an estimate of production completion.
- Local upload cancellation, duplicate-active-import protection, targeted retry with the source file, restart detection of incomplete imports, and cleanup of managed partial files. Incoming files are size-limited and signature-checked. Previous media is not removed by an interrupted import.
- Configurable AI provider, model and reasoning display defaults and clear idle/local labels. These are not connections: no live provider or model discovery, secrets, fallback, or usage reporting. No creative requests are issued.

## Verified
- 5 local API tests: SQLite restart recovery, range/HEAD for preview media, failed replacement and retry isolation, live upload bytes and event updates, duplicate prevention and cancellation, interrupted startup cleanup, and local origin/input validation.
- TypeScript typecheck and Vite production build mapped to the shipped app. Server JavaScript syntax checked.
- Desktop Chromium exercised create, notes saved before leaving, add scene, upload, play and seek the existing Phase 0 B02 MP4, reload, persistent notifications and queue details, theme defaults, and AI header labels. 390px viewport checked for no horizontal page overflow, accessible queue, and step navigation. No new media was generated.
- High-level scope verification only, not a full production/security audit. Firefox, Safari and target Mac execution were not tested.

## Not yet implemented
- AI routing and verification (Phase 2); pipeline real generation, image assets, audio, rendering and final export (later phases).
- A persistent production scheduler, automatic job resume, ETA, provider limits, usage metering, dependency-weighted workflow progress, and multi-stage pipeline recovery. Phase 1 establishes the progress system on the work that exists today, but does not close those broader PRG/AI requirements.
- Never accept or render arbitrary HTML/SVG through the Phase 1 media import. Browser-native media decoding and codec support determine playback, and the import does not transcode.
- Not a shared or remote server. The API binds to loopback, limits origins/hosts on local routes and does not store provider credentials.
