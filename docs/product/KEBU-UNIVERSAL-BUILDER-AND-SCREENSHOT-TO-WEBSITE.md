# Kebu — Universal Builder Capabilities & Screenshot-to-Website Launch Requirement

Recorded 2026-12-25, verbatim owner directive, extended the same day with the **Visual Reference Intelligence** acceptance requirements (§3-7 below) as an explicit addition to the existing Build It For Me / Reference Intelligence work already recorded in `docs/KEBU_IMPLEMENTATION_QUEUE.md` item #5 and audited in `docs/KEBU_COMPLETION_REGISTRY.md` §23. This is a requirements document, not a completion claim — cross-reference the registry for what is actually built, and the queue (item #10) for current status.

## 1. OUEST is an acceptance project, not a bespoke implementation

OUEST has a separate site brief (`AGENTS.md`) but, as of this directive, **no code, no branch, no commit exists for it anywhere in this repository** (checked: `git branch -r`, `git log --all --grep`, both empty). There is nothing bespoke to unwind.

The binding rule going forward, for OUEST and for every future flagship/acceptance site: **any creative or functional capability built while constructing it must be a genuine, general-purpose Kebu Builder/Studio capability, exposed to every ordinary customer across every industry — never an OUEST-exclusive component, route, or hardcoded design.** This is the same discipline already enforced for the five Stage 2 flagship sites (every real gap found there was fixed as a shared platform mechanism — `ownerSiteNav`, the `kdirection-home` flight schema, the KcdDocument↔CanvasDocument translator — never a site-specific hack). OUEST does not get a different standard.

When OUEST is eventually built, it is verified the same way May Lècor/K-Direction/NDAOAN House/DKLNS/For The Mayjor Good were: recover-and-compare existing assets first, use real Builder/Studio/3D tools, fix underlying gaps at the root, real tests, real browser verification.

## 2. Mandatory launch requirement: screenshot-to-website generation

This is a **launch acceptance gate for Kebu Builder and Build It For Me — not an optional future enhancement.** Kebu does not launch Builder/Build It For Me without it working, verified, across multiple industries.

### 2.1 Inputs supported

- A single screenshot or multiple screenshots (e.g. a full multi-page reference)
- Desktop and mobile reference images
- Hand-drawn or digital sketches/wireframes
- Screen recordings (a captured interaction sequence, not just a static frame)
- Visual inspiration boards (moodboard-style multi-image references)
- Accompanying natural-language instructions, alongside any of the above (not a replacement for the visual reference — both inputs are read together)

### 2.2 Output requirement — the core non-negotiable

Output must be a **functional, responsive, natively editable Kebu website** wherever the underlying capability is supported by the real document model (`KcdDocument`/Builder's native primitives) — meaning real sections/layers/text/images/parallax/interactions, editable afterward exactly like a manually-built page, not a static reproduction.

**Explicitly forbidden as a substitute:**
- Flattening the reference into a background image with text/buttons floated on top
- Producing something that looks visually convincing in a screenshot of its own output, but has no real interactive/editable structure underneath

Where a referenced effect genuinely cannot yet be represented natively (e.g. an effect with no Builder primitive at all), the generator must say so explicitly and degrade to the closest real, editable approximation — never silently fake it with an image. This is the exact same "disclose the gap, don't fabricate" discipline already established throughout Stage 2 and the Studio department batches.

### 2.3 Shared infrastructure, not a parallel pipeline

Manual Builder, screenshot-to-website generation, and Build It For Me **must share the same underlying creative infrastructure** — the same document model, the same primitive registry, the same ops/transaction engine, the same renderer. A screenshot generator that produces its own separate document shape (or that can't be opened and edited in the ordinary Builder editor afterward) does not satisfy this requirement.

Customers must be able to move freely between manual editing, AI-assisted editing, and full AI (re)generation **at any point in a project's lifecycle** — start from a screenshot, hand-edit the result, ask Yandé to regenerate one section, hand-edit again — without the project ever becoming locked into one mode or losing what a human already edited.

### 2.4 Verification requirement

**OUEST alone is not sufficient evidence.** This must be verified through multiple independent projects spanning at least fashion, hospitality, entertainment, and retail (plus any other industries naturally covered along the way), each a genuinely different reference (not the same template reskinned), each independently demonstrating:

- Real visual-editor controls over the generated output (selection, inspector fields, the same controls a manually-built page has)
- Persistence (save, reload, reopen — the generated structure survives exactly like any other Builder project)
- Reusable components (a generated element can be saved/reused the same way a manually-built one can)
- Interactions (click/hover/scroll behaviors genuinely wired, not just visually implied)
- Responsive rendering (the generated layout actually reflows across breakpoints, not just at the reference's own captured size)
- Portal permissions (where the reference implies gated/member content, real access control — not a cosmetic lock icon)
- Functional business workflows (where the reference implies commerce/booking/forms, a real working flow through Kebu's own systems — JOKO for payments, never a parallel payment path)

### 2.5 Mandatory acceptance-test content when this item's implementation begins

Confirmed, binding addendum: when queue item #10 moves from "recorded" to active implementation, its acceptance tests must include actual customer-facing scenarios using **complex visual references** (not simple single-section mockups), **multiple screenshots** as one combined reference (per §3's multi-reference combination mode), **interactive portals** (gated/permissioned sections, not just public pages), **immersive environments** (the real 3D/`immersive-space` engine, not a flat image standing in for one), and **video-based animation references** (a screen recording whose implied motion must be reconstructed as real native parallax/interaction, not a baked video loop). A test suite that only exercises a single static screenshot of a simple marketing page does not satisfy this requirement, however cleanly it passes.

## 3. Visual Reference Intelligence — expanded input/recreation scope

Expands §2.1 with the full input and recreation-mode list the owner specified:

**Inputs:** screenshots, photographs, sketches, wireframes, hand-drawn or digital, videos (screen recordings and otherwise), website URLs, design files (e.g. Figma/Sketch-style source), other source files, and **authorized TAAR inspiration boards** (through TAAR's own authorized-account-connection path — see §6; never a direct scrape).

**Recreation modes, all required, not just raw copy:**
- Reference recreation, where authorized (the owner/customer has rights to reproduce what they uploaded)
- Original inspiration (draw on a reference's mood/structure without reproducing it)
- Selective extraction (pull one element — a hero layout, a color treatment, a nav pattern — out of a larger reference, not the whole thing)
- Multiple-reference combination (synthesize from several uploaded references at once, not just the first one)
- Redesign (modernize/restructure a reference, not just clone it)
- Rebranding (recreate a reference's structure with the customer's own brand identity substituted in — reuse Brand Brain, see §6)
- Animation (reconstruct or infer motion/interaction behavior implied by a screen recording or video reference, using the real native parallax/motion/interaction engine, never a baked video loop standing in for it)

**Competitive benchmark:** Vercel v0's screenshot-to-website workflow is the explicit minimum bar for the single-screenshot case. Kebu's output must be at least as capable there, while also being natively editable in the real Builder document model the moment generation finishes (v0's own output is not itself the standard to copy mechanically — the editability requirement in §2.2-2.3 is Kebu's own, stricter bar).

### 3.1 The Yandé analyze → reconstruct → render → inspect → correct loop

This is the core new capability this directive adds, and it is a real agentic verification loop, not a single generation call:

1. **Analyze** the visual reference(s) (and any accompanying natural-language instruction) via Yandé's real multimodal input.
2. **Reconstruct** native, editable Builder components from that analysis — real `KcdDocument` primitives, built the same way a manual edit or any other Yandé-generation path builds them (§2.3's shared-infrastructure requirement applies here specifically).
3. Use **Kebu Code** where appropriate — i.e. where the reference implies behavior better expressed as a real, sandboxed, reusable component (per the existing Kebu Code reusable-component work) than as a static primitive tree.
4. **Render the result in a real browser** (the same real-Chromium verification discipline already used throughout this session's own agent work — not a DOM-only or static check).
5. **Inspect it visually** — compare the rendered result against the reference.
6. **Iteratively correct defects** found during that inspection, looping back through reconstruction until the result is a faithful (or deliberately-scoped, disclosed) match.

Step 4-6 is the genuinely new piece: Yandé must be able to look at its own generated output the way a human QA pass would, not just trust that a correct-looking prompt produced a correct-looking result. **Do not simply embed the uploaded screenshot as the website, and do not flatten the generated design into a static image** — this restates and strengthens §2.2's existing prohibition.

## 4. Manual editing and conversational revision

Generated output must support:
- **Manual editing** through the ordinary Builder editor, exactly like any hand-built page (restates §2.3).
- **Conversational revision** — the customer can ask Yandé for a targeted change in plain language.
- **Individual-element selection and targeted correction** — select one specific generated element (a button, a section, an image) and ask for a change scoped to it, **without unnecessarily regenerating the entire project.** A conversational edit that silently rebuilds the whole page (losing other, unrelated manual edits already made) fails this requirement even if the requested change itself is correct.

## 5. Extend Reference Intelligence across Studio

The same shared Reference Intelligence architecture (analyze a visual reference → reconstruct native, editable structure → use Kebu Code where appropriate → render and visually verify → iteratively correct) must extend beyond Builder websites into Studio's own disciplines: graphic design, presentations, magazines, books, product photography, advertising, fashion, packaging, film creative direction, lighting, set design, and hair and makeup. This is explicitly the same engine reused across surfaces, not a second implementation per discipline — see §7.

## 6. Cross-system connections

Reference Intelligence must connect to: **Brand Brain** (so a reconstruction can be rebranded with the customer's own real identity, per §3's "Rebranding" mode), **Creative Review** (so a reconstruction enters the same approve/reject/targeted-rework review flow as any other generated creative work), **Creative Taste Lab** (so a customer's accumulated preferences inform future reconstructions), **Creative Archives** (so references and their reconstructions are retained with attribution), **Aesthetics** and **Assets** (per the existing binding distinction — Aesthetics is website designs only, Assets is reusable creative resources only; a Reference Intelligence output is classified into the correct one, never both informally), and **TAAR** (as the authorized-inspiration-board source named in §3 — Kebu must work fully without a TAAR connection; TAAR is never built inside this repository, per `AGENTS.md`).

## 7. Audit first — reuse, do not duplicate

**Before building any of §3-6, audit what already exists.** Real, already-shipped infrastructure this directive must reuse, not reimplement:
- The shared Yandé gateway (`lib/yande/gateway.ts`) and its existing multimodal `images` input, already used by 9+ callers.
- `lib/create/reference-images.ts` — the existing Build It For Me reference-image fetcher, which already enforces a real trusted-hosts allowlist (Kebu's own storage only, never arbitrary URLs) and bounded size/type checks. The new "website URL" input type in §3 means fetching *a reference site's rendered appearance*, which is a materially different operation from this file's job (fetching an owner's own uploaded image) — build that as its own capability if genuinely needed, but do not weaken this file's existing trust boundary to do it.
- The full Build It For Me / Reference Intelligence / Site Director audit already recorded in `docs/KEBU_COMPLETION_REGISTRY.md` §23 (and the Kebu Code / Builder-Studio embed integration in §29-30) — read it before assuming something is missing.
- The native parallax/motion/interaction engine (`docs/KEBU_IMPLEMENTATION_QUEUE.md` item #4) for §3's "Animation" recreation mode — never a second motion system.
- Kebu Code's reusable-component work (queue item #5, §E) for §3.1 step 3.

**Clearly distinguish, in every report on this work, locally-tested functionality (real browser/unit tests against a simulated or mocked provider) from live-AI-provider-verified functionality (an actual paid-API call confirmed to produce a correct result)** — the same discipline already enforced everywhere else in this queue; do not blur the two.

## 7.1 Expanded scope, recorded 2026-12-25 (owner directive, same track — not a new system)

The Visual Reference Intelligence track must explicitly cover, beyond the single-page/single-screenshot case already specified:

- **Video references** — not just a static frame; the implied motion across the whole recording.
- **Motion reconstruction** — rebuilding that implied motion as real native parallax/interaction (restates and strengthens §3.1's existing requirement; never a baked video loop standing in for real motion).
- **Spatial intelligence** — understanding a reference's implied 3D/spatial structure (depth, layout, an implied room or environment), not just flat 2D composition, so the reconstruction can genuinely use the real `immersive-space` 3D engine where a reference calls for it.
- **Interactive storytelling** — a reference's implied narrative/interactive sequence (entrance → exploration → arrival, a guided path through content), not just a static page layout.
- **Connected scenes** — multiple reconstructed scenes/pages that genuinely link and flow into one another, not isolated single-page outputs.
- **Functional workflows** — where a reference implies a real business process (registration, checkout, a personalized document), the reconstruction must produce a genuinely functional version of that workflow through Kebu's own real systems (JOKO for payments, the real document-generation/registration capabilities named in the K-Direction universal requirement below), never a cosmetic stand-in.

**Customers must be able to extract, customize, reuse, and combine these capabilities to invent completely different experiences** — none of this is reference-specific. A capability built while reconstructing one reference (an entrance sequence, a motion-reconstruction technique, a connected-scene flow) must be a genuine, reusable Builder/Studio primitive or preset a customer can apply to their own, unrelated concept — the same "never hardcode a site-specific capability" discipline already enforced throughout this queue.

**Audit existing infrastructure before implementing anything new** — read §7's existing audit-first list, plus the native parallax/motion/interaction engine, the `immersive-space` 3D engine, and the Creative Director/board work (queue #6) before building a second mechanism for any of the above.

## 8. Flagship website status — sequence not abandoned

As of this directive, **all five Stage 2 flagship websites are complete at the library/template level and consolidated**: May Lècor → K-Direction → NDAOAN House → DKLNS → For The Mayjor Good, built and verified strictly in that order, merged into `work/kebu-creative-integration-candidate` via a real merge commit (`ab86faee`, then carried forward). See `docs/KEBU_IMPLEMENTATION_QUEUE.md` item #2 for the full per-site evidence table. The original implementation sequence was followed, not abandoned: Stage 1 → the five flagship sites in the owner's own specified order → the subsequent Studio-department batches (items #5-9) now in progress. This directive's own requirements are queued as item #10, after the batches already in progress, per the owner's explicit "do not interrupt current batches" instruction.

## 9. Sequencing

Per the owner's explicit instruction: add this to the authoritative queue in the appropriate order, preserve all existing work, do not duplicate infrastructure, do not interrupt the batches currently in progress, close deferred dependencies before starting new ones where practical, avoid duplicate agents, and do not authorize additional spending or deployment. See `docs/KEBU_IMPLEMENTATION_QUEUE.md` item #10 for current status and priority placement relative to the other queued batches.
