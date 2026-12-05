# Four-step production workflow
Creative Studio → Visuals & Animation → Compose and Refine → Export & Publish. The stepper shows exactly these four steps. Internal tabs are separate from the stepper and keep their unsaved state while you switch between them.

## V6 target and current transition

V6 targets full-frame-only production for new projects and retires legacy production selectors/editors after the shared shot path is verified. Until Phase 2 is implemented, the legacy scene workflow remains selectable in the current app; this paragraph describes the target, not current behavior.

## Create Video
Create Video opens Creative Studio with an unsaved draft, using the default **16:9** aspect ratio and **Original short story** content type. Confirm **Generate Creative Plan** to save the project and start generation. Edit those choices in the brief. The optional **Project title** is above Concept. A blank title follows the creative plan until you save a custom title. **Use plan title** restores automatic naming. **Story and production notes** sit in the second column on wider screens.
Modes (Workflow mode in the brief): Automatic, Guided (approval gates), Manual. Genres, styles, language (English/Filipino/Cebuano/Taglish), quality, length and dialogue/caption toggles live in the Creative Studio brief.

## V5.1 shot production model

New projects default to the simplified sequence-production path. A Still Shot is a complete opaque illustration represented by one full-frame static background sequence and held across the shot. An Animated Shot uses complete images for its scheduled visual states. New manually added scenes and shots start with a complete still-image requirement. The legacy scene workflow remains selectable; existing projects retain their saved format and are not migrated. Existing layered shots continue to use their background and foreground/subject sequences. Full-frame use does not prove visual consistency: approved references and inherited continuity instructions are technical mechanisms, while artistic consistency remains unverified absent human review. Creative approval is distinct from image-generation, animation and export readiness.

## 1 Creative Studio
One confirmed **Generate Creative Plan** request returns a versioned script, storyboard, art direction, identities, per-shot movement, audio and asset instructions. The plan is editable without AI. Targeted AI refinement uses only the selected narration, scene, shot or visual specification.
- **Research & Ideas**: production brief, reusable presets, saved concept, optional AI source suggestions and manually checked references.
- **Script Writing**: story progression, scene narration and dialogue, speech timing estimates, scene operations, undo/redo and saved plan history.
- **Scene & Shot Planning**: scene-level specifications and editable shot lists, cumulative timing, composition, cast and props, camera/effects/audio, motion and asset requirements. Legacy single-shot scenes are represented as an existing Main shot.
- **Visual Identity**: character, environment and prop bibles, project art direction, references, locks and targeted historical restore. Scene and shot overrides inherit unchanged style properties.
- **Review & Approval**: production readiness, asset dependencies, local resource estimates and version-specific approval. **Approve & Continue to Visuals** is server-gated.
Output: approved pre-production instructions. The existing downstream renderer is scene-based and does not execute V2 shot directions automatically. See the [V2 roadmap and evidence](ROADMAP-CREATIVE-STUDIO-V2.md).

## 2 Visuals & Animation
The current app retains the existing Visuals and Animation production areas and advanced controls to preserve compatibility. The default shot-level Creative Studio summary presents Still/Animated/Existing production classification and movement direction, with sequence/action details under Advanced Production Details. This is a partial simplification; the four-workspace consolidation described in the roadmap is not yet complete. Scene navigator and current production controls include:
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
