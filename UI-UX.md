# Simplified UI/UX
Use approved simple visual direction: video-first workspace, not technical animation dashboard. Navigation Home, Create Video, Projects, Assets, Series, Settings. Five-step stepper; large preview; scene cards/timeline; simple controls and collapsible advanced settings. Global notifications and job queue visible across pages. Responsive layout.
## Universal appearance
Default violet (#9560f5). Dark/light/system, ocean blue, emerald, crimson, amber gold, rose, cyan, monochrome, custom picker and HEX input. Central CSS design tokens; instant persistent changes across buttons, stepper, progress, notifications, editor; compact/comfortable layout, collapsible sidebar, reduced motion, restore defaults. Semantic success/warning/error colors remain; theme never changes rendered artwork.
## Notifications
Completion/failure, approval required, budget/provider limits, export ready. Unread count, expandable details, link to affected task. Persistent global progress, inline action progress, scene/asset progress, queue controls. See PROGRESS-SYSTEM.md.
## Settings
AI Switcher per process, supported provider/model/reasoning, capability detection, artwork source, budgets, language/voice, appearance. No silent provider fallback. Show usage only when available.

## Global AI header
Persistent indicator near theme switcher and notifications: active provider, model, reasoning, current process, status and progress. Idle shows configured default labeled Idle; multiple jobs show count and expandable per-job details. Click to open AI Switcher or job details. Settings → AI Providers contains global defaults, per-process overrides, capability-aware model/reasoning controls, connection tests and free-only OpenRouter catalog. See AI-PROVIDERS.md.
