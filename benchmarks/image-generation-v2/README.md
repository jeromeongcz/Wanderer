# Mara / Lola Image Generation V2 benchmark

`plan.mjs` reconstructs the Mara/Lola horror examples in the approved plan as six shots totaling 30 seconds. The original story's full saved project was not present in this checkout. B01 has one partially successful live reference sample; B02–B10 remain live unverified. None establishes full-film acceptance.

Run deterministic fixture verification (no server, models or AI requests):

```sh
node benchmarks/image-generation-v2/verify.mjs /tmp/wanderer-v2-benchmark
```

An explicit `--render` additionally attempts a 3-second **diagnostic raster** native HyperFrames smoke. It uses colored synthetic fixtures, not production horror artwork; even a passing smoke cannot establish photorealism, acting or dialogue quality. Set `HYPERFRAMES_BROWSER_PATH` and local FFmpeg paths if needed. Each render gets a new staging directory. Models are never downloaded.

[Recorded results](RESULTS.json) preserve the earlier restricted-sandbox run: 30 seconds compiled; 34 unique image requirements / 38 uses, 10.53% deterministic reuse. Compilation 10.740 ms; benchmark-process peak RSS 108,658,688 bytes, including raster fixture preparation and excluding ComfyUI/GPU. Native capture then failed with `listen EPERM`; that run produced no MP4. It is superseded for native capture by the parent evidence below, not silently rewritten.

## Parent verification — 2026-12-03

Logs are in the parent workspace (`../` relative to the repository); they are not checked-in benchmark artifacts.

| Evidence | Observed result | Limits |
|---|---|---|
| `mara-live.log` — B01 | ComfyUI 0.43.0, Apple M1 16 GiB, MPS, SDXL Base (`sd_xl_base_1.0.safetensors`); 576×1024, 20 DPM++ 2M / Karras steps, CFG 5, seed 170031. One PNG, 1,239,021 bytes, 240 s. Minimum sampled system free RAM: **1,543,716,864 bytes**. | Inspected: single realistic portrait; requested clothing approximate; requested full body cropped. Reference approval/quality gate remains open. System free RAM is **not process peak RSS, peak unified-memory use or MPS allocation**. No identity/pose/sequence claim. |
| `native-benchmark-final.log` | Native HyperFrames diagnostic MP4: **3 s, 720×1280, 24 fps, 72 frames**, **9.21 s** render wall time. 12 sampled frames, no near-black samples, no reported technical concerns. Output: `../native-benchmark-final/native-1796261111089/result.mp4`. | Colored fixture artwork, four staged references, no audio/captions. Not the 30-second horror film and not a live-artwork motion/dialogue benchmark. |
| Same native harness | 30-second fixture contract; 34 image requirements / 38 uses, 10.53% reuse; compilation **4.295 ms**, benchmark-process peak RSS **130,269,184 bytes**. Zero text-provider/image-inference calls in this harness. | RSS includes fixture preparation; it does not measure ComfyUI or MPS. The live B01 image is a separate inference request. |
| `browser-suite.log` | Existing mocked browser suite **passed** with installed Chrome, including MP4 playback/seek and mobile layout. | Focused V2 preference assertions added afterward await parent rerun; no live inference or semantic-quality acceptance. |
| `full-suite-final.log` | Loopback-enabled `npm test`: **129 passed, 1 failed**, 130 tests, 9.493 s. Only failure: absent `installed.animagine` was `undefined` rather than legacy `null`. | Fixed in code while retaining the original assertion; post-fix full-suite rerun is pending. |

GitHub CI now installs Node 24, runs `npm ci`, typecheck/build, installs matching Playwright Chromium with Linux dependencies plus FFmpeg/FFprobe, Python and local speech libraries, and runs `npm test` / `npm run test:browser` in a loopback-only network namespace. No provider network route, credentials or model downloads are needed. CI itself has not yet run.

For live acceptance, use the user's installed ComfyUI and chosen compatible SDXL checkpoint:

1. Generate/approve Mara, Lola and the house references. Declare the duplicate's identity source as Lola. Record checkpoint filename/version/license, preset, seed, dimensions, steps, CFG, reference IDs and strengths.
2. Inspect representative B04/B05 reaction frames and B06 walking poses. Verify Mara changes at 1.5s and 3.5s rather than equal spacing. Use an explicit installed OpenPose guide for walking when needed. The user's OpenPose checkpoint is absent; do not download it automatically. Review face, costume, lighting, body geometry and object states.
3. Check B07 wide/close-up using identity references rather than forcing the previous wide frame. Check B08 two-speaker audio alignment with the available local voice/import and phonetic tools. Check B09 matching physical identity with different behavior/lighting.
4. Approve the artwork and shots, prepare real timed dialogue, compose and render B10 through native HyperFrames. Do not overlap ComfyUI with video rendering. Decode the resulting MP4 and review motion, framing, audio and continuity.
5. Record wall minutes/image, image count and retries, process/MPS memory, reuse rate, prompt adherence, identity/pose/style/continuity ratings and final film quality. B01 supplies the limited timing/system-free-RAM observation above; process/MPS peaks, formal ratings and B02–B10 live results remain **unavailable**, not zero.

Interpolation is deliberately unavailable without an evaluated local backend. Optional landmarks are evidence only when the user's models are installed and detections succeed. Deterministic pixel inspection does not guarantee semantic identity or photographic realism.
