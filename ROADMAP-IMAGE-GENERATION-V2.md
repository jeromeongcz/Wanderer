# Image Generation V2 implementation

Authorization: all 12 phases on `feature/image-generation-v2`; PR base **main**, parent handles push/PR, no merge. Original base `add2992`. One agent. Earlier medium-run edits were reviewed and extended, not reset. No dependency additions. Wander Studio untouched.

“Implemented” below describes code and mock evidence; it does not claim live checkpoint quality, hardware performance or human cinematic acceptance.

| Phase | Delivered | Verification / acceptance |
|---|---|---|
| 1 | Separate atmosphere/rendering style; collapsed project generation preferences; validation; non-destructive legacy-style interpretation | Preference/compiler tests; typecheck. Stored plans/approvals remain intact. |
| 2 | Dynamic registry; bounded safetensors SDXL architecture inspection; Juggernaut/RealVis/DreamShaper/custom support; explicit asset → project → style → global → explained compatible fallback routing; custom style declarations; license/source guidance, disk reporting and recoverable deletion | Registry, style refusal and path/symlink tests. Existing checksum-verified opt-in installer/progress/cancel retained. New/custom checkpoints are installed manually; no unverified download URLs were invented. |
| 3 | Deterministic bounded compiler selecting physical identity, current pose and relevant style; filters narrative/execution/other-expression lists; single-image constraints; editable final-request inspector | Determinism, filtering, deduplication and budget tests. Conservative word budget, not a claim of exact CLIP token counts. |
| 4 | Missing-reference production prerequisite; approval gate; persistent reference versions/parameters/scene associations; shared physical identity; approved identity IP-Adapter and separate style-reference chaining | In-process generation/approval/version/alias tests. Missing or incompatible conditioning stops dispatch; style transfer checked against installed node enum. |
| 5 | Accepted preceding-frame img2img; expression changes; major pose/view changes use reference path; persisted/reusable/manual/sequence seeds; shot-relative pose durations | Accepted-frame and graph tests; Mara timing 0/1.5/3.5s asserted through shared playback. A seed is not an identity guarantee. |
| 6 | Extended existing graph for reference + style + pose + img2img/inpaint; preflight capability checks; explicit unsupported interpolation status | Graph combinations and capability refusal tests. Interpolation remains unavailable until a compatible backend has quality/memory evidence; no video diffusion requirement. |
| 7 | Draft/Cinematic/Premium resolution/steps/CFG/reference/retry policy; one heavy job; checkpoint grouping; lazy previews; measured per-model estimates and workload sliders | Preset/estimator tests. Presets are initial values; target-M1 calibration is unverified. |
| 8 | Integrity/dimensions/alpha gate; decoded-pixel hashes/sample differences; duplicate/large-change warnings; existing optional landmark analysis; prompt/reference/checkpoint/pose/source/mask corrections and older version restore | Inspection, accepted-source, mask graph and preservation tests. Identity/subject/style/layout semantics explicitly require review; no photographic-quality guarantee. |
| 9 | References, Generate Artwork, preparation, animation and review inside the existing Visuals & Animation stage; project/scene/shot/sequence/frame scope; Generate Production Assets; candidate metadata/history | Typecheck/build and engine scope tests. Browser visual acceptance blocked by sandbox socket permission. |
| 10 | Persisted per-image attempts/results/errors; bounded targeted retries; exact checkpoint/method in job stage; image counts; safe cancel; duplicate prevention; restart reattach and continuation; preservation of finished/approved assets | In-process retry/cancel/restart tests, including four-image recovery without duplicate submissions. Existing queue/notifications and shared render lock retained. |
| 11 | Expanded socket-free integration tests plus existing targeted tests; typecheck/build; one full suite attempt | Exact results recorded in PROGRESS.md. HTTP/browser tests require a socket-enabled environment. |
| 12 | Reconstructed 30s Mara/Lola acceptance fixture, B01–B10 matrix, deterministic compilation/reuse/resource report, native regression harness | 30s contract and reaction timings pass. Native capture blocked by `listen EPERM`; no new MP4. Live SDXL/M1 artwork, memory/time and human-quality benchmarks remain **unverified**. |

## Remaining acceptance gates

- Run HTTP mock tests and browser/mobile review where loopback listening is allowed. The full suite here is not green.
- Run B01–B10 on the user's ComfyUI/checkpoints, one image job at a time, with no overlapping video render. Record exact checkpoint/license, dimensions, steps, seed, image count/retries, wall time, process/MPS memory and human quality ratings. Inspect representative samples before making the full film.
- Approve references explicitly. “Generate Production Assets” stops for reference approval and can be invoked again to generate missing artwork; it never auto-approves or discards art.
- Automatic pose mode retains optional guidance and exposes a recommendation for major movement. Supply a local guide for actual ControlNet conditioning; it does not synthesize anatomical pose maps.
- Separate style references require an installed IPAdapterAdvanced node exposing `style transfer`; otherwise requests fail with setup guidance. Facial/hand landmarks use the existing optional local installation.
- No interpolation backend is enabled without evidence. No automatic model downloads, extra AI compiler calls, paid APIs, new dependencies or merges.

Evidence: [benchmark harness and procedure](benchmarks/image-generation-v2/README.md), [progress](PROGRESS.md), `tests/image-generation-v2.test.mjs`.
