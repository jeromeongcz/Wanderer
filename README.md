# Wanderer

AI Cinematic Video Studio — a separate, video-first project focused on high-quality storytelling, simple production and efficient AI usage.

Create → Creative Studio → Visuals & Animation → Compose & Refine → Export.

Support original short stories and series, magic and superpowers, folklore, mysteries, facts, history, science and custom videos. Prioritize cinematic raster/hybrid artwork, living characters, dialogue, effects and reusable assets. HyperFrames is the proposed composition engine; native rendering must be validated. No mandatory SVG or paid external API. Codex, Claude Code and OpenRouter Free are proposed creative providers through supported integrations.

## Planning documents
- [Roadmap](ROADMAP.md)
- [Creative Studio V2](ROADMAP-CREATIVE-STUDIO-V2.md)
- [AI Provider Switcher](AI-PROVIDERS.md)
- [Architecture](ARCHITECTURE.md)
- [Workflow](WORKFLOW.md)
- [UI/UX](UI-UX.md)
- [Universal progress system](PROGRESS-SYSTEM.md)
- [Benchmarks](BENCHMARKS.md)
- [Agent instructions](AGENTS.md)
- [Progress](PROGRESS.md)

## Run the local studio

Requires Node.js 24 or newer. Install and start from this repository:

```sh
npm ci
npm run build
npm run server
```

Open `http://127.0.0.1:4317`. For local UI development run `npm run server -- --dev` and, in another terminal, `npm run dev`, then open `http://127.0.0.1:5173`. Run one server per workspace. Projects, scenes, jobs, notifications, and original preview bytes live in the ignored `workspace/` directory (or `WANDERER_DATA_DIR` if set). Browser appearance and provider display defaults are stored on the current browser.

Create a video project, save Creative Studio notes, add a scene in Visuals & Animation, and import a local JPG, PNG, WebP, MP4 or WebM (up to 128 MB). A supported video plays and seeks without regeneration. You can also use local raster plates, the approved asset library, scene motion and sound, the timeline, and native MP4 export.

The prototype is loopback-only. Remote service management and Tailscale are not part of this phase. Wander Studio is independent. Native MP4 needs FFmpeg/FFprobe and working Chromium (set `HYPERFRAMES_BROWSER_PATH` if needed). English local voice is optional and uses Flite SLT; importing your own finished voice needs no TTS engine. AI planning is optional and never required for these local paths.

## Verified benchmarks and rollout

- [Phase 10 benchmark and acceptance report](docs/PHASE-10.md)
- [Native B01–B04 benchmark source and report](benchmarks/phase0)
- [Provider configuration and pending authenticated checks](docs/PHASE-2.md)
- [Phase status](PROGRESS.md)

The final feature branch includes the preceding app phases and the exact original Phase 0 benchmark fixtures. Running benchmarks only calls local tooling. No developer or personal credentials are included.
