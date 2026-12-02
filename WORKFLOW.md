# Four-step production workflow
Creative Studio → Visuals & Animation → Compose and Refine → Export & Publish. The stepper shows exactly these four steps. Internal tabs are separate from the stepper and keep their unsaved state while you switch between them.

## Create Video (outside the stepper)
A separate project initialization screen: **Project title** (optional), **Aspect ratio** and **Create project**, then the illustrated content-type cards (original short story, original series, facts/discoveries, mysteries, folklore, history/documentary, science/education, custom). A blank title becomes “Untitled video” and is named from the creative plan once a plan exists; typing a title keeps it (“Use plan title” switches back). Creating a project opens Creative Studio.
Modes (Workflow mode in the brief): Automatic, Guided (approval gates), Manual. Genres, styles, language (English/Filipino/Cebuano/Taglish), quality, length and dialogue/caption toggles live in the Creative Studio brief.

## 1 Creative Studio
Research, brainstorm, plan and decide what to make. One unified creative-plan request (one provider call) returns script, storyboard and scene specifications; sections are never regenerated one request at a time unless the user explicitly refines a scene.
- **Research & Ideas**: production brief (genre, style, length, language, quality, mode, budget), story notes/ideas, research sources with a manual “I checked this source” gate (required for factual videos).
- **Script Writing**: the unified *Generate plan* card (route and limits shown), plan title, logline/hook, story arc, per-scene story beat and narration; manual drafts and manual editing.
- **Scene Planning**: scene selector; camera/shot, art direction and visual style, animation/motion, transition, audio direction, seconds, environment; advanced structured draft (characters, environments, dialogue, reorder); *Refine just this scene* sends only that scene.
- **Review & Approval**: the whole plan, per-scene shortcuts back to Script/Scene Planning, factual-claims confirmation, **Approve plan** / unlock. Approval is required before scenes appear in Visuals & Animation.
Output: approved plan, script, storyboard and scene specifications.

## 2 Visuals & Animation
Scene navigator, large preview, then six internal workspaces (same scene selection throughout):
- **Generate Visuals**: local raster, ChatGPT/manual import, procedural and asset-based artwork; library reuse and layers; approval, replacement and selective regeneration.
- **Motion Editor**: canvas with drag-to-position subjects, play/pause/scrub, per-subject action, position, size, intensity, speed, **entrance and exit per subject**, camera preset, add/duplicate/remove track, **undo/redo**, save draft and approve.
- **Character Animation**: states exactly what is real (rig actions, per-subject entrance/exit, prototype talking mouth) and what is not (facial expressions, blinking, head/body/hair/clothing motion, non-English lip sync).
- **Camera & Effects**: effect preset (None, Fog, Embers, Rain, Runes, Snow) with color, intensity, speed, scale, position, start and duration. Camera moves are set in the Motion Editor.
- **Voice & Audio**: narration, ambience, sound effect, voice offset, gains, ducking, captions; local English voice or imported recordings.
- **Scene Preview & Approval**: per-scene readiness from saved data (artwork, approved *current* motion, audio optional), shortcuts to correct a scene.
Do not label camera-only motion or parallax full character animation. Local presets are preferred over AI requests. HyperFrames composition and rendering are reused as built.

## 3 Compose and Refine
Composition overview (proportional timeline strip, total length) and a **local quality review**: media present, motion approved, duration vs plan, pacing, caption timing, narration coverage, render freshness. These are technical checks on saved data and do not rate visual consistency, character continuity or story quality. The existing timeline editor provides drag/drop reorder, move earlier/later, trim, scene length, duplicate, remove, undo/redo, versions and restore, and returns to Visuals & Animation or Creative Studio for scene-level changes. Never regenerate unaffected assets.

## 4 Export & Publish
- **Final render**: 720p/1080p, 24/30 fps, quality (draft/cinematic/high), captions (embed/separate SRT/off), scene cuts, whole project or one scene; native HyperFrames pipeline, real progress, cancel/retry/queue in Jobs, playable result with duration, resolution, fps, audio and file size, technical output checks, MP4 and SRT download. No AI call.
- **Publishing kit** (stored per project, versioned): title, description, hashtags, thumbnail (a project image), SRT/MP4 links, and YouTube/TikTok/Facebook/Instagram text with each platform’s length limit shown. *Fill from plan* and *Build from description and hashtags* are deterministic and local. Nothing is posted to any platform; direct publishing would need a supported, authenticated integration and explicit authorization, and none exists. AI generation of metadata is not built; the “Publishing metadata” AI route can be configured in Settings.

## Series
Series Bible: characters/relationships/appearance, powers/limitations/progression, magic rules/consequences, geography/history/cultures, factions, creatures, artifacts, chronology, season/character arcs, unresolved conflicts, visual identity and voices/themes. Retrieve relevant context, detect conflicts, update canon after approval, reuse assets across episodes.

## AI routing
Resolve provider/model/reasoning per actual AI process using global defaults and overrides; unified creative plan remains one call unless explicitly split. Local rendering, effects, TTS and deterministic corrections do not invoke AI. See AI-PROVIDERS.md.

## Project migration (versioned, idempotent)
Schema version 2 (`PRAGMA user_version`) converts the stored step of every existing project once: old Create (0) and Creative Studio (1) → **0** Creative Studio; old Visuals & Animation (2) → **1**; old Compose & Refine (3) → **2**; old Export (4) → **3**. Titles, notes, plans, artwork, motion, audio, timelines, jobs and exports are untouched. Existing project titles are marked as customised so a later plan cannot rename them. Opening a migrated database again does nothing (tested).

## Implementation status
| Area | Existing and reused | New in this change | Pending |
|---|---|---|---|
| Stepper/navigation | stored per-project step | four steps, real completion marks (approved plan, every scene has media, assembled timeline, finished full render), free backward navigation, mobile layout | per-step approval gates enforced by the server in Guided mode |
| Creative Studio | unified plan, brief, sources, scene refinement, approval | four internal tabs, script/scene editing split | separate AI brainstorming suggestions; richer fictional vs factual workflows |
| Visuals & Animation | artwork, motion editor, effects, sound | six workspaces, undo/redo and duplicate in motion editor, character-capability panel, scene readiness | keyframes, drag-and-drop clips, rotation/opacity controls, easing, show/hide per animation, facial/body/hair animation |
| Compose and Refine | timeline editor, versions, undo/redo | timeline strip, local quality review | multitrack video/audio/caption/overlay tracks, split clips, transitions per cut, timeline zoom, audio mixing at composition level, natural-language edits |
| Export & Publish | local export, queue, SRT, quality checks | file size, publishing kit | AI metadata, thumbnail rendering, platform publishing integrations |
| Progress/AI | global progress, jobs, notifications, AI switcher | “Publishing metadata” process route | live provider verification (not authorized) |
