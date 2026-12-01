# Phase 6: native project video production

- Export a selected scene or the whole project as H.264 MP4. Match the project aspect ratio, choose 720p or 1080p and 24 or 30 fps, set quality, use cuts or a short dip to black, and choose embedded captions, separate SRT, or no captions. Preview a verified export in the app and download the media.
- The server snapshots available pictures, approved motion, linked layers, and saved sound before starting. Imported videos occupy native timed video clips; raster shots draw through the same Canvas implementation as the editor. The explicit sound mix supplies audio. Original audio from a source video is not implicitly carried over. For a source shorter than a planned scene, the job fails rather than silently looping.
- The pinned HyperFrames 0.10.4 renderer compiles and captures locally on one CPU worker; no fallback renderer and no creative inference. Stage changes and actual frame counts feed the normal progress and notification surfaces. Prior successful outputs survive cancellation or failure. Identical snapshots reuse the already verified export.
- File length, dimensions, frame rate, codec and number of frames are checked, followed by full decoding. Export serves only completed artifacts. Default says native prerequisites explicitly instead of guessing an executable or calling an external renderer.

## Run
Install the project dependencies with `npm ci`. Install FFmpeg/FFprobe and a Chrome/Chromium that HyperFrames can run. If needed, set `HYPERFRAMES_BROWSER_PATH` to its absolute path before starting the server. Renderer dependency, installation and platform failures are reported in Jobs. Native capture has no quota dependency.

To run the real local app benchmark with the existing four-second Balete Watcher MP4 and its art plate:

```sh
WANDERER_TEST_VIDEO=/path/to/B02-Balete-Watcher.mp4 WANDERER_ART_PLATE=/path/to/balete.jpg \
HYPERFRAMES_BROWSER_PATH=/path/to/chromium node benchmarks/production/render.mjs
```

## Verified
23 tests, TypeScript, production build and desktop/390px Chromium checks passed. The actual local API created, assembled, rendered and served **The Forest Remembers** (three scenes, 13.00 seconds, 1920×1080, 30fps, 390 frames, H.264 and AAC, 23.3 MB). One CPU worker took about 68.1 seconds including local validation and transfer. The imported clip, moving koi and captioned spoken shot were inspected in decoded frames. The identical export was reused without a second render. No new external image or provider calls.

Automatic unattended production and full editing/history are later or partial work. The benchmark is a stylized short, not the 60-second quality acceptance gate. Target Mac performance, all output combinations and all browser codecs are not yet verified.
