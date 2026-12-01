# Phase 0: cinematic video benchmarks

This standalone benchmark suite uses the pinned native HyperFrames CLI to produce four 1080p/30 H.264 MP4s from local HTML, GSAP and Canvas compositions. It is not the Wanderer application. It does not require SVG, provider credentials or an image-generation subscription to rerender. FFmpeg is used by HyperFrames to encode and by the benchmark to validate; the benchmark does not switch to a different renderer if HyperFrames fails.

## Run

Prerequisites: Node.js 22+, FFmpeg/FFprobe, an installed Chrome/Chromium executable supported by HyperFrames. See the [HyperFrames rendering guide](https://github.com/heygen-com/hyperframes/blob/v0.10.4/docs/guides/rendering.mdx).

```sh
cd benchmarks/phase0
npm ci
npm test
# Omit HYPERFRAMES_BROWSER_PATH if HyperFrames already finds a working browser.
HYPERFRAMES_BROWSER_PATH=/path/to/chrome npm run render
# Retry only one sample, without generating any assets:
HYPERFRAMES_BROWSER_PATH=/path/to/chrome npm run render -- b04
```

Run one render command at a time. It lints each composition before rendering, shows native stage/frame progress, rejects missing assets and verifies the resulting MP4 before replacing a prior sample. `output/` contains playable files and JSON metrics. `.runs/` contains recoverable local inputs and browser cache. An interrupted/failed sample does not have frame-level resume in this prototype: retry the named sample using the same assets. One CPU worker, no GPU required. Browser, FFmpeg and FFprobe path overrides are optional. Composition scripts and asset filenames are repository-authored; this is not a sandbox for arbitrary user- or AI-authored HTML. The CLI runs without provider credentials, with telemetry opted out and outside-file access refused. PRG and production job controls start in later phases.

## Assets and reuse

- **B01:** seeded Canvas scene; koi body, tail and fins deform over time. Independent underwater light patterns. No source artwork was generated or downloaded.
- **B02:** one raster plate, created for this project with the built-in ChatGPT image generator, resized/encoded as `assets/balete.jpg`. Prompt: cinematic painterly Philippine balete forest at night, large trunk on the left, footpath, distant watcher, jade moonlight and amber lantern. Separate animated fog, embers and lantern glow over a restrained camera push. The tree and watcher are baked into the plate, not independently rigged.
- **B03/B04:** reuse the same plate and the same authored Canvas character. B03 shows a wrist-led arm gesture and spell, hair sway and gaze. B04 uses independent blink, head, gaze, breathing and phoneme-derived mouth shapes. Intentionally not a full-body acting system.
- **Voice:** the original English line is synthesized by local Flite SLT; the timing JSON derives from the exact utterance that produced the bundled WAV. The checked-in fixture means no TTS software is needed for rerender. Optionally regenerate the speech fixture with `python3 src/speech.py assets` on Linux with Flite 2.x and the CMU US SLT voice library installed. This does not call a provider. The [Flite project](https://github.com/festvox/flite) provides source and licenses. Other languages and neural voices have not been validated.

The test logs and sample-level metrics distinguish elapsed render time, known request counts, unavailable provider-reported token fields and subjectively approved quality. See [results](RESULTS.md).
