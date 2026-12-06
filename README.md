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
npm run start
```

`npm run start` rebuilds the app, restarts this checkout's running server if needed, and opens `http://127.0.0.1:4317` in the browser. Leave the terminal open while using Wanderer; press Ctrl+C to stop it. When the older `Wanderer-super-simple` service owns the port and shared workspace, the launcher stops that verified service first. Other unknown servers are left running and reported. In this multi-checkout layout, the launcher uses the existing `Wanderer/workspace` data folder by default; set `WANDERER_DATA_DIR` to choose another folder. For local UI development run `npm run server -- --dev` and, in another terminal, `npm run dev`, then open `http://127.0.0.1:5173`. Run one server per workspace. Projects, scenes, jobs, notifications, and original preview bytes live in the ignored workspace directory. Browser appearance and provider display defaults are stored on the current browser.

Create a video project, save Creative Studio notes, add a scene in Visuals & Animation, and import a local JPG, PNG, WebP, MP4 or WebM (up to 128 MB). A supported video plays and seeks without regeneration. You can also use local raster plates, the approved asset library, scene motion and sound, the timeline, and native MP4 export.

The prototype is loopback-only. Remote service management and Tailscale are not part of this phase. Wander Studio is independent. Native MP4 needs FFmpeg/FFprobe and working Chromium (set `HYPERFRAMES_BROWSER_PATH` if needed). English local voice is optional and uses Flite SLT; importing your own finished voice needs no TTS engine. AI planning is optional and never required for these local paths.

## Verified benchmarks and rollout

- [Phase 10 benchmark and acceptance report](docs/PHASE-10.md)
- [Native B01–B04 benchmark source and report](benchmarks/phase0)
- [Provider configuration and pending authenticated checks](docs/PHASE-2.md)
- [Phase status](PROGRESS.md)

The final feature branch includes the preceding app phases and the exact original Phase 0 benchmark fixtures. Running benchmarks only calls local tooling. No developer or personal credentials are included.

### Private remote access with Tailscale

Wanderer listens on `127.0.0.1` only. By default it accepts localhost requests and has no enabled remote hostname. If you want to access it from another device on your tailnet:

1. Copy `.env.example` to `.env` in the repository root. Set `WANDERER_PORT=4317`, `WANDERER_ALLOWED_HOSTS=studio.example-tailnet.ts.net` and `WANDERER_ALLOWED_ORIGINS=https://studio.example-tailnet.ts.net`. Replace the placeholders with the exact hostname shown by Tailscale Serve. Do not include a path, trailing slash or wildcard. Multiple host/origin pairs can be separated by commas.
2. Build the app with `npm run build`, then start or restart `npm run server`. The server reads the root `.env` at startup even when launched directly with Node; existing process environment values take precedence. Keep `.env` private and out of Git.
3. On the Wanderer computer, use [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve): `tailscale serve --bg http://127.0.0.1:4317`. Use the matching port if you changed it. Check `tailscale serve status`, then open the printed HTTPS URL from an allowed device on the tailnet. Serve can keep its proxy running in the background, but Wanderer must also be running.
4. Restrict Serve access with your tailnet policy to devices and people you trust with your entire Wanderer workspace. Wanderer does not add an application login in this mode. Do **not** use Tailscale Funnel, a public proxy, or router port forwarding.

Remote write requests must use the same configured HTTPS origin and the usual Wanderer request marker. This is not cross-origin API access: open the app at its configured HTTPS URL, not from a different site. Use the built app rather than exposing the Vite dev server.
