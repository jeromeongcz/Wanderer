# Phase 0 implementation and verification report

**Status: technical samples verified; cinematic quality awaits Jerome's review.** The application build and Phase 1 were not started. Samples were rendered with native HyperFrames 0.10.4 and are delivered as MP4s with the review. No fallback compositor was used.

## Playable results

All outputs: 1920×1080, 30 fps, H.264/yuv420p. Measurements are wall time for the native CLI invocation, including its startup but excluding npm install, fixture authoring and post-render verification. Host: Linux x64, Intel Xeon Platinum 8573C, 9 visible threads, 9,967 MiB visible RAM; one render worker, software browser capture, CPU encode. Node 24.22.3, Chromium 158.0.8127.0, FFmpeg 7.1.5.

| Benchmark | MP4 | Frames | Render wall time | Time per video second | What the sample demonstrates |
|---|---|---:|---:|---:|---|
| B01 Swimming Koi | B01-Swimming-Koi.mp4 | 90 | 24.57 s | 8.19× | Seeded water/stone art, body flex, tail/fin motion, visible travel |
| B02 Balete Watcher | B02-Balete-Watcher.mp4 | 120 | 29.37 s | 7.34× | Painterly raster background, separate fog and embers, lantern glow and camera push |
| B03 Forbidden Spell | B03-Forbidden-Spell.mp4 | 180 | 38.08 s | 6.35× | Reused setting, layered character gaze and hair, visible hand-led spell reveal |
| B04 Talking Witch | B04-Talking-Witch.mp4 | 300 | 59.27 s | 5.93× | Reused character, captioned English dialogue, timed mouth shapes, blink and head motion |

- All four compositions linted with zero errors/warnings and decoded to the end. Stream checks passed for frame counts, frame rate, dimensions, codec, duration and sound where required. Sampled luminance and frame motion checks rejected black/static output; decoded contact sheets were inspected for subject framing, visible movement and caption fit. The Koi sample had identical checksums for its 6fps 64×36 luminance samples across two renders (24.82 and 24.57 s). This is a sampled same-host repeatability check, not a cross-platform bit-for-bit guarantee.
- B04 has AAC speech at −5.4 dBFS peak. Its decoded waveform matched the original WAV against the declared 1.050s timeline offset at 0.000ms displacement (correlation 0.999965 on a sampled waveform). Speech timings were calculated from the same Flite utterance driving its mouth animation. This verifies audio placement and viseme timing, not natural voice performance or fine facial acting.
- Targeted suite: **4/4** Node tests passed for the WAV/phone clock, closed/round/open mouth poses, reverse seek determinism and caption timing. JavaScript parser checks and `git diff --check` passed. There is no TS application or production build in this phase.
- The installed Chromium launcher was broken and HyperFrames' default Chrome download timed out. The run used a separately installed `@sparticuz/chromium@158.0.0` executable via the documented HyperFrames browser path option. Only the browser executable changed; native compilation, capture, audio and export still ran through HyperFrames.

## Usage

- Benchmark render and rerender: **0 text-provider requests, 0 image requests**. Speech and all motion were calculated locally. No Codex, Claude Code, or OpenRouter creative API checks were run.
- Asset preparation: **1 image generation, 1 accepted output, 0 image retries**. The same plate serves B02, B03 and B04. Provider-reported image/token accounting was unavailable. Coding-session/assistant token usage was not measured by this suite. No percentage savings are claimed against Wander Studio; there was no equivalent-quality comparison.
- The renderer does not regenerate artwork, change providers, or make paid external requests. The checked-in assets are included for local reproduction.

## Remaining gates

- Human review of all four videos, especially the hybrid look of the procedural character over a painted background, the restrained gesture and Flite's synthetic voice. B03/B04 do not prove full-body acting, walking, or a production-quality rig. B02 uses one baked background with separately animated effects, not full scene depth segmentation.
- Test on Jerome's target Mac/other supported hosts before quoting real-world export speed. Pronunciation and acting quality outside this English fixture are not verified.
- B05–B08, a balanced multi-track mix, natural-language provider usage/capability measurement, and PRG/AI production requirements remain later-roadmap work. No infrastructure or application phases were started. Wait for explicit Phase 1 approval.
