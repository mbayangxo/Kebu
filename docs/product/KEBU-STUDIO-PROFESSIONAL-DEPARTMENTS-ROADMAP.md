# Kebu Studio — professional departments roadmap

**Recorded:** 2026-12-24, consolidating a set of owner directives (Film Creative Direction, TAAR/Creative Director integration, Unified Professional Creative Platform, Final Creative Platform Capability Audit, Advertising & Campaign Studio, Professional Content & Creative Production, Professional Independent Product Architecture, Product & Fashion Studio) into one authoritative document, per explicit instruction to consolidate rather than scatter these across separate specs.

**This document records requirements. It does not itself implement anything, and recording an item here is not a claim that it is built.** See `docs/KEBU_COMPLETION_REGISTRY.md` for what is actually implemented and verified, with evidence. See `docs/product/KEBU-CREATIVE-CORE-ROADMAP.md` for the Creative Document Core (3C–3N) phases this whole Studio layer is built on top of — nothing here may introduce a parallel document model, a second AI architecture, or a website-specific hardcoded workaround; every department reuses that same foundation.

## Standing priority order (explicit, repeated across every owner directive this consolidates)

1. **The December 23 Stage 1 checkpoint is preserved as-is** (`checkpoint/stage1-complete-2026-12-23`, see `docs/STAGE1_COMPLETION_CHECKPOINT.md`). Nothing below restarts or duplicates that work.
2. **Immediate flagship website development is not interrupted.** May Lècor, then K-Direction, NDAOAN House, DKLNS, For The Mayjor Good remain the active, in-progress acceptance work. Everything in this document is secondary to that until the five sites are substantially built.
3. **Foundational architecture before long-term professional features.** Shared infrastructure that the flagship sites or near-term Studio completion genuinely need (e.g. the native parallax capability, Yandé Code foundations, Build It For Me multimodal input — all already in progress on other branches) takes priority over anything in this document that is purely aspirational professional-production scope (camera tethering, cinema color pipelines, Higgsfield-style generative video, TAAR's own build).
4. **Acceptance projects, in order:** the five flagship websites first (immediate); then RECT, YANDÉ, Sahelii Beauty, KHOUDIA, and SUNU KËR as subsequent professional-workflow acceptance projects, once the flagship sites are done.
5. No unauthorized deployments, no paid API credits/services, no live JOKO payment activation, never skip or weaken a test to get a passing result.

## Studio department structure

Studio organizes into professional creative departments, each independently usable (manual editing works with zero AI involvement) and each also reachable through the one shared Yandé AI architecture (`lib/yande/gateway.ts` and its per-role modules — never a second, disconnected AI system per department):

| Department | Specialized workspaces named by the owner |
|---|---|
| Design & Branding | Brand Kit & Brand Identity Studio |
| Photography & Imaging | Professional Photography Studio, Product & Fashion Studio |
| Film & Cinema | Film Creative Direction workspace, Colorist, VFX |
| 3D & Motion | (builds on the existing 3D/animation engine, Stage 1) |
| AI Production | Higgsfield-inspired generative workflows |
| Product & Fashion | Product & Fashion Studio |
| Marketing & Advertising | Advertising & Campaign Studio, Social Media & Content Studio, Marketing Planning |
| Editorial & Presentations | (builds on the Stage-2 presentation/magazine/catalog generators) |
| Digital Experience Design | (Builder itself, plus Creative Director as a cross-product workspace) |

Audit which of these already has a real implementation before building anything — several (Photography, 3D/Motion, Editorial/Presentations) already have substantial Stage 1/Stage 2 work; this document does not assume any of them are starting from zero.

## 1. Film Creative Direction & Visual Development

A unified workspace inside Film & Cinema Studio for professional film/episodic production, including RECT productions.

- **Hierarchy:** production → season → episode → scene → shot. Each level can inherit or intentionally override the level above's approved creative rules (not a flat list — an explicit override, recorded as such).
- **Visual Bible:** cinematography, lighting, color palettes, costume, character styling, hair/makeup, production design, props, locations, sound direction, VFX, visual continuity — structured, editable, versioned records, not a single document blob.
- **Lighting & Cinematography:** reuse the existing 3D/camera/photography engines (Stage 1's `lib/create/immersive-space*.ts` camera/materials/lighting work, and Product Photography) for lighting diagrams, virtual lighting simulation, camera positioning, lens profiles, an equipment library, color temperatures, reusable lighting setups — not a new rendering engine.
- **Costume & Character Styling:** character profiles, wardrobe libraries, fittings, hair/makeup references, episode-specific styling, scene-level outfit assignments, continuity photographs. Integrates with Product & Fashion Studio (§7) for approved garment assets — one garment record, not two.
- **Script Intelligence:** Yandé analyzes a script into character breakdowns, scene breakdowns, location requirements, shot lists, lighting requirements, wardrobe schedules, props, VFX requirements — proposals a human reviews and accepts, same `Transaction`-authority pattern as every other Yandé-assisted edit.
- **Creative Integration:** TAAR inspiration boards (§2), Creative Director (§3), Photography, Fashion, 3D, Colorist, VFX, Audio, AI Production, Video Studio — previsualization, dailies review, timecoded feedback, department approvals, version history, continuity tracking. Reuse existing editing engines (Video Studio's real multi-track timeline, the 3D engine) rather than a parallel film-specific editor.
- Every department (Colorist, VFX, Audio, etc.) must work standalone, manually, with zero Yandé involvement required.

## 2. TAAR — visual discovery and Creative Director integration

TAAR is an **independent application** in the wider ALKEBULAN ecosystem (Pinterest-style visual discovery), not part of this repository. Kebu integrates with it through **authorized account connections and a shared developer interface** — Kebu must remain fully functional with zero TAAR account connected.

- TAAR itself (photographs, videos, website references, personal/collaborative/business boards, visual search, discovery) is out of scope for this repo to build — it is a separate product.
- What this repo owns: the **receiving side** — letting a user send an individual TAAR reference or a whole board into Kebu Studio and Creative Director (§3), and letting Yandé analyze an inspiration board (aesthetic characteristics, technique, comparison against Brand Brain, developing an *original* concept — "do not simply reproduce reference designs" is a hard requirement, not a suggestion).
- Preserve source attribution and licensing info on anything imported from TAAR. Distinguish an inspiration **reference** (TAAR import, mood/style only) from a licensed **Asset** (marketplace terminology, §9) — never conflate the two.
- Audit existing moodboard/inspiration/media-library/Creative Director code before adding anything — Stage 2 already built a real moodboard generator (`lib/studio/ai-moodboard.ts` or equivalent, see the completion registry) that should be the foundation, not a second system.

## 3. Creative Director / Business Creative Hub

A shared professional creative-planning workspace reachable from Builder, Studio, and Code alike — one workspace, not three copies.

- Freeform moodboards, image/video references, annotations, creative concepts, storyboards, shot lists, lighting references, styling, typography, color palettes, production planning.
- Supports both TAAR imports (§2) and direct user uploads.
- Doubles as the **Business Creative Hub**: persistent business product libraries, clothing collections, approved photographs, Brand Kits, marketing plans, creative assets — integrates with JAAY/JENTA/FEEÑ/Analytics by calling their real APIs, never duplicating their responsibilities (e.g. never a second product catalog — reference JAAY's).

## 4. Advertising & Campaign Studio

A dedicated workspace under Marketing & Advertising. **Audit existing advertising/marketing/social/campaign capabilities first** — Stage 2 already built Yandé Marketing's Reach creative-suggestion work; this is its natural expansion, not a replacement.

- **Ad formats:** static, carousel, video commercial, motion, interactive, 3D, UGC-style, print, outdoor.
- **Static Ad Studio:** product photography (reuse Product Photography, §7/Product & Fashion), editable compositions, ad copy, typography, masking, background replacement, creative variations, batch generation, intelligent per-platform resizing, safe zones, Brand Kit enforcement.
- Yandé generates whole campaigns from product photos + brand assets + catalog + references + natural language — must produce **genuinely distinct** concepts (not superficial palette swaps of one layout), each independently fully editable.
- Editable campaign templates, dynamic catalog-driven ads, localization, A/B variations, campaign boards, per-platform export.
- Marketplace terms (§9): ad templates/creative resources are **Assets**, never **Aesthetics** (that term is reserved for website designs).
- Integrates with JAAY/FEEÑ/Analytics without duplicating them.

## 5. Social Media & Content Studio

- Instagram (photos, Reels, Stories, carousels, ads), TikTok (videos, ads), YouTube (banners, thumbnails, Shorts, long-form, ads), and other supported formats.
- Professional editing, captions, voiceovers, transitions, safe zones, intelligent resizing, batch generation, per-platform export — reuse Video Studio's real multi-track engine and the shared Asset/Brand Kit system, not a parallel editor.

## 6. Professional Photography Studio (expansion)

Verify and complete: nondestructive editing, RAW processing, color grading, curves, selective adjustments, professional skin retouching, dodge/burn, masking, background replacement, object removal, lens correction, batch processing, photo selection, professional export.

Plus the planning side: photoshoot planning, moodboards (reuse §3's Creative Director), shot lists, lighting plans, contact sheets, client proofing, and investigate supported tethered-capture workflows (hardware-dependent — document, don't fake).

## 7. Product & Fashion Studio

A dedicated workspace for business owners, retailers, fashion designers, manufacturers, agencies. **Audit the existing Product Photo, Brand Kit, product catalog, and Studio code first** — Stage 1 already built a real multi-subject-mask Product Photography feature and a real product-imagery/3D-product-mesh pipeline (found during the Stage 2 AI-native audit); this extends those, it does not replace them.

- Product photography, background editing, relighting, lifestyle compositions, packaging mockups, batch editing, product commercials, interactive 3D product visualization.
- Fashion: ghost mannequin photography, flat lays, virtual models, garment placement, virtual try-on, fabric visualization, colorways, collection planning, technical design/tech packs, lookbooks, fashion films.
- A persistent business product library: approved photos, specs, variants, colors, materials, associated creative assets — one record a business keeps building on, not regenerated per session.
- Integrates with JAAY (product catalogs), Builder, JENTA, FEEÑ, Analytics without duplicating them.
- AI-assisted generation must preserve product accuracy, garment construction, labels, branding, and approved colors — never silently alter what a product actually looks like.

## 8. Professional Video & Cinema, Colorist, VFX, AI Production, Marketing Planning

- **Video & Cinema:** RECT-level workflows — preproduction, storyboards, multicamera editing, proxy workflows, professional color grading, camera LOG/RAW formats, scopes, LUTs, color management, VFX, compositing, rotoscoping, motion tracking, sound mixing/mastering, delivery. Dedicated professional **Colorist** and **VFX** workspaces.
- **AI Production:** Higgsfield-inspired — image-to-video, text-to-video, cinematic camera controls, product/character consistency, generative backgrounds, AI ads, virtual production, AI-assisted VFX. Provider-independent (reuse the shared Yandé gateway's model-routing, never a one-off provider integration). Generated media must stay available for further professional editing — never a dead-end flattened output.
- **Marketing Planning:** strategy, campaign planning, content calendars, creative briefs, competitor research, customer profiles, product launches, influencer briefs, campaign budgets, performance analysis — connects to FEEÑ/JAAY/Analytics without duplicating them.
- Most of this section is genuinely long-term/hardware-or-provider-dependent (camera tethering, GPU rendering, desktop integration, large media projects, live external generative models) — per the standing priority order above, this comes **after** foundational architecture and the five flagship sites, not before.

## 9. Marketplace terminology (binding, used consistently everywhere above)

- **Aesthetics** — website designs, website templates, complete website experiences. Website-only.
- **Assets** — creative media, graphics, fonts, 3D objects, materials, animation presets, reusable resources (including ad templates, §4). Never website designs.
- Recover and extend the existing marketplace implementation (Stage 1 built real marketplace infrastructure — see the completion registry). Do not create a second, duplicate marketplace.

## 10. Verification framework

For every product and specialized workspace above, produce an individual capability matrix (in `docs/KEBU_COMPLETION_REGISTRY.md`, following the pattern already established there for Builder/Studio/Yandé in sections 22–27), classifying each named capability as exactly one of:

- **Implemented and verified end to end** (real code found, real test/browser evidence exists for the specific claim)
- **Implemented but not fully verified** (real code exists, but the specific workflow hasn't been independently exercised)
- **Partial** (some of the named capability is real, some is not)
- **Missing**
- **Externally blocked** (needs a paid provider credential, specific hardware, a desktop build, or TAAR's own independent build — name which)

Never classify a whole discipline "complete" because an editor or export button exists — verify actual manual creation, actual conversational/AI-assisted creation, save, reopen, import, export, and (where relevant) collaboration, for the specific discipline.

**Skipped tests:** the Stage 1 checkpoint records 834 skipped tests. These need to be classified by reason (paid-provider-gated, hosted-infra-gated, hardware-gated, genuinely obsolete, etc.) rather than left as one undifferentiated number — this is real audit work for whichever track picks it up next, not yet done as of this document's recording.

## Status

This document is a consolidation of requirements, recorded 2026-12-24. No department above has had its capability matrix built yet as part of this specific document — that is deliberately left for the relevant in-progress or future track to do against real code, not guessed at here. The existing Stage 2 tracks already in flight (native parallax/Builder capability audit, AI-native Builder/Studio completion including real Studio generators for decks/moodboards/magazines, Yandé Code foundations, and May Lècor itself) already satisfy a meaningful share of what's named above (Creative Director's moodboard piece, Advertising's Reach-creative-suggestion piece, Product & Fashion's product-photography/3D-mesh piece) — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` rather than assuming anything here is still zero.
