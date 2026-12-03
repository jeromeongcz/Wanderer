# Mara / Lola Image Generation V2 benchmark

`plan.mjs` reconstructs the Mara/Lola horror examples in the approved plan as six shots totaling 30 seconds. The original story's full saved project was not present in this checkout. B01–B10 are acceptance scenarios, not claimed successful model generations.

Run deterministic fixture verification (no server, models or AI requests):

```sh
node benchmarks/image-generation-v2/verify.mjs /tmp/wanderer-v2-benchmark
```

An explicit `--render` additionally attempts a 3-second **diagnostic raster** native HyperFrames smoke. It uses colored synthetic fixtures, not production horror artwork; even a passing smoke cannot establish photorealism, acting or dialogue quality. Set `HYPERFRAMES_BROWSER_PATH` and local FFmpeg paths if needed. Each render gets a new staging directory. Models are never downloaded.

[Recorded results](RESULTS.json): 30 seconds compiled; 34 unique image requirements / 38 uses, 10.53% deterministic reuse. Compilation 10.740 ms. Benchmark-process peak RSS 108,658,688 bytes (includes raster fixture preparation, excludes ComfyUI/GPU). Zero text-provider or image-inference requests. These are development-machine measurements, not M1 SDXL performance.

Native HyperFrames compiled a 3-second, 72-frame, 720×1280 composition and passed lint. Capture stopped at its local file server with `listen EPERM: operation not permitted 127.0.0.1`. **No MP4 was produced.** Browser and HTTP mock checks share this sandbox restriction.

For live acceptance, use the user's installed ComfyUI and chosen compatible SDXL checkpoint:

1. Generate/approve Mara, Lola and the house references. Declare the duplicate's identity source as Lola. Record checkpoint filename/version/license, preset, seed, dimensions, steps, CFG, reference IDs and strengths.
2. Inspect representative B04/B05 reaction frames and B06 walking poses. Verify Mara changes at 1.5s and 3.5s rather than equal spacing. Use an explicit installed OpenPose guide for walking when needed. Review face, costume, lighting, body geometry and object states.
3. Check B07 wide/close-up using identity references rather than forcing the previous wide frame. Check B08 two-speaker audio alignment with the available local voice/import and phonetic tools. Check B09 matching physical identity with different behavior/lighting.
4. Approve the artwork and shots, prepare real timed dialogue, compose and render B10 through native HyperFrames. Do not overlap ComfyUI with video rendering. Decode the resulting MP4 and review motion, framing, audio and continuity.
5. Record wall minutes/image, image count and retries, process/MPS memory, reuse rate, prompt adherence, identity/pose/style/continuity ratings and final film quality. Target-M1 values and all human ratings are currently **unavailable**, not zero.

Interpolation is deliberately unavailable without an evaluated local backend. Optional landmarks are evidence only when the user's models are installed and detections succeed. Deterministic pixel inspection does not guarantee semantic identity or photographic realism.
