# Phase 10: output quality and production optimization

## What changed
- Exact shared asset snapshots are staged once per native export instead of opening the same original for each reference. The browser-side frame renderer also reuses a decoded image for the same staged path. Full-export reuse still requires an identical saved snapshot; changed timing, motion, assets or audio create a new render.
- Every export still checks resolution, H.264, frame rate, duration and exact frame count, and performs a complete decode. The same diagnostic pass records sampled near-black frames, peak audio level and unexpectedly long quiet spans. Export details show results, measured wall time, caption cue count and asset reuse. Thresholds are diagnostic, not a cinematic quality score, and intended transition dips are not treated as corrupt frames.
- The final branch includes the exact Phase 0 benchmark source and approved test fixtures as well as the app phase stack. No external key, account session or media output is committed.

## Verified results
- 30 application tests and 4 original Phase 0 tests passed. TypeScript, production build, and desktop/390px Chromium workflow checks passed.
- All renders below used native HyperFrames and local English voice or silent tracks, no fallback renderer, no creative provider calls. The Phase 0 project generated one existing raster plate; the later runs reused it and generated no additional artwork through a provider. Local procedure-generated assets, authoring tool consumption, and reported model usage are distinct.
- **The Witch Who Stole the Moon:** six scenes, 60.00s, 1080p/30, 1,800 H.264 frames and AAC. 15 caption cues, 240 luminance samples, no near-black samples, −6.9 dBFS peak. Fifteen unique source files staged for 18 references. The pipeline took 291.53 seconds to render and verify on one cloud CPU worker. Same project snapshot reused the identical output without a second render.

### Additional native playable previews

| ID | Output | Verified duration and format | Wall time |
| --- | --- | --- | --- |
| B05 | The Guardians Confront | 15s, 720p/24, 360 frames, AAC | 34.86s |
| B07 | The Seventh Coven episodes 1–3 | 3 × 15s, 720p/24, 360 frames each, AAC | 31.27s / 35.66s / 37.46s |
| B08 | Why the Moon Changes Shape | 60s, 720p/24, 1,440 frames, AAC and 18 caption cues | 111.29s |

All decoded completely. The B07 previews shared one approved background across episode projects with separately approved canon. B08 narration used a manually checked NASA source with six scene references and locally authored diagrams. [Machine-readable measurements](../benchmarks/results).

## Reproduce
After `npm ci` with FFmpeg/FFprobe, Chromium, and the optional Python/Flite SLT local voice prerequisites available:

```sh
HYPERFRAMES_BROWSER_PATH=/path/to/chromium node benchmarks/production/story.mjs
for mode in b05 b07 b08; do
  HYPERFRAMES_BROWSER_PATH=/path/to/chromium node benchmarks/production/variants.mjs "$mode"
done
```

Reports and MP4s are written to `workspace/benchmarks/`. The smaller variants intentionally use 720p/24 and are technical previews. B08 uses original locally drawn schematics with reviewed text based on [NASA Science: Moon Phases](https://science.nasa.gov/moon/moon-phases/); no NASA visual assets are redistributed.

## Still open
- Authenticated Codex/Claude/OpenRouter end-to-end checks. The strict OpenRouter guard refuses undocumented charges or missing price metadata. No provider was silently enabled, swapped, or given a paid fallback.
- Human review of cinematic quality, natural full-body performance, non-English voice quality, advanced effects, fully automatic production, and production-length series episodes. Some prototypes use a limited procedural rig and synthetic voice. B05/B07/B08 are not full production-quality acceptance runs.
- Target Mac export timing and an equivalent-quality side-by-side token/image/quality comparison to Wander Studio were not measured. No savings percentage is claimed. A review gate is not marked done merely because a branch or a fixture exists.

## Review stack
- [Phase 0 PR #1](https://github.com/jeromeongcz/Wanderer/pull/1), [Phase 1 PR #2](https://github.com/jeromeongcz/Wanderer/pull/2), [Phase 2 draft PR #3](https://github.com/jeromeongcz/Wanderer/pull/3)
- [Phase 3 PR #4](https://github.com/jeromeongcz/Wanderer/pull/4), [Phase 4 PR #5](https://github.com/jeromeongcz/Wanderer/pull/5), [Phase 5 PR #6](https://github.com/jeromeongcz/Wanderer/pull/6)
- [Phase 6 PR #7](https://github.com/jeromeongcz/Wanderer/pull/7), [Phase 7 PR #8](https://github.com/jeromeongcz/Wanderer/pull/8), [Phase 8 PR #9](https://github.com/jeromeongcz/Wanderer/pull/9), [Phase 9 PR #10](https://github.com/jeromeongcz/Wanderer/pull/10)

All phase PRs target `develop`; the final feature branch is the integrated preview for review, not a merge to `develop` or `main`. Do not merge all stacked PRs independently without checking which commits have already landed.
