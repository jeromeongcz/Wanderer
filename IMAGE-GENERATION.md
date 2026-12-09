# Local image generation (ComfyUI)

## V6 target

Full-frame references and complete shot images/visual states are the only standard artwork types. The current app still supports legacy layered artwork until Phase 2 retires its active paths. ComfyUI, reference conditioning, validation, versions and the existing job controls are shared and should remain; full-frame conditioning does not guarantee artistic consistency.

## V5.1 full-frame production update

For the simplified sequence-production path, complete opaque shot artwork is planned as a full-frame background sequence. A still uses one complete image held for the shot; an animated shot uses ordered complete visual states. The existing requirement planner, ComfyUI job/approval path and prepared-image version history are reused. Separate characters, backgrounds, transparency and cutout preparation remain available for advanced or legacy work, but are not needed for full-frame coverage. Prompts inherit relevant project/scene/shot direction, character/object/environment identity descriptions, applicable approved references and continuity instructions. Conditioning is best-effort and does not guarantee identical characters, environments or natural movement. Full-frame and legacy layered readiness remain separate supported cases. See the V5.1 roadmap and current [verification record](PROGRESS.md).

No new live images or benchmarks were generated as part of V5.1. Current full-frame evidence is fixture-based; live Mac ComfyUI and artistic consistency remain unverified.

## Image Generation V2

V2 implementation is on `feature/image-generation-v2`, targeting `main` by user authorization. See [all 12 phases and acceptance gates](ROADMAP-IMAGE-GENERATION-V2.md) and [exact verification](PROGRESS.md). The milestone notes below are historical.

- Creative Studio separates visual atmosphere from six rendering styles. Advanced generation preferences control checkpoint, consistency, continuity, references, quality, retries and seeds. Old plans and approved artwork are retained; old style selections are interpreted without deleting saved data.
- Project quality drives initial Draft/Cinematic/Premium presets: portrait 576×1024 / 648×1152 / 768×1344, 20 / 28 / 35 steps, CFG 5 / 6 / 6. They are not calibrated M1 benchmarks. Settings includes a workload estimator; enter your measured time for the selected preset.
- Checkpoint discovery supports SDXL Base/Animagine plus architecture-verified Juggernaut XL, RealVisXL, DreamShaper XL and custom SDXL checkpoints. Filename alone is insufficient for added models: Wanderer reads a bounded safetensors tensor header from ComfyUI's local model folder. Refiners and other architectures are rejected. An inaccessible header remains unverified. Custom models also need explicit style declarations. The existing SDXL Base/Animagine recipes retain compatibility for older installations.
- Routing is explicit: asset/frame override, project override, style-compatible installed model, compatible global default, explained compatible fallback. Anime-only checkpoints cannot substitute for photographic styles. The dispatched checkpoint filename and method appear in the job stage and saved candidate metadata.
- Settings shows compatibility, publisher/license guidance and disk information. New/custom checkpoints are installed manually after checking their exact license and disk requirements. The existing fixed-source checksum-verified installer still offers explicit opt-in download, progress and cancel for its known files. Discovered checkpoint deletion requires confirmation and moves only regular files inside reported model folders to Trash while holding the shared media lock. Nothing downloads automatically.
- Individual image prompts compile locally from the selected physical identity, environment, frame pose, framing and relevant style. Narrative/execution text and unrelated pose/expression lists are omitted. A conservative word budget limits conditioning; exact tokenizer usage is unknown. Ordinary images carry single-frame constraints. Manual edits are visible in the prompt inspector and saved with each candidate.
- **Generate Production Assets** resolves missing reference prerequisites first. Review/approve the candidates in References, then invoke it again for missing scene artwork. Reference relationships persist versions, checkpoint/style/seed/parameters and scene associations. A duplicate character can share a physical identity with an original reference while keeping its own sequence behavior.
- Approved references use optional IP-Adapter; a separate approved style reference uses a second conditioning branch only when the installed node exposes `style transfer`. Missing requested nodes/models cause a setup error, not unconditioned substitution.
- An accepted preceding frame can drive img2img for small expression/pose changes; major view or walking changes use references/explicit pose guides. Seeds are stored and can be repeated, set manually or shared across a sequence. A fixed seed is not proof of consistency. Pose times such as `0s - looking down`, `1.5s - eyes lift`, `3.5s - head turns` stay shot-relative and independent of output FPS. Timed poses must match the available image count and begin at sequence start.
- The inspector exposes prompt, checkpoint, seed, dimensions, reference/source, method and denoise. Corrections can select another approved reference, a local ControlNet pose guide, a source image and an alpha PNG regional mask. Transparent mask pixels mark the correction region; mask dimensions must match output dimensions. Each correction creates a candidate; prepared older versions remain selectable.
- Integrity/dimension checks are mandatory. Alpha, decoded-pixel duplicate/difference hints and optional installed landmark analysis assist review. Subject identity, pose semantics, style and unwanted comic layouts are explicitly unverified where no semantic evidence is available. Approved artwork is never automatically replaced or discarded.
- Image attempts/results/errors and immutable routing snapshots persist. Restart recovery reattaches to the current ComfyUI prompt and continues remaining tasks; cancellation keeps finished assets. The shared heavy-job lock prevents generation overlapping native video rendering. Reference/style/pose/source preparation and real sampling progress use existing Jobs/notifications. No additional AI requests are used for compilation, inspection or native assembly.

Local interpolation remains unavailable until a compatible backend has measured quality and memory evidence. Live SDXL artwork/M1 performance and human cinematic acceptance are pending; the sandbox blocks HTTP/browser acceptance and native capture with `listen EPERM`. There is no new verified MP4 from this run.

## Historical milestone documentation

Status: **Milestone 1 implemented** (connection, settings, single-scene generation). Later milestones are listed at the end.

Wanderer can generate artwork on your own computer through a ComfyUI server you already run. It uses **Stable Diffusion XL 1.0** (`sd_xl_base_1.0.safetensors`) and **Animagine XL 3.1** (`animagine-xl-3.1.safetensors`) and nothing else. It makes no AI-provider request, spends no Codex, Claude or ChatGPT tokens, uses no paid image API and never downloads a model.

## Where it is
- **Settings → Image Generation:** ComfyUI address (this computer only), connection test, installed models, default quality, default model per kind (backgrounds and objects use SDXL, characters use Animagine), sampling defaults.
- **Visuals & Animation:** *References* creates and approves identity references; the artwork views generate, prepare and approve shot artwork. Prompts are built locally from the approved plan. A frame's *Prompt inspector and targeted correction* can change its prompt, seed and conditioning.

## How a generation works
1. Wanderer checks ComfyUI (`/system_stats`, `/object_info/CheckpointLoaderSimple`) and that the chosen model is installed.
2. It builds the standard seven-node text-to-image workflow in code (checkpoint loader, positive and negative text, empty latent, KSampler, VAE decode, **PreviewImage**) and validates it. `PreviewImage` keeps results in ComfyUI's temp folder instead of filling its output folder.
3. It opens the progress WebSocket **first**, then submits with a client-chosen UUID `prompt_id` that is saved before submission.
4. Real sampling progress (`step N of M`) drives the job in the Jobs queue; there are no simulated percentages. Elapsed time and the model are shown.
5. When the job finishes, the image is fetched at once from `/view`, fully validated and written atomically into Wanderer's asset storage, then recorded as a **draft** with its model, checkpoint, seed, prompts, size, sampler and time.
6. Nothing is used until you choose: **Use in scene**, **Save to library** (then **Approve asset**), **Regenerate**, or **Discard**. Previous pictures are never overwritten.

Defaults (initial presets, configurable, not guaranteed optimal): SDXL 25 steps, CFG 6, `dpmpp_2m`, `karras`; Animagine 28 steps, CFG 5, `euler_ancestral`, `normal`. Sizes: Draft 1024×576, 576×1024, 768×768; High 1344×768, 768×1344, 1024×1024. Videos fit the project aspect ratio at render time.

## Safety rules
- **Loopback only:** only `127.0.0.1` or `localhost` over plain `http://`, no credentials, no redirects. Wanderer never talks to a remote ComfyUI.
- **Targeted cancel:** cancel uses `POST /api/jobs/{id}/cancel` for Wanderer's own job. The global `/interrupt` is never called without a `prompt_id`; if ownership cannot be confirmed Wanderer does nothing and tells you.
- **No duplicates:** after a lost connection Wanderer checks `/api/jobs/{id}` (or the queue and history) before ever resubmitting.
- **One heavy job at a time:** image generation and video rendering share a database lock with a heartbeat. It holds across requests, is recovered after a restart, and a render waits while an image is generating (and the other way round).
- **Restart recovery:** a job ComfyUI is still running (or already finished) is reattached and its image saved; if ComfyUI cannot be reached the job is marked interrupted.
- **Image validation:** every image is checked for PNG structure, chunk checksums, header values, a pixel cap, full decompression to the exact expected size, and the requested dimensions. Invalid images are never saved.
- **Rights:** each draft carries the note "Generated locally with <model>. Check the model license before publishing."

## Known limitations
- **Slow on a 16 GB Apple Silicon Mac.** Expect minutes per image (see the measured results in PROGRESS.md). Images are generated one at a time; a request made while one is running waits its turn (up to 20, cancel from Jobs). Switching between SDXL and Animagine reloads about 7 GB.
- **No transparency.** Characters are generated on a plain background and flagged "Has a background (not transparent)". There is no background-removal tool yet, so they cannot be layered cleanly.
- **No character consistency.** There are no reference-image tools, so the same character will drift between images. Image sequences and animation frames are not supported by this milestone.
- Animagine reads short tag lists; Wanderer converts plan text into tags, but results need review and prompt editing.

## Not in this milestone
Asset requirements per scene, generating asset groups or "all missing assets", multi-image candidates with comparison, background removal, character consistency (IP-Adapter or LoRA), image sequences, layered composition. These depend on the layered-asset model and are planned separately.

## Tests
`tests/imagegen.test.mjs` runs against a mock ComfyUI (HTTP plus a minimal WebSocket server): loopback validation, PNG validation, workflow validation, prompt styles, the heavy-job lock, status, progress, draft saving and metadata, both models, targeted cancel, duplicate prevention, restart reattach, unreachable server, invalid images and refusal cases. Live checks against the installed ComfyUI are recorded in PROGRESS.md.

## Milestone 2: asset list and batches
- The **reference list** has one background per environment and one character per cast member in the plan, plus registered objects. In the app you can refresh it, generate and approve references, restore an earlier version and share one identity between entries. Adding, renaming, removing or marking entries optional is available through the local API only.
- Generate missing, this scene, or one asset. Images are grouped by model so each checkpoint loads once. Batches over 3 images show the count, estimated time and a confirmation; no tokens are used.
- A failed image is shown on its asset and retried individually; the rest of the batch continues. Cancel keeps finished images.
- **Seeds:** another candidate, an automatic retry, or a new request after a discarded or failed attempt takes an unused seed, so it is not a repeat. *Retry* on a job keeps that job's saved recipe and seed.
- Approving a character image saves it to the library and links it to every scene using that character. Backgrounds are approved without replacing a scene picture.

## Installing and deleting model files
Settings → Image Generation → System check can install the five known model files and delete them. This happens only after the user presses the button and confirms. Sources are fixed in `app/server/imagegen/setup.mjs`; a download is kept only if its size and SHA-256 match, it never overwrites a file, and it can be cancelled. Delete moves the file to the Trash. Custom nodes (code) are never installed by Wanderer. This replaces the earlier rule that Wanderer never downloads models automatically: nothing is downloaded automatically.


### Identity references: prompts, seeds and inspection (2026-12-08)

- References have their own prompt compiler (`app/shared/reference-prompt.ts`): authored identity details first, then framing, then style. Instructions and internal ids are dropped, phrases are never cut, and fields that do not fit are named. Objects and environments exclude people. Required lettering is not suppressed, but its correctness is not guaranteed.
- Reference generation always inspects first: prompts, checkpoint, size, sampling and seed are shown and can be corrected for that generation only. The server stores the inspected recipe and refuses it if inputs, models or the inspected seeds changed since.
- Automatic mode takes unused seeds. Manual mode uses exactly the chosen seed every time. A retry after a lost job or image keeps the seed; only a rejected picture gets another in automatic mode. A lost connection starts no automatic retry.

### Opaque artwork only (2026-12-08)

All newly generated references and shot artwork are opaque and no background removal runs. A transparency request saved in an older plan is ignored for new images without rewriting the plan. Transparent imports are refused for complete shot artwork. Cutout operations are retired (HTTP 410); saved transparent images and their originals stay as they are. The unused segmentation code remains for a later removal. Mentions of cutouts elsewhere in this document describe earlier behaviour.

### Exact text on shot artwork (2026-12-08)

Image models do not reliably draw wording. **Add text**, on a saved version of a complete shot, places it flat on the picture in the browser; no model is called.

- The wording a plan requires for that visual state is filled in. A state marked "None" requires none, and nothing is invented. Cards without added text say what must be checked.
- Saving makes a new opaque candidate at the original size. The picture underneath stays in history, and the new version needs preparing and approval like any other.
- The layer (`meta.textLayer`) is stored with the candidate, so **Edit text** starts again from the picture without text. It keeps that picture's references, so replacing them marks this version outdated too.
- No perspective matching, and nothing is detected in the picture: the author decides where the words go.

**Reuse settings** on a reference candidate opens the inspection with its seed, prompts, model, size and sampling. A model that is no longer installed is refused rather than replaced.

### Shot-aware full-frame reference selection (2026-12-07)

Full-frame generation ranks available approved references using derived shot framing and visible identity information, respecting character and environment consistency independently. Explicit inspector selections take precedence. The inspector displays selection/omission reasons and the current single-identity-image workflow limitation; new results retain that decision. This technical selection behavior does not guarantee artistic consistency. See ROADMAP-VISUAL-PRODUCTION-V3.md for remaining structured compiler, opening-frame approval and workflow metadata requirements.

## Rendering Style Library & Visual Selector — 2026-12-07

The authoritative registry is app/shared/rendering-styles.ts (version 1). All six legacy names are preserved and twelve new names are accepted by the existing config validator. It defines stable IDs, categories, local preview assets, concise positive/negative guidance, initial model-family recommendations, prompt-format preference and use cases.

Creative Studio reuses SampleGrid: six featured styles, View all 18, grouped categories, current selection retained when collapsed. Technique, genre, visual theme, quality and checkpoint remain distinct settings. Local SVG previews are original, schematic technique illustrations and are not generated checkpoint examples. They require no runtime AI or external image URLs.

Style guidance is included in creative planning, reference prompt compilation and full-frame prompts. New generation metadata records requested/effective rendering style, registry version, theme, style guidance and requested/actual checkpoint. Explicit checkpoint support checks remain enforced; no model download is introduced. An existing reference with recorded style differing from the explicit current style becomes outdated without deleting its versions. Unknown historical styles remain unknown.

Verification: 48 focused Creative V2/image-generation tests passed; typecheck and production build passed. A focused browser check at 1440×900 and 390×844 verified six featured styles, expansion to 18, selectable cards, local thumbnail decoding and no horizontal overflow. All 18 thumbnail files and server config/style compilation values are covered by regression checks. The build retains its existing bundle advisory.

Limitations: artistic output of new techniques has not been verified with live generation. Schematic thumbnails are not photorealistic model output samples. Comprehensive visual production V2 compiler/metadata and asset lifecycle work remains tracked separately; no automatic artwork regeneration or deletion was performed.
