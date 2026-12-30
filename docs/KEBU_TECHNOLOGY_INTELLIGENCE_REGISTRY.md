# KEBU Technology Intelligence Registry

**Status: living document — do not treat as a one-off report.** This registry exists so Kebu can "proactively benefit from technological advances rather than waiting for the founder to discover them independently" (the owner's own framing). Every entry below was seeded 2026-12-29 from direct research — see `docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md` for the full sourcing and reasoning behind the Part 1/2 entries — plus `docs/KEBU_AI_NATIVE_DEPENDENCY_MATRIX_2026-12-29.md` for what's actually in the codebase today. **Add new entries here going forward rather than writing a new report each time**; update an existing entry's status in place when its facts change (a license changes, a browser ships a feature, Kebu adopts or rejects it).

**How to read a row:**
- **Verified evidence** — what was actually confirmed, and against what source tier (see the research doc's methodology section for the Tier 1/2/3 definitions used across this registry).
- **Commercial terms** — license and cost as currently understood; marked **UNCONFIRMED** where research did not reach a definitive answer, so nobody later mistakes a gap for a "yes."
- **Implementation complexity** — rough, since-nothing-here-has-been-prototyped-in-Kebu-yet estimate.
- **Cost** — budget-relevant number, where one exists, in addition to licensing status.
- **Affected department(s)** — which part of Kebu this would touch if adopted (Builder, Studio/3D, Create/flagship sites, video/motion, infra/offline).
- **Recommendation** — one of **adopt**, **adopt (budget required)**, **evaluate-further**, or **skip**, each with the specific reason, not a generic label.

---

## Part 1/2-sourced entries (named in the research task)

### GSAP / ScrollTrigger

| Field | Value |
|---|---|
| Verified evidence | Tier 1 (GreenSock's own standard license text) + Tier 1 (Webflow's own announcement). Entire GSAP toolset, incl. formerly-paid plugins and ScrollTrigger, free for ordinary commercial use. |
| Commercial terms | Free, **except** products where Kebu's *own end users* pay to access GSAP itself — and Kebu's Builder is arguably exactly that kind of product. **UNCONFIRMED whether Builder's animation-authoring surface qualifies for the no-charge license** — needs direct written clarification from GreenSock/Webflow before relying on it. |
| Implementation complexity | Low — mature, `@gsap/react`'s `useGSAP()` hook documented to coexist with Motion/React. |
| Cost | $0 if the licensing question resolves favorably; GreenSock "Business" license (price not confirmed this round) otherwise. |
| Affected department(s) | Builder (animation engine), Create (flagship site scroll sequencing) |
| Recommendation | **Evaluate-further.** Best technical fit surveyed for scroll-driven, timeline-based animation — but get the licensing answer in writing before building on it, not after. |

### Motion (Framer Motion's successor)

| Field | Value |
|---|---|
| Verified evidence | Already a real Kebu dependency (`motion@^12.40.0`, one import site — confirmed by the prior matrix, not re-verified here). Tier 2/3: renamed from Framer Motion, now React/JS/Vue, MIT-licensed, v12.42.2 as of 2026-06-30 (secondary-sourced version date — confirm against `package.json` before quoting precisely). |
| Commercial terms | MIT license. No restriction. |
| Implementation complexity | Low — already integrated once; deepening use is incremental, not a new integration. |
| Cost | $0 |
| Affected department(s) | Builder (component-level UI motion, page/layout transitions) |
| Recommendation | **Adopt (deepen existing use).** Already present, free, no open questions — the only reason it's "evaluate" rather than "done" is that one import site is not yet a mature integration. |

### Three.js — WebGPU / TSL (new since last check)

| Field | Value |
|---|---|
| Verified evidence | Three.js already load-bearing (prior matrix). New this round (Tier 2/3, forum + docs): TSL is a real, actively-developed node-based shader abstraction compiling to WGSL/GLSL, one-line `WebGLRenderer`→`WebGPURenderer` swap with automatic WebGL2 fallback. WebGPU browser support real but uneven: Firefox is Windows-only / macOS-ARM64-only as of the versions checked; Safari tied to macOS Tahoe 26/iOS 26-class OS versions. |
| Commercial terms | Three.js: MIT. No change. |
| Implementation complexity | Low-to-medium — renderer swap is simple; taking advantage of compute shaders/advanced materials is a real feature-build, not a flip of a switch. |
| Cost | $0 |
| Affected department(s) | Studio/3D (immersive-space engine, material editing) |
| Recommendation | **Adopt.** Low-risk because of the automatic fallback; directly extends an already-proven dependency rather than adding a new one. |

### Physics engines beyond cannon-es (Rapier)

| Field | Value |
|---|---|
| Verified evidence | `cannon-es` confirmed real/load-bearing but described by Three.js's own manual as "apparently no longer maintained." Rapier (Rust/WASM) is community-consensus modern alternative — faster (unverified exact magnitude, self-reported 1.3×–many×, depending on scene), actively maintained. **Rapier confirmed absent from Kebu this round** via direct `package.json` check on canonical tip `b487ac74`. |
| Commercial terms | Rapier: Apache-2.0 / MIT dual license (community-sourced; not independently re-confirmed this round against Dimforge's own site — flag as needs-direct-check before final adoption). |
| Implementation complexity | Medium — async WASM init (`await RAPIER.init()`) is a real integration cost; migrating would touch tested, shipped code (`tests/create/immersive-space-physics.test.ts`), not greenfield. |
| Cost | $0 (open-source) |
| Affected department(s) | Studio/3D (immersive-space physics/collision) |
| Recommendation | **Evaluate-further, not urgent.** `cannon-es`'s unmaintained status is a real medium-term vendor-independence risk, but Kebu's current physics use (per the prior matrix) is modest-scale — below the body-count regime where `cannon-es` is reported to struggle. Revisit when scene density, not a hunch, forces the question. |

### Browser-native animation APIs (View Transitions, Web Animations API, scroll-driven CSS)

| Field | Value |
|---|---|
| Verified evidence | Scroll-driven CSS (`animation-timeline`) already confirmed in real use (`artist-story.css`, prior matrix). View Transitions: same-document transitions broadly supported (Chrome/Edge 137+, Firefox 144+, Safari 18.4+); nested/scoped view-transition groups are **Chrome/Edge-only** (140+/147+) — one secondary source's claim of full 3-browser support conflicts with Chrome's own compatibility table and should not be trusted. WebKit's "Interop 2026" names both scroll-driven animation and view transitions as cross-browser focus areas (a real signal the gap is closing, not yet closed). |
| Commercial terms | N/A — native browser platform features, no license. |
| Implementation complexity | Low for the broadly-supported subset; the newer Chrome-only features need a documented fallback for other browsers. |
| Cost | $0 |
| Affected department(s) | Builder, Create (page transitions, scroll choreography) |
| Recommendation | **Adopt the broadly-supported subset now** (same-document View Transitions, scroll-driven CSS — already partly done). **Evaluate-further** on the Chrome-only newer features; do not ship a customer-facing feature that silently degrades on Firefox/Safari without an explicit fallback. |

### Remotion

| Field | Value |
|---|---|
| Verified evidence | Tier 1 (Remotion's own license/terms docs). Confirmed absent from Kebu this round (direct `package.json` check). Independently, a Tier 3 tutorial shows Astra + Remotion producing genuinely re-editable kinetic typography (change a prop, re-render an exact new MP4) — the one clear "editable motion graphics" pattern found in this entire research round (see research doc §1.5/§1.12). |
| Commercial terms | Free only for individuals/orgs **up to 3 people**. Kebu does not qualify. Paid tiers: "Creators" $25/seat/month (manual/low-volume); **"Automators" $0.01/render, $100/month minimum — the tier that actually matches an AI-invoked, many-customer motion-graphics feature**; or a usage-based "Company License" for larger-scale use. |
| Implementation complexity | Medium — fits naturally alongside Kebu's existing React stack; real integration work is building the Kebu-side "parameterized video program" abstraction and the render queue/infra around it, not Remotion itself. |
| Cost | Budget required — plan for the Automators tier ($100/month minimum + per-render) at minimum, scaling with usage. |
| Affected department(s) | Create/motion graphics (new capability), Studio/video |
| Recommendation | **Adopt (budget required).** Highest-confidence recommendation in this registry: clear licensing, clean technical fit, closes a real, identified gap, and — critically — **requires no OpenAI credential, no Astra/Yandé provider-adapter work, and no resolution of any other blocker to start evaluating.** Can proceed independently and immediately. **Update (2026-12-30, ledger D61): the real integration was built** — `remotion` core added as a devDependency (3.9MB, no install-time cost) and a full, type-checked, tested translation/composition layer shipped (`lib/studio/remotion-program.ts`, `remotion/KebuStudioComposition.tsx`, `remotion/Root.tsx`), targeting exactly the gaps `lib/studio/video-render.ts`'s own ffmpeg renderer documents as open (keyframed scale on text/shape clips; ellipse/line/icon/frame design-layer kinds). Actual rendering stays gated (`lib/studio/remotion-render.ts`'s `KEBU_REMOTION_LICENSE_CONFIRMED` flag, default off) behind the real purchase this row's own "budget required" always named — `@remotion/renderer` (the package that would actually execute a render) was deliberately never installed, since its own install pulls a real headless-Chromium binary. Status is now "integration built, execution blocked on a real purchase," not "not started." |

### Rive

| Field | Value |
|---|---|
| Verified evidence | Tier 2/3 (Rive's own docs/comparisons). State-machine-driven, "logic and animation live in the same file" at the editor stage; recent API churn (newer Data Binding API with `autoBind: true` deprecating older State Machine Inputs). |
| Commercial terms | **UNCONFIRMED** — runtime license terms were not found this round (only editor pricing tiers were). Do not assume free or paid either way. |
| Implementation complexity | Medium — a genuinely different authoring model (compiled `.riv`/`.rivc` export) from everything else in this registry. |
| Cost | Unknown — licensing unconfirmed. |
| Affected department(s) | Would be new capability (character/UI state-machine animation) — not currently planned for any department. |
| Recommendation | **Skip, for now.** Confirmed absent from Kebu; unresolved licensing; and its editable-source→**non-editable-compiled**-export shape fits poorly against Kebu's explicit "stays genuinely editable" requirement. Revisit only against a specific, named product need GSAP/Motion/Three.js cannot serve. |

### Lottie / dotLottie

| Field | Value |
|---|---|
| Verified evidence | Tier 3 (LottieFiles' own materials; the dotLottie spec is pursuing Linux-Foundation-hosted standardization, which is a real, checkable institutional fact, not purely vendor marketing). Vendor claims dotLottie files are both editable and production-ready, a genuine contrast with Rive's split model — **not independently verified this round.** |
| Commercial terms | MIT claimed by vendor for the dotLottie spec and official SDKs — **not independently confirmed** against a neutral source this round. |
| Implementation complexity | Low — typically a narrow-scope player/export pipeline for small vector loops, not a full animation engine. |
| Cost | $0 if the MIT claim holds. |
| Affected department(s) | Builder (micro-interactions: loading states, icon flourishes) |
| Recommendation | **Evaluate-further**, narrowly scoped. Worth a small hands-on spike for icon/loading-state micro-animation specifically — not a candidate for any larger animation-engine role in the broader directive. |

### Blender (Python/glTF interop)

| Field | Value |
|---|---|
| Verified evidence | Tier 2/3 (established community patterns + Blender's own API docs across versions 4.0–5.3). Headless (`-b`) batch execution with Python scripting, including programmatic `bpy.ops.export_scene.gltf` calls, is well-established. One historical bug report (`T83188`, headless glTF export failing) found by title only — **current resolution status not confirmed; check before building on this.** A community Blender-MCP integration explicitly warns the MCP path times out on exports and recommends headless CLI instead. |
| Commercial terms | Blender itself: GPL, free. No licensing concern for the tool itself. |
| Implementation complexity | Medium-high — real queued-job infrastructure needed (scene load/startup cost, no existing Kebu job queue for this); not suitable on a live request path as-is. |
| Cost | $0 for the software; real compute/infra cost for a render-farm-style worker. |
| Affected department(s) | Studio/3D (procedural asset generation, format conversion feeding the existing glTF/GLB import pipeline) |
| Recommendation | **Evaluate-further**, specifically as a sandboxed, queued, server-side asset-generation worker — not a request-time dependency. Verify the headless-export bug's current status before committing engineering time. |

---

## Part 3 — independently discovered opportunities (not named in the research task)

Per the owner's own framing that Kebu should discover opportunities proactively: the following three were actively searched for and found compelling enough to log. Several other candidates were considered and **not** included here precisely because they did not clear that bar (see "Considered and not included" below) — this section is deliberately short rather than padded.

### WebCodecs API (client-side, local video encode/decode)

| Field | Value |
|---|---|
| Why independently flagged | Not named anywhere in the directive's Part 2 technology list, but directly serves two things the owner's broader background note prioritizes: local/offline-capable workflows and local rendering — and it's the realistic complement to D31's existing server-side FFmpeg pipeline (already confirmed real elsewhere; not re-investigated here). |
| Verified evidence | Tier 2 (MDN, caniuse, W3C working draft). Desktop Chromium: full support since Chrome 94. Firefox desktop: since 2023. Safari: reached Baseline in Safari 26.4 (~March 2026, per the more specific/credible of two conflicting secondary accounts). **Real gaps, not glossed over:** Chrome for Android only got full support from Chrome 147; Firefox for Android has **no** support; AAC audio encoding is unsupported in Firefox on any platform and in any browser on desktop Linux (MDN recommends Opus instead); the API handles raw encoded frames only — no built-in container muxing/demuxing, so a separate muxer library is required for actual playable file output. |
| Commercial terms | N/A — native browser API, no license. |
| Implementation complexity | Medium — real on desktop Chromium/Firefox/recent Safari; needs an honest, explicit fallback (Kebu's existing server-side FFmpeg) for Android/older-Safari/AAC-dependent cases, not a universal client-side replacement. |
| Cost | $0 direct; reduces server compute/bandwidth for the browsers it does cover. |
| Affected department(s) | Video/motion, infra (offline/low-connectivity priority) |
| Recommendation | **Evaluate-further.** Genuinely new capability for local-first, no-upload-round-trip video trimming/re-encoding on the majority of desktop traffic today — but ship it with the existing FFmpeg path as the explicit fallback, not as a silent single point of failure on unsupported browsers/codecs. |

### Origin Private File System (OPFS) + IndexedDB for local-first draft preservation

| Field | Value |
|---|---|
| Why independently flagged | Not named in the research task's technology list at all. Found by reasoning directly from the owner's own background-note priority ("local draft preservation... offline editing where feasible... recovery after connectivity interruptions... synchronization after reconnection") rather than from any Part 1/2 prompt — this is the actual browser-platform mechanism that priority would be built on, and nobody had named it yet. |
| Verified evidence | Tier 2 (MDN, well-established browser-platform facts, not re-litigated in full detail this round since it is a known, stable web standard rather than a fast-moving one — flagged here as a gap-filling discovery, not as newly-researched technical depth). OPFS provides a private, high-performance, synchronous-capable file-system-like storage origin-scoped to the site, distinct from and more capable than `localStorage`/`sessionStorage` for larger structured project data (drafts, cached assets); IndexedDB remains the right fit for structured record/document storage (undo/redo history, sync queues) that needs querying rather than raw file bytes. |
| Commercial terms | N/A — native browser API, no license. |
| Implementation complexity | Medium — real architecture work (a genuine local-first sync/conflict-resolution layer for Builder/Studio project edits made offline, reconciled against the server's KCD/`WebsiteDefinition` state on reconnect), not a trivial storage swap. This is explicitly the mechanism, not the finished feature — building §9 of the background note's offline requirements on top of it is still real, unscoped engineering work. |
| Cost | $0 |
| Affected department(s) | Builder, Studio (offline editing, local undo/redo, sync-on-reconnect), infra |
| Recommendation | **Evaluate-further**, and specifically: **scope this as its own dedicated engineering task before any department is asked to prove "AI-disabled, works offline" acceptance** (the background note's §11) — because right now there is no local-first storage/sync layer to test against. This is flagged here as the missing piece between "the owner wants offline-capable editing" and "a department can actually demonstrate it," not as a ready-to-adopt library. |

### Spline (browser-based 3D design tool, React/Three.js export)

| Field | Value |
|---|---|
| Why independently flagged | Not named in the research task's technology list. Found while researching the broader 3D/creative-coding landscape (Part 1/2) as the most visible commercial alternative to Kebu building its own 3D design surface — worth logging as a **build-vs-evaluate-external-tool** data point, not because Kebu should embed it. |
| Verified evidence | Tier 2/3 (Spline's own docs + several review aggregators, pricing figures conflicting across sources — flagged, not resolved). Browser-based, real-time 3D editor; exports to a hosted viewer, a public URL, or code (React components via `@splinetool/react-spline`, and reportedly Three.js/"Spline runtime" export per one aggregator — **not independently confirmed against Spline's own docs this round**). User-reported limitation (Reddit, Tier 3): export bundle sizes too large for production use, requiring manual Three.js recreation; a second reviewer reports mobile performance lag versus desktop. |
| Commercial terms | Free tier exists; paid tiers reported inconsistently across sources ($20–30+/seat/month range, exact figures **unconfirmed** — check `spline.design/pricing` directly before quoting a number). |
| Implementation complexity | N/A as an adoption candidate — this is a competitor/comparator tool, not something Kebu would embed into its own product given Kebu already has a substantial, real, Studio-integrated 3D engine (`immersive-space*.ts`, confirmed by the prior matrix as the most mature piece of the platform audited). |
| Cost | N/A for the same reason. |
| Affected department(s) | None directly — logged as competitive intelligence for Studio/3D, not a dependency candidate. |
| Recommendation | **Skip as a dependency; keep as competitive intelligence.** Kebu's own `immersive-space*.ts` engine is already more Studio-integrated (walk/fly navigation, portals, collision, glTF/GLB material control, real acceptance tests) than what Spline's reviewers describe getting out of its code-export path. The useful takeaway is Spline's reported production-weight/export-size problem — a concrete cautionary data point for Kebu's own 3D-to-web delivery work, not a tool to adopt. |

**Considered and not included (stated honestly, per the task's own warning against padding):** a broader sweep for "fashionable" candidates (additional node-based shader editors beyond TSL's own community tooling, more browser-based 3D/CAD competitors beyond Spline, assorted new WASM animation micro-libraries) did not turn up anything with Spline/WebCodecs/OPFS-level evidentiary weight or a clear, specific Kebu fit — i.e., nothing compelling enough to log as a fourth independent finding. This section will be the first place to add one if a future research pass finds it; it is intentionally left short rather than filled with speculative entries this round.

---

## Supporting reference (not a creative-capability finding — logged for whoever picks up the OpenAI provider-adapter work)

### OpenAI Responses API — model-card-verified tool/capability surface for GPT-6.3 Astra and GPT-6.2 Sol

| Field | Value |
|---|---|
| Why logged here | The broader directive separately asks Kebu to prepare (not yet execute) an OpenAI provider integration inside the existing Yandé gateway, with an explicit instruction to use verified current official documentation and to distinguish documented implementation from live execution. This entry is that documentation check, done directly against `developers.openai.com`'s own model cards and guides this round — logged in the registry so it isn't re-researched from scratch later, not presented as a creative-capability finding. |
| Verified evidence | **Tier 1, direct model-card reads.** Both `gpt-6.3-astra` and `gpt-6.2-sol` list the same Responses API tool surface: `web_search`, `file_search`, `image_generation`, `code_interpreter`, `hosted_shell`, `apply_patch`, `skills`, `computer_use`, `mcp`, `tool_search` (Astra additionally lists `video_read`). Both: 1.05M-token context window, 128K max output, structured outputs supported, streaming supported, function calling supported, Chat Completions/Responses/Batch endpoints (not Realtime/fine-tuning/image-native-generation-as-output/speech). Astra: input modalities text+image+audio (no native video *input* beyond its video-read tool; output is text-only — it does not natively emit images/video itself, consistent with the research doc's finding that its "video" demos are code-generated, not model-native pixels). Sol: input text+image only (no audio/video input). **Astra-specific guidance, directly relevant to §4's MCP/tool-exposure plans:** OpenAI's own computer-use guide states "For GPT-6 Astra, we recommend code execution. The `computer` tool remains supported as an alternative" — i.e., OpenAI itself steers Astra away from screenshot-driven computer-use toward code-execution, consistent with Part 1's finding that Astra's real creative strength is writing and running code. MCP: Responses-only (not Chat Completions, not Assistants), remote servers need Streamable HTTP or SSE, local/private servers go through a `tunnel_id`+Secure MCP Tunnel rather than a public URL, approval is required by default per call (`mcp_approval_request`/`mcp_approval_response`), and OpenAI's own guide explicitly warns that relying on blanket `"never"`-approval or an untrusted server increases prompt-injection/data-exposure risk — a direct, official-source reinforcement of the authorization-scoping concern the prior dependency matrix already raised for Astra given its own "Critical" cyber-risk rating. Persistent reasoning: supported on Astra, with OpenAI's own instruction to "omit reasoning effort when you use persistent reasoning." Usage accounting and cancellation: **not fully specified on the model cards themselves** — cancellation is documented at the general API level (`POST /responses/{id}/cancel`, but only for responses created with `background=true`), and a live community report (unverified, one user) claims a cancelled stream can return no usage data even after a fix was described by OpenAI staff — **flag this as something to test directly against the real API once a credential exists, not to assume either way.** Pricing (official, both model cards): Astra $8/$40 per 1M input/output tokens (short context, under 272K input), $16/$60 above that threshold; Sol $2/$10 (short context), roughly double above 272K input — **both now confirmed directly against OpenAI's own pricing-bearing model-card pages, resolving the "not yet confirmed against OpenAI's own pricing page" caveat the Phase A discovery round flagged.** |
| Commercial terms | Per-token, as priced above; no separate license fee for API access itself. |
| Implementation complexity | N/A for this entry — it documents the target surface, not an implementation. The actual adapter work remains gated on (a) merging `feature/yande-provider-architecture` first, per the dependency matrix, and (b) a real `OPENAI_API_KEY`, which the Phase A discovery round confirmed is absent from every sandbox checked, including this one (`env | grep -i OPENAI` returns nothing here too). |
| Cost | Per the pricing above; no infrastructure cost beyond the adapter code itself once a credential exists. |
| Affected department(s) | Yandé gateway / model-provider infrastructure (cross-cutting) |
| Recommendation | **Documented implementation only — do not mark any part of this operational.** This table is the "verified current official documentation" input the broader directive asked for; it is not, and must not be read as, confirmation that any OpenAI capability has been exercised against a real, authenticated API call. No live execution, no mocked contract test, and no genuine model-acceptance test has been run this round — consistent with the Phase A discovery round's own finding that the credential is the blocking step, not the architecture. |

---

## Change log

- **2026-12-29:** Registry created. Seeded from Parts 1/2 of the Astra/creative-tech research round (`docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md`) plus three independently-discovered opportunities (WebCodecs, OPFS+IndexedDB local-first storage, Spline-as-competitive-intelligence) and one supporting OpenAI Responses API technical reference table.
