# Architecture
Proposed stack: React/Vite/TypeScript frontend, CSS design tokens, Node.js/TypeScript orchestrator, SQLite project/job metadata, local filesystem assets, server-sent events for progress, Vitest/Playwright tests. Use supported Codex/Claude Code integrations and OpenRouter Free API; no assumption that ChatGPT subscription exposes an image API.
Creative AI → structured scene specification → artwork/character/animation/effects/audio engines → HTML composition → HyperFrames → Chromium/FFmpeg → MP4.
V6 Phase 2 is in progress. New projects are full-frame-only, and saved projects configured for the legacy scene/layer workflow are routed to an archive notice. Legacy-only server routes, state and modules still exist in source and have not been retired. The source baseline is preserved on `backup/legacy-production`; the authorized project-data cleanup could not run because no project workspace is mounted.
Use the existing raster PNG/JPEG/WebP artwork pipeline, sequence planner, shared timing evaluator, preview and native HyperFrames integration. New standard shots may use one opaque complete full-frame background sequence (`fullFrame`) for a Still Shot or ordered complete states for an Animated Shot. `hasBackgroundCoverage`, `sequenceReadiness`, the authoritative asset planner and `compileShots` remain the existing planning/readiness/assembly path. Procedural effects do not count as image coverage. Legacy layered shots retain their separate background requirement and execution path. Preview, scrubbing and export reuse the same sequence/action evaluators. Full-frame prompts inherit relevant shot, identity, reference and continuity information; that mechanism does not guarantee artistic consistency. No competing asset planner, movement registry, animation engine or renderer was introduced.
Scene schema: character/environment asset IDs, duration, action, expression, motion intensity, camera target/preset, effect preset/intensity, dialogue/audio timing, captions. Validate structured output; local engine interprets presets rather than generating large code each scene. Creative direction is open-ended; concrete generation parameters, assets, sequence timing and renderer support remain technically validated. Creative plan approval does not imply artwork, animation or export readiness.
Artwork modes: automatic, dedicated image provider (optional), manual ChatGPT import, procedural, asset-based, hybrid. Pause for missing manual imports. SVG optional import only. Pose sheets are reference/assets, not proof of smooth motion.
Audio candidates Piper/Kokoro and Rhubarb or compatible alternatives; test English/Filipino/Cebuano/Taglish pronunciation and support. FFmpeg mix, duck, normalize, synchronize. Licensed assets only.
Isolate generated HTML/JS from credentials, filesystem and network; validate paths, schemas and inputs. Persist jobs and assets, atomic writes, dependency-aware invalidation, cancellation and recovery. No advanced infrastructure project.
Logical folders: app/client, app/server, app/shared; engines/{creative,artwork,characters,animation,effects,audio,composition,hyperframes,quality}; libraries/{characters,environments,motions,effects,audio,templates}; workspace/{projects,series,assets,cache,exports}; benchmarks, tests, docs. Create modules only when needed.

Provider routing and usage status: see AI-PROVIDERS.md. Do not infer provider availability or usage where the configured integration has not reported it. Local rendering, timing, effects and export do not need a language-model request.

## V5.1 implementation evidence

Implemented on `feature/super-simple`: full-frame coverage through the existing sequence readiness and assembly path; explicit full-frame prompts and references; open-ended creative movement directions; separate creative approval from unverified downstream production; shot summaries with advanced production details collapsed by default. Fixture tests cover full-frame and legacy coverage, timing, missing assets and prompt inheritance. Technical checks do not establish artistic character/environment consistency. Mac project restore, live ComfyUI runs and human artistic acceptance are unavailable/deferred. See `PROGRESS.md` for current test results and remaining work.


### Shot-aware full-frame reference selection (2026-12-07)

Full-frame generation ranks available approved references using derived shot framing and visible identity information, respecting character and environment consistency independently. Explicit inspector selections take precedence. The inspector displays selection/omission reasons and the current single-identity-image workflow limitation; new results retain that decision. This technical selection behavior does not guarantee artistic consistency. See ROADMAP-VISUAL-PRODUCTION-V3.md for remaining structured compiler, opening-frame approval and workflow metadata requirements.

## Rendering Style Library & Visual Selector — 2026-12-07

The authoritative registry is app/shared/rendering-styles.ts (version 1). All six legacy names are preserved and twelve new names are accepted by the existing config validator. It defines stable IDs, categories, local preview assets, concise positive/negative guidance, initial model-family recommendations, prompt-format preference and use cases.

Creative Studio reuses SampleGrid: six featured styles, View all 18, grouped categories, current selection retained when collapsed. Technique, genre, visual theme, quality and checkpoint remain distinct settings. Local SVG previews are original, schematic technique illustrations and are not generated checkpoint examples. They require no runtime AI or external image URLs.

Style guidance is included in creative planning, reference prompt compilation and full-frame prompts. New generation metadata records requested/effective rendering style, registry version, theme, style guidance and requested/actual checkpoint. Explicit checkpoint support checks remain enforced; no model download is introduced. An existing reference with recorded style differing from the explicit current style becomes outdated without deleting its versions. Unknown historical styles remain unknown.

Verification: 48 focused Creative V2/image-generation tests passed; typecheck and production build passed. A focused browser check at 1440×900 and 390×844 verified six featured styles, expansion to 18, selectable cards, local thumbnail decoding and no horizontal overflow. All 18 thumbnail files and server config/style compilation values are covered by regression checks. The build retains its existing bundle advisory.

Limitations: artistic output of new techniques has not been verified with live generation. Schematic thumbnails are not photorealistic model output samples. Comprehensive visual production V2 compiler/metadata and asset lifecycle work remains tracked separately; no automatic artwork regeneration or deletion was performed.

## Visual Production V5 — resolved specifications and occurrence identity

The existing sequence timeline remains authoritative for playback. Full-frame visual states use sequence-scoped persistent occurrence IDs; AI output uses ordered state indices, which the local validator resolves to IDs. Explicit manual edits preserve those IDs. Historical plans remain readable, and old approved positional artwork keys are reusable only when retained snapshots and the current recipe prove compatibility.

The visual-spec resolver applies structured state overrides before compilation. A conservative model-specific formatter runs after checkpoint routing, without changing explicit user prompts. Guided mode selects a primary visible conditioning identity, records other identities as text-only, and requires accepted opening anchors and applicable exact-version assessments. Fast mode preserves legacy behavior. A persisted dispatch revision protects new queued submissions against changed inputs.

Actual ComfyUI capabilities, model conditioning fidelity, exact tokenizer usage, and artistic motion require live evidence; no new animation backend is implied.
