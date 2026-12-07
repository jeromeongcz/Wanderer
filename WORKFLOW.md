# Four-step production workflow
Creative Studio → Visuals & Animation → Compose and Refine → Export & Publish. The stepper shows exactly these four steps. Internal tabs are separate from the stepper and keep their unsaved state while you switch between them.

## V6 target and current transition

V6 Phase 2 is in progress. Create Video no longer exposes a legacy production selector and always starts full-frame shot production, even if old browser settings are present. Saved projects configured for the retired scene/layer workflow now open an archive notice rather than its editor. Legacy-only server and data paths have not yet been removed; see the phase status in `ROADMAP-PRODUCTION-SIMPLIFICATION.md`.

## Create Video
Create Video opens Creative Studio with an unsaved draft, using the default **16:9** aspect ratio and **Original short story** content type. Confirm **Generate Creative Plan** to save the project and start generation. Edit those choices in the brief. The optional **Project title** is above Concept. A blank title follows the creative plan until you save a custom title. **Use plan title** restores automatic naming. **Story and production notes** sit in the second column on wider screens.
Modes (Workflow mode in the brief): Automatic, Guided (approval gates), Manual. Genres, styles, language (English/Filipino/Cebuano/Taglish), quality, length and dialogue/caption toggles live in the Creative Studio brief.

## V5.1 shot production model

New projects use the full-frame sequence-production path. A Still Shot is a complete opaque illustration held across the shot. An Animated Shot uses complete images for its scheduled visual states. New manually added scenes and shots start with a complete still-image requirement. Saved legacy scene/layer projects are currently archived from editing in this app and have not been migrated or cleaned up. Full-frame use does not prove visual consistency: approved references and inherited continuity instructions are technical mechanisms, while artistic consistency remains unverified absent human review. Creative approval is distinct from image-generation, animation and export readiness.

## 1 Creative Studio
One confirmed **Generate Creative Plan** request returns a versioned script, storyboard, art direction, identities, per-shot movement, audio and asset instructions. The plan is editable without AI. Targeted AI refinement uses only the selected narration, scene, shot or visual specification.
- **Research & Ideas**: production brief, reusable presets, saved concept, optional AI source suggestions and manually checked references.
- **Script Writing**: story progression, scene narration and dialogue, speech timing estimates, scene operations, undo/redo and saved plan history.
- **Scene & Shot Planning**: scene-level specifications and editable shot lists, cumulative timing, composition, cast and props, camera/effects/audio, motion and asset requirements. Legacy single-shot scenes are represented as an existing Main shot.
- **Visual Identity**: character, environment and prop bibles, project art direction, references, locks and targeted historical restore. Scene and shot overrides inherit unchanged style properties.
- **Review & Approval**: production readiness, asset dependencies, local resource estimates and version-specific approval. **Approve & Continue to Visuals** is server-gated.
Output: approved creative plan and shot production instructions. Full-frame sequence generation, readiness, timing, preview and native rendering use the existing sequence production path. See the [V2 roadmap and evidence](ROADMAP-CREATIVE-STUDIO-V2.md) and V6 roadmap.

## 2 Visuals & Animation
The active full-frame workspace is organized around References, Artwork, Animation and Scene Preview, with sequence/action details available as advanced production controls. The old scene-picture editor, layer Motion Editor, scene timeline and related client components have been removed. Legacy server handlers and stored formats remain under dependency review; old-format saved projects are archived from editing.
- **References**: character, environment and object identities, approved guides and reusable artwork.
- **Artwork**: complete still illustrations and ordered full-frame states organized by scene and shot; missing-image generation, approval, targeted replacement and version history.
- **Animation**: shared sequence preview, timing, state ordering, camera controls, procedural effects, and audio preparation.
- **Scene Preview**: assembled scene playback and shot readiness with direct links back to the selected shot or state.

Do not label camera-only motion or parallax full character animation. Local presets are preferred over AI requests. HyperFrames composition and rendering are reused as built.

## 3 Compose and Refine
Composition uses the approved shot order, sequence preview and existing HyperFrames preparation. Technical readiness checks saved timing, assets, narration, captions and render freshness; they do not rate visual consistency, character continuity or story quality. The old scene-based multitrack editor is not mounted for active projects. Never regenerate unaffected assets.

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


### Shot-aware full-frame reference selection (2026-12-07)

Full-frame generation ranks available approved references using derived shot framing and visible identity information, respecting character and environment consistency independently. Explicit inspector selections take precedence. The inspector displays selection/omission reasons and the current single-identity-image workflow limitation; new results retain that decision. This technical selection behavior does not guarantee artistic consistency. See ROADMAP-VISUAL-PRODUCTION-V3.md for remaining structured compiler, opening-frame approval and workflow metadata requirements.

## Rendering Style Library & Visual Selector — 2026-12-07

The authoritative registry is app/shared/rendering-styles.ts (version 1). All six legacy names are preserved and twelve new names are accepted by the existing config validator. It defines stable IDs, categories, local preview assets, concise positive/negative guidance, initial model-family recommendations, prompt-format preference and use cases.

Creative Studio reuses SampleGrid: six featured styles, View all 18, grouped categories, current selection retained when collapsed. Technique, genre, visual theme, quality and checkpoint remain distinct settings. Local SVG previews are original, schematic technique illustrations and are not generated checkpoint examples. They require no runtime AI or external image URLs.

Style guidance is included in creative planning, reference prompt compilation and full-frame prompts. New generation metadata records requested/effective rendering style, registry version, theme, style guidance and requested/actual checkpoint. Explicit checkpoint support checks remain enforced; no model download is introduced. An existing reference with recorded style differing from the explicit current style becomes outdated without deleting its versions. Unknown historical styles remain unknown.

Verification: 48 focused Creative V2/image-generation tests passed; typecheck and production build passed. A focused browser check at 1440×900 and 390×844 verified six featured styles, expansion to 18, selectable cards, local thumbnail decoding and no horizontal overflow. All 18 thumbnail files and server config/style compilation values are covered by regression checks. The build retains its existing bundle advisory.

Limitations: artistic output of new techniques has not been verified with live generation. Schematic thumbnails are not photorealistic model output samples. Comprehensive visual production V2 compiler/metadata and asset lifecycle work remains tracked separately; no automatic artwork regeneration or deletion was performed.

## Visual Production V5 — normal production flow

Approve creative intent in Creative Studio, then inspect the Visuals & Animation preflight. Check local capabilities on demand; this does not generate artwork. Resolve the required primary reference, inspect the resolved specification and effective recipe, generate the opening artwork, prepare/review/approve it, and generate dependent states in guided mode. Fast mode remains available for rapid drafts.

In Scene Assets, use visual-review, correction and outdated filters separately from technical approval. Keep old versions and regenerate only the selected affected state. Compare the approved artwork through preview, scrubbing and native HyperFrames export. A successful render is not proof of the intended physical action.
