# Forest Journey proof of concept

Run from the repository root with the locked npm dependencies, Node 24+, FFmpeg with Flite, and Python 3 with Pillow and NumPy. Configure an existing Chromium via `HYPERFRAMES_BROWSER_PATH` if necessary. Use a scratch directory for generated files:

    node benchmarks/sequence-v3/render.mjs /tmp/wanderer-forest-journey

The renderer saves an MP4, a validated eight-second creative plan, estimated asset requirements and timing metrics. No online text or image provider is needed. The 60-second planning fixture is tested with `node --test tests/sequences-v3.test.mjs`; it is not a generated or rendered 60-second video.

The benchmark demonstrates two shots, eight independently prepared transparent gait poses, matching lantern and brow overlays, three parallax plates, fog, a cut with maintained walking phase, two timed local narration clips and captions. The traveler and forest are authored procedural artwork, not ComfyUI output. Placement/framing in the harness is specific to the test scene, not a general automated director. Flite narration and the stylized gait are technical prototypes, not final cinematic quality.

Reference run (Linux, one worker, no hardware GPU): 8.00s, 1280×720, 24 fps, 192 H.264 frames, AAC audio; FFmpeg decoded the entire stream without errors, peak −1.2 dBFS. Preparation 0.70s; native rendering 20.0s wall time. Sampled frames showed changing legs, scrolling trees and a close-up at frame 120 with matching palette, costume and direction. Live ComfyUI, appearance consistency across generated perspectives, final application wiring and M1 measurements remain unverified.
