# AI Provider Switcher
Status: Phase 2 adapter code and routing are tested with fixtures. Authenticated acceptance remains open; see [the Phase 2 report](docs/PHASE-2.md). V6 retains existing providers and ComfyUI routing; no new provider or live AI request is part of the full-frame-only transition.

V5.1 production simplification adds no provider and makes no live provider request. Full-frame prompt compilation, asset requirement calculation, timing, validation, playback and HyperFrames export remain deterministic/local operations. Usage that a provider does not report must remain unavailable rather than being shown as zero. Prompt reference inheritance is a conditioning mechanism, not a guarantee of consistent generated artwork.
## Providers
Codex via supported Codex integration; Claude via supported Claude Code integration; OpenRouter Free via official API with user-supplied key. Discover available models and reasoning capabilities dynamically; never hardcode entitlement assumptions. Store credentials server-side, redact logs, never commit secrets. No mandatory paid API.
OpenRouter: list only verified free models/routes; validate current zero pricing for applicable input/output and other request charges before dispatch. Reject unknown/nonzero pricing and paid routes, disable paid fallback; revalidate stale catalog, handle unavailable models and rate limits. Free router allowed only if its route is verified free and paid fallback excluded; show actual resolved model if reported, otherwise unknown. No automatic credit purchase. Free availability and quotas can change.
## Settings
Global default provider/model/reasoning; each AI process inherits defaults or explicitly overrides all three. Optional project overrides, resolved precedence process/project/global with explicit inheritance. Persist preferences; validate combinations before save and dispatch. Model selector shows available models for selected provider; reasoning selector shows only supported levels (provider default, low/medium/high/extra high or other native values where supported); unsupported controls disabled with explanation. Never emulate unsupported reasoning or silently downgrade. Connection test, refresh models, restore defaults, budget and usage view.
## Per-process routing
Research and source analysis; story/concept; unified creative plan (script/dialogue/storyboard/art/motion/camera/audio direction); separate script, storyboard, character/world design and direction refinements when explicitly invoked; artwork prompts; procedural artwork/code generation; animation direction/motion generation; effects direction; AI audio/dialogue direction; scene composition; AI quality review; natural-language corrections; series planning and continuity. Dedicated image generation is separate, not implied by text provider. Local TTS, lip sync, presets, technical validation, rendering/export use no AI by default. Unified creative plan uses one selected route, not one request per subtask; overrides for individual refinements apply only when those tasks run independently.
## Header and jobs
Always-visible header near theme and notification controls: provider, model, reasoning, current process, status, real progress/elapsed; click opens details/settings. Idle explicitly shows configured default; multiple active jobs show count and expandable per-job details; local jobs labeled Local. Distinguish requested and actual reported model/reasoning; unknown when unavailable. Capture immutable resolved configuration at dispatch; settings changes apply to future jobs, never silently change running jobs. Show usage only when reported. Queued, running, waiting, limit reached, failed, completed and cancelled states integrated with universal progress.
## Requirements
- [ ] AI-01 Codex adapter
- [ ] AI-02 Claude Code adapter
- [ ] AI-03 OpenRouter Free adapter
- [ ] AI-04 Dynamic model/capability discovery
- [ ] AI-05 Global provider/model/reasoning defaults
- [ ] AI-06 Per-process overrides and inheritance
- [ ] AI-07 Capability-aware reasoning selector
- [ ] AI-08 Persistent settings and connection tests
- [ ] AI-09 Free-only catalog and dispatch pricing enforcement
- [ ] AI-10 Persistent active-provider header
- [ ] AI-11 Multiple-job provider details and idle/local labels
- [ ] AI-12 Immutable job routing snapshot and actual metadata
- [ ] AI-13 Token/image budgets and usage where available
- [ ] AI-14 Structured output validation, cache, selective regeneration
- [ ] AI-15 Single agent default, no silent fallback
- [ ] AI-16 Rate-limit/unavailable-model handling and targeted retry
- [ ] AI-17 Credential protection and redacted diagnostics
- [ ] AI-18 Local processing without AI calls
## Acceptance
Phase 1 header/settings shell; phase 2 adapters and routing; phase 8 full queue integration; phase 10 benchmark quality/usage. Test all three providers where credentials available, model discovery, supported/unsupported reasoning, inheritance, free-only rejection (including stale/unknown prices), limits, settings changes during active jobs, concurrent header states, local/idle states, no silent fallback, no fabricated usage. Live checks pending until authorized. Default model choices remain user-configurable; do not assume particular models are available or free.

## Visual Production V5 — AI and deterministic work

Codex, Claude Code and OpenRouter Free remain the supported creative-provider routes. Ask the planner for visible story changes and concise stable identity facts, not repeated production prose. AI-authored visual-state occurrence indices are normalized locally. Structural edits, prompt resolution, reference selection, preflight, generation recipes, visual review and artwork lifecycle require no mandatory provider call.

The preflight resource report sums only recorded input, output and reasoning token values by creative process and counts samples separately; absent usage stays unknown. Measured local original image times exclude derived matte copies and imported artwork. These records are not billing estimates, and no comparative token-saving claim is made without measured equivalent plans.
