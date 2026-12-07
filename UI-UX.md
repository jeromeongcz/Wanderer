# Simplified UI/UX
V6 target: full-frame-only project creation and shot-focused artwork/animation, with legacy layer controls removed from the active app after Phase 2. Current V5.1 controls remain in the source until that retirement phase is implemented.

Use approved simple visual direction: video-first workspace, not technical animation dashboard. Navigation Home, Create Video, Projects, Assets, Series, Settings. Create Video opens an unsaved full-frame shot draft in Creative Studio; production mode is not selectable. Confirming Generate Creative Plan saves the project and starts generation. The optional title sits above Concept, with story and production notes alongside on wide screens. The project stepper has exactly four steps: Creative Studio → Visuals & Animation → Compose and Refine → Export & Publish. Creative Studio retains Research & Ideas, Script Writing, Scene & Shot Planning, Visual Identity and Review & Approval. The active Visuals & Animation path is shot-first: References, Artwork, Animation and Scene Preview. Legacy scene/layer projects display an archive notice instead of legacy editing controls. Large preview; scene strip; simple controls and collapsible advanced settings. Global notifications and job queue visible across pages. Responsive layout.

## V5.1 production simplification status

Creative Studio shot cards now summarize whether the shot uses a Still Shot, Animated Shot or existing production representation; they surface full-frame image count, cast, environment, objects, movement, light/atmosphere and sound. Required movement is shown directly. Sequence plans, actions, visual states, style overrides and shot-specific asset controls are grouped under collapsed **Advanced Production Details**. The Visuals & Animation page now has References, Artwork, Animation and Scene Preview as its four primary workspaces. Secondary artwork preparation, history and approval controls sit inside a collapsed tools disclosure; advanced action and sequence tools remain reachable.
## Stepper
The active step is highlighted. A step shows a check only when it is actually complete (plan approved; every scene has media; timeline assembled; full render finished). Any step can be opened at any time and work is kept. On mobile the four steps stay on one row with wrapped labels; tab bars wrap. No horizontal scrolling at 375px (checked).
## Universal appearance
Default violet (#9560f5). Dark/light/system, ocean blue, emerald, crimson, amber gold, rose, cyan, monochrome, custom picker and HEX input. Central CSS design tokens; instant persistent changes across buttons, stepper, progress, notifications, editor; compact/comfortable layout, collapsible sidebar, reduced motion, restore defaults. Semantic success/warning/error colors remain; theme never changes rendered artwork.
## Notifications
Completion/failure, approval required, budget/provider limits, export ready. Unread count, expandable details, link to affected task. Persistent global progress, inline action progress, scene/asset progress, queue controls. See PROGRESS-SYSTEM.md.
## Settings
AI Switcher per process, supported provider/model/reasoning, capability detection, artwork source, budgets, language/voice, appearance. No silent provider fallback. Show usage only when available.

## Global AI header
Header order: Local workspace indicator, Jobs, AI status chip, appearance, notifications. Jobs stays beside Local. Jobs and Notifications open as dropdown panels under the header (outside click or Escape closes); no browser alert/confirm dialogs. Persistent indicator near theme switcher and notifications: active provider, model, reasoning, current process, status and progress. Idle shows configured default labeled Idle; multiple jobs show count and expandable per-job details. Click to open AI Switcher or job details. Settings → AI Providers contains global defaults, per-process overrides, capability-aware model/reasoning controls, connection tests and free-only OpenRouter catalog. See AI-PROVIDERS.md.


### Shot-aware full-frame reference selection (2026-12-07)

Full-frame generation ranks available approved references using derived shot framing and visible identity information, respecting character and environment consistency independently. Explicit inspector selections take precedence. The inspector displays selection/omission reasons and the current single-identity-image workflow limitation; new results retain that decision. This technical selection behavior does not guarantee artistic consistency. See ROADMAP-VISUAL-PRODUCTION-V3.md for remaining structured compiler, opening-frame approval and workflow metadata requirements.
