# Forest Journey proof of concept

Run from the repository root with the locked npm dependencies, Node 24+, FFmpeg with Flite, and Python 3 with Pillow and NumPy. Configure an existing Chromium via `HYPERFRAMES_BROWSER_PATH` if necessary. Use a scratch directory for generated files:

    node benchmarks/sequence-v3/render.mjs /tmp/wanderer-forest-journey

The renderer saves an MP4, a validated eight-second creative plan, estimated asset requirements and timing metrics. No online text or image provider is needed. The 60-second planning fixture is tested with `node --test tests/sequences-v3.test.mjs`; it is not a generated or rendered 60-second video.

The benchmark demonstrates two shots, eight independently prepared transparent gait poses, matching lantern and brow overlays, three parallax plates, fog, a cut with maintained walking phase, two timed local narration clips and captions. Its approved plan also includes three deterministic structured gait-state artwork requirements (initial contact, weight transfer and final contact). They are compiled and fingerprinted for generation/review, but are intentionally not fed into animation or used to replace the authored gait assets at this Visual Production gate. The traveler and forest are authored procedural artwork, not ComfyUI output. Placement/framing in the harness is specific to the test scene, not a general automated director. Flite narration and the stylized gait are technical prototypes, not final cinematic quality.

Reference run (Linux, one worker, no hardware GPU): 8.00s, 1280×720, 24 fps, 192 H.264 frames, AAC audio; FFmpeg decoded the entire stream without errors, peak −1.2 dBFS. Preparation 0.70s; native rendering 20.0s wall time. Sampled frames showed changing legs, scrolling trees and a close-up at frame 120 with matching palette, costume and direction. Live ComfyUI, appearance consistency across generated perspectives, final application wiring and M1 measurements remain unverified.

## 60-second run through the application

The end-to-end run drives the actual server: applies a six-scene plan, generates 14 image requirements (11 shared sequence assets plus three action-state assets) against a test-only local ComfyUI protocol fixture, prepares and explicitly approves artwork, generates local narration and ambience, assembles and approves the shots, and sends the complete production to the real export queue. The fixture serves authored imagery from the same benchmark (the traveler and lantern are drawn on the same pose sheet). The user's production app never starts the fixture automatically. The verification checks all 1,440 frames/audio decode and historical status after approvals change. It never calls a live language or image model. Action-state art is exercised through generation, preparation and approval; the existing animation path continues to render the authored sequence poses. Use a roomy scratch directory:

    npm run build
    HYPERFRAMES_BROWSER_PATH=/path/to/chromium WANDERER_SEQUENCE_BROWSER=/path/to/chromium \
      WANDERER_SEQUENCE_OUTPUT=/tmp/wanderer-last-light node --test benchmarks/sequence-v3/app-production.mjs

The example uses restrained 2D motion and repeated forest assets to prove reuse and timing, not a claim of generated cinematic quality. A recent Linux rerun took approximately 1½ minutes for native rendering/verification; the fixture's image serving time is not local ComfyUI generation latency. Connect a real supported ComfyUI installation before signing off live generation or M1 performance.

### Live local setup

1. Start your own ComfyUI on the same computer as Wanderer. Set its loopback URL and choose installed SDXL or Animagine checkpoints in **Settings → Image Generation**.
2. For conditioning, approve a compatible visual reference in the library and assign it to the identity. Wanderer uses the first identity reference, or the first style reference if no identity reference was specified. The matching SDXL Plus ViT-H adapter, CLIP Vision encoder, and IP-Adapter Advanced nodes must all be available; missing capabilities stop the request rather than silently switching workflows.
3. On a test project, select **Shot sequences** in the advanced production brief and approve the plan. In Visuals, test one frame, inspect its pose and background, prepare its alpha, and approve it before scaling up. If a supplied PNG already has good transparency, import it as a candidate instead of regenerating.
4. Prepare timed audio. English Flite runs locally; import a recording when language/tool support is missing. The app rejects speech that exceeds the planned cue rather than silently cutting it.
5. Preview a scene, approve the shots, approve the composition, and export. A changed frame, audio cue or motion adjustment invalidates the matching shot/export while keeping the prior files.
