# Visual Production V4 — baseline evidence

Source revision: cb30a34c13f48429060f0e36a340fe047f671d92.
User-supplied preview measured with ffprobe: 28.000 s, 512×910, 30 fps, 840 video frames, no audio stream in supplied file. No production image files or actual Mac workspace are available. The observations below describe the preview and user-supplied inspection, not a reconstruction of ComfyUI settings.

## Observations
- Leaving the office: first poses barely change; abrupt clothing and office composition change. Does not communicate standing/leaving.
- Elevator ride, wrong floor, doors begin to open: neutral-gray character-reference-like portraits instead of complete elevator shots. Missing legible floor indicator and visible door reveal.
- User-supplied inspection reports all three started from Mateo's reference and at least one later frame used a low-strength edit of its opening image. Earlier preview reportedly copied an office hallway. Exact source references, weights, seeds and graph for these images remain unverified.
- Export timing can be correct while the underlying images fail visually. Do not infer which generation parameters were used from pixels alone.

## Source-level mechanisms (confirmed by inspection)
1. app/server/imagegen/workflow.mjs: buildWorkflow connects one full image to IPAdapterAdvanced, linear conditioning, V only, start_at 0/end_at 1, no regional mask on the adapter. Style transfer is optional; a source mask belongs to inpainting, not identity isolation. Character reference conditioning can therefore influence framing, pose and neutral background. This is a risk, not a measured causal experiment.
2. app/server/imagegen/engine.mjs: sequenceItems selects one identity via selectShotReference and defaults a character to quality preset weight (.55/.65/.75); automatically selected background uses .35 style-only. Explicit override takes priority. Installed node support must be checked before dispatch; actual Mac capabilities are unknown.
3. app/shared/image-generation-v2.ts: selection ranks names and framing keywords, including a character tie bias. The planner's visualContext includes identities listed for the shot, not a guarantee each is visible in each individual state. Strong character conditioning is plausible even for an object/environment-dominant shot.
4. app/server/sequence/assets.mjs: fullFrameContext concatenates shot description, camera, all shot fields, sequence action, identity and continuity text for every state. compileImagePrompt includes only 11 pose words and 8 perspective words and limits full-frame positive to 160 words. Compact removes fragments by execution-word regex and clips at the word budget; it strips time-like text and generally adds negative text restrictions. This can lose or contradict visible indicators, current-state actions and important composition. No proof of actual omitted fragments for the supplied preview.
5. app/shared/image-generation-v2.ts and engine.mjs: chooseGenerationMethod uses change-string regex; generic continuation .32, matching door/reveal cases .65, explicit new angle/walk etc. independent. Sequence production can use approved preceding image or provisional batch dependency; no optional opening approval gate in this path. A poor first frame can propagate.
6. app/server/imagegen/engine.mjs: imagegen_jobs persists the queued item recipe; runJob resolves provisional dependencies and builds graph just before submission. saveImage persists effective item metadata, promptId and inspection, but not raw finalized graph in this baseline. An imported/derived result may lack a task link. Unknown data must stay unknown.
7. inspectArtwork integrity/duplicate signals and technical approval do not establish semantic story quality. Keep actual human visual inspection distinct.

## Local read-only collection
From the feature checkout on the Mac:
```sh
node scripts/inspect-visual-production.mjs "After Hours" > after-hours-visual-evidence.json
```
Optional second argument is the actual workspace database path. Use exact project ID if title is ambiguous. Report contains private project prompts and IDs; do not commit it. Script uses read-only SQLite, no ComfyUI/provider requests, no new generated artwork and no project mutation. Job recipe and recorded result metadata are separate, with actual workflow unavailable unless recorded. Current plan is not automatically the historical plan. Exact graph may require retained ComfyUI history on the Mac; do not synthesize it as actual evidence.

## Acceptance scope
First real shot: closed, partly open, open elevator doors. Preserve scene geometry, lighting and camera. Verify story beat on phone muted. Keep existing draft artwork; no batch or live regeneration in this phase. No project-specific logic.
