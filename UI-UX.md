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

## Rendering Style Library & Visual Selector — 2026-12-07

The authoritative registry is app/shared/rendering-styles.ts (version 1). All six legacy names are preserved and twelve new names are accepted by the existing config validator. It defines stable IDs, categories, local preview assets, concise positive/negative guidance, initial model-family recommendations, prompt-format preference and use cases.

Creative Studio reuses SampleGrid: six featured styles, View all 18, grouped categories, current selection retained when collapsed. Technique, genre, visual theme, quality and checkpoint remain distinct settings. Local SVG previews are original, schematic technique illustrations and are not generated checkpoint examples. They require no runtime AI or external image URLs.

Style guidance is included in creative planning, reference prompt compilation and full-frame prompts. New generation metadata records requested/effective rendering style, registry version, theme, style guidance and requested/actual checkpoint. Explicit checkpoint support checks remain enforced; no model download is introduced. An existing reference with recorded style differing from the explicit current style becomes outdated without deleting its versions. Unknown historical styles remain unknown.

Verification: 48 focused Creative V2/image-generation tests passed; typecheck and production build passed. A focused browser check at 1440×900 and 390×844 verified six featured styles, expansion to 18, selectable cards, local thumbnail decoding and no horizontal overflow. All 18 thumbnail files and server config/style compilation values are covered by regression checks. The build retains its existing bundle advisory.

Limitations: artistic output of new techniques has not been verified with live generation. Schematic thumbnails are not photorealistic model output samples. Comprehensive visual production V2 compiler/metadata and asset lifecycle work remains tracked separately; no automatic artwork regeneration or deletion was performed.

## Visual Production V5 — production review controls

Keep the existing four stages and responsive workspaces. Creative Studio edits visual-state occurrences individually, including timed repeated appearances, without losing their identifiers. Per-state overrides cover composition, visibility, framing, lighting, atmosphere, camera direction, perspective and continuity. The preflight panel exposes scoped problems, local capability checks, resource records and image budget. Inspect artwork requirements through the affected frame rather than a nonexistent image.

Scene Assets distinguishes technical approval, visual acceptance, correction and outdated status. Filters wrap on narrow screens, and all thumbnails continue to open the exact saved artwork. Existing job progress and notifications remain in place. Actual mobile regression results must be recorded before sign-off.

## Control system — Creative Studio and Visuals (2026-12-08)

Both stages use the same defaults, at the end of app/client/studio.css:

- Radius: controls 10px, cards 12px, sections 14px. Control height 38px; small 32px (pill filters, text buttons).
- Buttons, inputs and selects use 13px text however deeply they are nested.
- Workspace tabs (Creative Studio tabs and the four Visuals workspaces): one tray with a filled selected tab. Section tabs and status filters: small pills.
- Disclosures: boxed row with a chevron on the right.
- On/off settings: switches, which remain real checkboxes. Other checkboxes sit on one line with their label.
- Fieldsets have no browser border or padding unless a component adds one. Only the planner's direct children are inset.

New controls should rely on these defaults rather than add their own sizes.

## Reference inspection and text on artwork (2026-12-08)

- Reference generation always opens **Check reference prompts** first: the exact prompts, seed, model, size and sampling, editable for that one generation. "Confirm generation" is unavailable after an edit until the inspection is updated.
- Saved versions of a complete shot offer **Add text** / **Edit text**. The dialog shows the wording the plan requires, a live picture with draggable boxes, and number fields for the same positions so it works without dragging. Saving shows progress and creates a new, unapproved version.
- Both dialogs fit a 390px screen and scroll vertically.
- **Regenerate All References (n)** sits below "Generate All Required References" and counts every required reference in the selection. It opens the same prompt check and keeps current approvals.

## Project card menu (2026-12-08)

On Projects, each card has a three-dot menu with **Edit** (name, content type, aspect ratio; the last two are locked while the plan is approved) and **Delete** (same confirmation as before).

## Keep or lengthen (2026-12-08)

When shots have more speech than time, Speech & Timing and the rebalance popup offer **Keep** the current length (approve with warnings) or **Lengthen** the video so every shot fits. Lengthening changes no words, uses no AI, keeps scene plans, and asks for the script to be approved again.

Each applied timing change or plan restore adds a notification saying what changed and that no AI was used. Previews add none.

## AI calls
Every button that sends something to an AI provider shows the sparkle mark (`AiMark`) and asks for confirmation before sending. Local image generation and local repairs do not carry it.
