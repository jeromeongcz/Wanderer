# Phase 3: artwork and reusable assets

- The Visuals workspace offers a project/scene-aware raster prompt that can be copied into a generator of your choice. It reads the approved scene's shot, art, environment, and character descriptions when available. Nothing is transmitted by Wanderer. Import JPG, PNG, WebP, MP4 or WebM back into the scene.
- Create seeded PNG draft plates locally in three presets. The output follows the project's aspect ratio. Moonlit Ridge and Mist on the River are stylized environmental plates; Foreground Foliage has transparent pixels for layering. One worker renders each requested plate; the existing Jobs system shows real stage status. Repeat the same preset and seed to reuse the saved asset, without rendering again. The local budget is 24 unique procedural drafts per project.
- Save scene media to a shared library with role, rights note, tags, a content checksum, and optional version lineage. The same file and role reuse the existing record. Approve separately before reusing. Search/filter and download original files; prior versions and imported source bytes are preserved.
- Reuse an approved background or motion clip as the main preview in another project. Link approved characters, foreground art, and reference/expression/action sheets beside the main layer instead of replacing it. Remove a link without deleting the asset.

## Verified
15 targeted API checks passed, including deterministic PNG output and transparency, vertical dimensions, same-seed reuse, approval-gated cross-project copies, and independent alternate versions and reference links. Typecheck, production bundle and Chromium desktop/390px checks passed. The browser generated and displayed a 960px local plate, then saved and approved it. It also played and sought the prior Balete Watcher MP4. Zero new external image or text calls.

## Boundaries
The CPU art is a draft-quality environment workflow, not a photorealistic illustrator. The optional direct image-provider adapter and automated cutout masks are not configured or verified. Reference sheets can be imported and tagged, not generated from a paid image provider. No remote asset service, rig engine, or composition/export changes are part of this phase.
