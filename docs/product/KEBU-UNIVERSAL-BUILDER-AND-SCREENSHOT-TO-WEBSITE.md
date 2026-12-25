# Kebu — Universal Builder Capabilities & Screenshot-to-Website Launch Requirement

Recorded 2026-12-25, verbatim owner directive. This is a requirements document, not a completion claim — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` for what is actually built, and `docs/KEBU_IMPLEMENTATION_QUEUE.md` (item #10) for current status.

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

## 3. Sequencing

Per the owner's explicit instruction: add this to the authoritative queue in the appropriate order, preserve all existing work, do not duplicate infrastructure, do not interrupt the batches currently in progress, and do not authorize additional spending or deployment. See `docs/KEBU_IMPLEMENTATION_QUEUE.md` item #10 for current status and priority placement relative to the other queued batches.
