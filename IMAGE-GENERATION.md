# Local image generation (ComfyUI)
Status: **Milestone 1 implemented** (connection, settings, single-scene generation). Later milestones are listed at the end.

Wanderer can generate artwork on your own computer through a ComfyUI server you already run. It uses **Stable Diffusion XL 1.0** (`sd_xl_base_1.0.safetensors`) and **Animagine XL 3.1** (`animagine-xl-3.1.safetensors`) and nothing else. It makes no AI-provider request, spends no Codex, Claude or ChatGPT tokens, uses no paid image API and never downloads a model.

## Where it is
- **Settings → Image Generation:** ComfyUI address (this computer only), connection test, installed models, default quality, default model per kind (backgrounds and objects use SDXL, characters use Animagine), sampling defaults.
- **Visuals & Animation → Generate Visuals → Local AI image:** model, kind, quality, image count (1 to 4), seed, positive and negative prompt, advanced sampling. *Prepare prompt from plan* builds the prompt locally from the scene, environment, cast and visual style.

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
- **Slow on a 16 GB Apple Silicon Mac.** Expect minutes per image (see the measured results in PROGRESS.md). Images are generated one at a time. Switching between SDXL and Animagine reloads about 7 GB.
- **No transparency.** Characters are generated on a plain background and flagged "Has a background (not transparent)". There is no background-removal tool yet, so they cannot be layered cleanly.
- **No character consistency.** There are no reference-image tools, so the same character will drift between images. Image sequences and animation frames are not supported by this milestone.
- Animagine reads short tag lists; Wanderer converts plan text into tags, but results need review and prompt editing.

## Not in this milestone
Asset requirements per scene, generating asset groups or "all missing assets", multi-image candidates with comparison, background removal, character consistency (IP-Adapter or LoRA), image sequences, layered composition. These depend on the layered-asset model and are planned separately.

## Tests
`tests/imagegen.test.mjs` runs against a mock ComfyUI (HTTP plus a minimal WebSocket server): loopback validation, PNG validation, workflow validation, prompt styles, the heavy-job lock, status, progress, draft saving and metadata, both models, targeted cancel, duplicate prevention, restart reattach, unreachable server, invalid images and refusal cases. Live checks against the installed ComfyUI are recorded in PROGRESS.md.

## Milestone 2: asset list and batches
- **Assets needed** (Generate Visuals tab) lists one background per environment and one character per cast member in the plan; you can add, edit, mark optional, or remove assets. Sync from plan keeps your edits.
- Generate missing, this scene, or one asset. Images are grouped by model so each checkpoint loads once. Batches over 3 images show the count, estimated time and a confirmation; no tokens are used.
- A failed image is shown on its asset and retried individually; the rest of the batch continues. Cancel keeps finished images.
- Approving a character image saves it to the library and links it to every scene using that character. Backgrounds are approved without replacing a scene picture.

## Installing and deleting model files
Settings → Image Generation → System check can install the five known model files and delete them. This happens only after the user presses the button and confirms. Sources are fixed in `app/server/imagegen/setup.mjs`; a download is kept only if its size and SHA-256 match, it never overwrites a file, and it can be cancelled. Delete moves the file to the Trash. Custom nodes (code) are never installed by Wanderer. This replaces the earlier rule that Wanderer never downloads models automatically: nothing is downloaded automatically.
