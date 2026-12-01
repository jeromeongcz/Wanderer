# Phase 5: effects and sound

## Local controls
- Scene effect presets: fog, embers, rain, runes and snow, with color, placement, intensity, speed, scale and timing. The motion editor and native benchmark share the absolute-time frame drawing implementation.
- Three independent slots (narration/dialogue, music/ambience and SFX) accept local WAV or MP3. Import leaves the picture untouched. Generated ambience is deterministic. Speech uses the optional local English Flite SLT voice, with matching phonemes for an explicitly enabled prototype talking character and short caption cues. Non-English and recorded performances can be imported, but imported audio does not automatically derive lip timings or captions.
- Saved volumes and offset follow the scene preview clock. Combined gain is capped at 100%; optional ducking reduces ambience during the voice segment. The [native HyperFrames timing attributes](https://github.com/heygen-com/hyperframes/blob/v0.10.4/docs/reference/html-schema.mdx) also carry the WAV timing, trim and gain in the benchmark.
- Local synthesis and imports use the persistent job queue. Retry is explicit, and matching generated tracks are reused. No provider calls.

## Verification
21 API/logic tests, TypeScript, build and desktop/390px Chromium checks passed. Voice synthesis and audio mix were tested in an actual 6-second native HyperFrames export, **Forest Voices**: 1920×1080, 30 fps, 180 frames, AAC audio, full decode, peak −8.6 dBFS in this fixture. The prepared waveform aligns with the planned 0.55s voice entry (less than one frame of offset). The final benchmark reused the Phase 0 Balete raster and English speech fixture. One CPU worker took 33 seconds; Mac timing is unverified.

Run the [motion benchmark harness](../benchmarks/motion-editor/render.mjs) with `--effects`. For the same scene, set `WANDERER_ART_PLATE` to the Phase 0 Balete JPG and `WANDERER_SPEECH_REUSE` to the directory containing its `speech.json` and `voice.wav`. Without those, it uses a procedural background and optional local Flite synthesis.

## Limits
Narrator is a stylized, phoneme-driven prototype, not natural facial performance or a general rig. Caption timing uses speech pauses where they match the phrases and proportional timing otherwise; it is not a forced-alignment model. The effect set is intentionally small, one primary effect per scene. Advanced elemental simulations, natural multilingual voice performance, post-mix loudness optimization and complete project export remain unverified or later scope.
