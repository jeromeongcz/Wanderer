# Wanderer

AI Cinematic Video Studio — a separate, video-first project focused on high-quality storytelling, simple production and efficient AI usage.

Create → Creative Studio → Visuals & Animation → Preview & Refine → Export.

Support original short stories and series, magic and superpowers, folklore, mysteries, facts, history, science and custom videos. Prioritize cinematic raster/hybrid artwork, living characters, dialogue, effects and reusable assets. HyperFrames is the proposed composition engine; native rendering must be validated. No mandatory SVG or paid external API. Codex, Claude Code and OpenRouter Free are proposed creative providers through supported integrations.

## Planning documents
- [Roadmap](ROADMAP.md)
- [AI Provider Switcher](AI-PROVIDERS.md)
- [Architecture](ARCHITECTURE.md)
- [Workflow](WORKFLOW.md)
- [UI/UX](UI-UX.md)
- [Universal progress system](PROGRESS-SYSTEM.md)
- [Benchmarks](BENCHMARKS.md)
- [Agent instructions](AGENTS.md)
- [Progress](PROGRESS.md)

## Run the Phase 1 foundation

Requires Node.js 24 or newer. Install and start from this repository:

```sh
npm ci
npm run build
npm run server
```

Open `http://127.0.0.1:4317`. For local UI development run `npm run server -- --dev` and, in another terminal, `npm run dev`, then open `http://127.0.0.1:5173`. Run one server per workspace. Projects, scenes, jobs, notifications, and original preview bytes live in the ignored `workspace/` directory (or `WANDERER_DATA_DIR` if set). Browser appearance and provider display defaults are stored on the current browser.

Create a video project, save Creative Studio notes, add a scene in Visuals & Animation, and import a local JPG, PNG, WebP, MP4 or WebM (up to 128 MB). A supported video plays and seeks without regeneration. Read the [Phase 1 report](docs/PHASE-1.md) for verification and scope.

The prototype is loopback-only. Remote service management and Tailscale are not part of this phase. Wander Studio is independent. Live AI routing, generation, final composition and export are later phases.
