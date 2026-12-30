# OUEST — Advanced Interactive Editorial Commerce Acceptance Gate

Recorded 2026-12-25, verbatim owner directive. This is a requirements document, not a completion claim — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` for what is actually built, and `docs/KEBU_IMPLEMENTATION_QUEUE.md` (item #11) for current status.

**Business-identity correction, recorded 2026-12-30, verbatim owner directive (supersedes §2's "magazine" framing below wherever it reads as OUEST designing/making its own fashion line):** OUEST is **not** a fashion brand or a fictional luxury fashion label. OUEST is a **luxury multi-brand fashion retailer and department store**, comparable in business model to NET-A-PORTER and Saks Fifth Avenue, while maintaining its own distinctive African-rooted identity and creative direction. Its purpose is to discover, curate, showcase, promote and retail products from multiple designers, fashion houses, independent brands and artisans — not to design or manufacture its own collection. OUEST's editorial content (the "living interactive luxury fashion magazine" experience described below) may legitimately explore fashion, craftsmanship, textiles, cultural heritage, designers and the origins of products it curates; it must never misrepresent traditional or third-party craftsmanship as OUEST's own creation, and must never fabricate artisan relationships, endorsements, provenance or commercial arrangements that do not exist. Original OUEST editorial/graphic work (e.g. the Studio spread's original composition) must remain clearly distinguishable from the traditional or third-party cultural/designer work it sits alongside. The six-portal architecture below (The House, Client Portal, Buying Room, Designer Studio, Atelier Workroom, Maker Origins) is unchanged by this correction and remains authoritative.

## 0. Recovery findings (checked before any of this was written)

OUEST has a separate site brief (`AGENTS.md`), but as of this directive **no code, branch, or commit exists for it anywhere in this repository** (`git branch -r`, `git log --all --grep=ouest`, both empty — re-confirmed from `docs/product/KEBU-UNIVERSAL-BUILDER-AND-SCREENSHOT-TO-WEBSITE.md` §1). There are no "original OUEST specifications and existing project assets" to recover inside this codebase. If such specifications or assets exist outside this repository (design files, briefs, reference material the owner holds elsewhere), they must be supplied before implementation begins — this queue does not fabricate them. This is the same "recover before building" discipline used for every flagship site, applied honestly to a project that recovers to nothing yet.

## 1. OUEST is a sixth flagship acceptance project

OUEST is added as an additional flagship acceptance project for Kebu Builder, Studio, Build It For Me, and Yandé — **after**, not instead of, the original five (May Lècor → K-Direction → NDAOAN House → DKLNS → For The Mayjor Good, all complete and consolidated — see queue item #2) and **after** the batches currently in progress under items #5-7. Per the owner's own repeated rule: **no OUEST-specific functionality may be hardcoded into Builder.** Every new creative capability built while constructing OUEST must be reusable by other customers across other industries — the same discipline already proven on the five flagship sites, where every real gap was fixed as a shared platform mechanism, never a site-specific hack.

## 2. What OUEST must be

A living, interactive **luxury multi-brand fashion retailer and department store, expressed as an editorial magazine-style commerce experience** (per the 2026-12-30 business-identity correction above: OUEST curates and retails real designers'/houses'/artisans' products under its own African-rooted editorial identity — it does not design or manufacture its own fashion line) — explicitly **not** a conventional flat storefront, and explicitly **not** a flattened digital magazine (a PDF-like page-image viewer with no real interaction underneath).

### 2.1 Six independently customizable portals

- **The House** — brand/editorial home
- **Client Portal** — private, permissioned customer-facing area
- **Buying Room** — a live or asynchronous buying experience; a natural fit for Kebu's existing real-time **Rooms** call infrastructure (`app/api/rooms/*`, the real video/voice-channel system already shipped) rather than a new one
- **Designer Studio** — creative-process-facing content
- **Atelier Workroom** — making-of/craft content
- **Maker Origins** — provenance/sourcing storytelling

Each portal is independently customizable: its own layout, navigation, access permissions, and transitions. This is a visual/editorial site-architecture problem (multiple distinct, permissioned sections of one project) layered on top of — not duplicating — Kebu's existing permission/portal-module concepts (`lib/business/portal-modules.ts` is the closest existing pattern for owner-side portal emphasis by category; OUEST's six portals are customer/partner-facing and need their own access-control design, reusing the platform's real auth/RLS patterns, never inventing a parallel permission system).

### 2.2 Editorial Canvas

An editable canvas supporting spreads, panels, photography, typography, and products together — the actual authoring surface for OUEST's magazine-like pages. This must be built on Builder's real document model (or Studio's, via the item-14 translator — `docs/KEBU_IMPLEMENTATION_QUEUE.md` item #4), not a bespoke OUEST-only canvas.

### 2.3 Interaction and motion vocabulary

- Page curl, page flip — real, editable transition types
- Shared-element transitions — reuse the real cross-document View Transition work already shipped (queue item #4, capability-audit item 9)
- Scroll choreography — reuse the real native parallax/pinning engine already shipped (queue item #4), never a second motion system
- Interactive hotspots and animated overlays
- Immersive 3D environments — reuse the real `immersive-space` engine already shipped for K-Direction's cabin and NDAOAN House's screening room (queue item #2), never a third bespoke 3D implementation

### 2.4 Commerce, responsiveness, reuse

- **Shoppable photography, editorials, and fashion films connected to authoritative product records for the real third-party designers, houses, independent brands and artisans OUEST curates** — real product data, not photos with floating price tags, and never represented as OUEST's own manufacture; reuse the existing product-catalog/commerce plumbing (subject to the same `project_products` Builder-dependency constraint already tracked as ledger item D11 — if OUEST's product needs hit that wall, it is the same gap, not a second one)
- Responsive art direction, accessibility, and low-data alternatives (same discipline as every other Builder output — never a desktop-only or always-heavy experience)
- Reusable interaction presets and custom components — built as real, general Builder/Studio presets and components, never OUEST-exclusive ones
- Secure business workflows inside the private portals (Client Portal, Buying Room, etc.) — reuse Kebu's real auth/commerce/identity systems, never a parallel one

## 3. Build It For Me generation

Build It For Me must be able to generate this experience from natural-language instructions, screenshots, videos, sketches, design references, and authorized TAAR boards — i.e. OUEST is itself a real exercise of the Visual Reference Intelligence work in `docs/product/KEBU-UNIVERSAL-BUILDER-AND-SCREENSHOT-TO-WEBSITE.md` (queue item #10), not a separate generation path. **All generated experiences must remain natively editable wherever supported.** Custom code, where genuinely needed, must use the existing secure Kebu Code architecture (sandboxed `iframe`, `allow-scripts` isolation, CSP) — never a new, separately-sandboxed execution surface.

Support **selective regeneration, approval, rejection, revision, and locking of approved creative elements** — the same Creative Review discipline already specified elsewhere in this queue (`docs/product/KEBU-STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md`'s Creative Review Room: approve/reject/favorite/reject-and-learn-without-regeneration/partial-approval/targeted-rework/element-locking) — reused here, not reinvented for OUEST specifically.

## 4. Verification requirement

OUEST must be verified through **two separate acceptance projects**: one created manually through Builder, and one generated through Build It For Me. Both must reach the same real-evidence bar as the five flagship sites (real tests, real browser verification, real persistence, real editing controls) — a single project, of either kind, is not sufficient evidence.

## 5. Reuse, do not duplicate

Explicitly named for reuse rather than reimplementation: the real-time **Rooms** call infrastructure (for Buying Room and any other live-collaboration need), the native parallax/motion/scroll-choreography engine, the `immersive-space` 3D engine, JOKO for commerce (the only payment path), Kebu's identity/auth system, Studio's existing disciplines, and Yandé's shared gateway and Visual Reference Intelligence work. Before building any portal or interaction type above, audit what already exists in each of these systems — the same "audit first" discipline already required for Visual Reference Intelligence (queue item #10, §7).

## 6. Sequencing

Added to the authoritative queue as item #11, after item #10 (OUEST's own generation path depends on it) and without disrupting the batches currently in progress under items #5-7. No additional spending or deployment is authorized for this work.
