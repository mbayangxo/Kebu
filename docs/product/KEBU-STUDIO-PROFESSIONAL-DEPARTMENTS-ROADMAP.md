# Kebu Studio — professional departments roadmap

**Recorded:** 2026-12-24, consolidating three batches of owner directives into one authoritative document, per explicit instruction to consolidate rather than scatter these across separate specs. Batch 1: Film Creative Direction, TAAR/Creative Director integration, Unified Professional Creative Platform, Final Creative Platform Capability Audit, Advertising & Campaign Studio, Professional Content & Creative Production, Professional Independent Product Architecture, Product & Fashion Studio. Batch 2: Professional Publishing/Print/Digital Products/Merchandise, Product Creation/Motion Advertising/Creative Review expansion, the Creative Evolution Engine (Archives/Character Style Intelligence/Review/Taste Lab/Look Development/Set-World Development), and Long-term AI Resilience & Competitive Architecture. Batch 3: Complete Visual Development, Beauty and Production Continuity (expands §1's Character Visual Bible, Hair/Makeup/Beauty Studio, Scene Look Simulator, Production Design and Production Continuity) — the rest of batch 3's message was a repeat of batches 1-2, already recorded, not reprocessed.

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

- **Hierarchy:** production → season → episode → scene → shot → **character → location**. Each level can inherit or intentionally override the level above's approved creative rules (not a flat list — an explicit override, recorded as such).
- **Visual Bible:** cinematography, lighting, color palettes, costume, character styling, hair/makeup, production design, props, locations, sound direction, VFX, visual continuity — structured, editable, versioned records, not a single document blob.
- **Character Visual Bible:** permanent per-character profiles — appearance references, personality, wardrobe, makeup, hair, beauty, accessories, body language, signature colors, and the character's visual evolution across the story. Individual styling per scene/shot (ties directly to Character Style Intelligence, §12). Not a duplicate of §12's profile — the same record, viewed from Film Creative Direction's own hierarchy.
- **Hair, Makeup & Beauty Studio:** an independently-usable professional workspace (makeup artists, hairstylists, beauty brands, photographers, and film teams can all use it standalone, with zero Builder/Yandé involvement). Digital face charts, cosmetic product libraries, shade records, hair design boards, hairstyle visualization, virtual makeup previews, special-effects makeup, application notes, preparation schedules, inventory, continuity photography. Builds on the Creative Evolution Engine's hair/beauty-innovation archive (§12), not a second beauty system.
- **Scene Look Simulator:** integrates Photography, 3D, Fashion, Beauty, Lighting, Colorist and Film Creative Direction so a user can evaluate a proposed *combination* — character styling + makeup + hair + wardrobe + set design + lighting + camera settings + color grading — together, before committing to it on set. Must explicitly distinguish an **illustrative AI preview** from a **physically accurate simulation** (same honesty principle as the Cinematic Look Development Lab, §12, between a visual concept and a verified production plan) — never present one as the other.
- **Production Design:** location visual bibles, set design, architecture, furniture, props, materials, decorations, virtual sets, scene-specific environmental styling — the Film-specific face of Set & World Development (§12), same underlying archives.
- **Production Continuity:** tracks character appearance, wardrobe, makeup, hair, jewelry, props, lighting, camera settings, set arrangements, and story chronology across the whole hierarchy. Continuity photographs, approved references, department approvals, and AI-assisted discrepancy detection (Yandé flags a likely inconsistency; a human department confirms or dismisses it — never an automatic correction).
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

**Cinematic CGI Advertising and Product Motion (recorded 2026-12-25):** fluid simulations, fire, smoke, particles, realistic materials, cinematic cameras, and interactive commercial experiences — real extensions of the existing particle/material/camera-choreography work already shipped (queue #4's 14-item audit), not a second rendering/VFX engine. Shares the Creative Review Room and Creative Director the same way every other Advertising output does.

## 5. Social Media & Content Studio

- Instagram (photos, Reels, Stories, carousels, ads), TikTok (videos, ads), YouTube (banners, thumbnails, Shorts, long-form, ads), and other supported formats.
- Professional editing, captions, voiceovers, transitions, safe zones, intelligent resizing, batch generation, per-platform export — reuse Video Studio's real multi-track engine and the shared Asset/Brand Kit system, not a parallel editor.

## 6. Professional Photography Studio (expansion)

Verify and complete: nondestructive editing, RAW processing, color grading, curves, selective adjustments, professional skin retouching, dodge/burn, masking, background replacement, object removal, lens correction, batch processing, photo selection, professional export.

Plus the planning side: photoshoot planning, moodboards (reuse §3's Creative Director), shot lists, lighting plans, contact sheets, client proofing, and investigate supported tethered-capture workflows (hardware-dependent — document, don't fake).

**Virtual Photoshoot (recorded 2026-12-25):** specialized photography modes plus a smartphone-to-professional-photoshoot pipeline — a customer's own ordinary phone photo as input, real cutout/masking/relighting/compositing tools (not a new engine) producing a professional-grade result. Shares the real multi-subject-mask Product Photography pipeline and Yandé tool access per D32/queue #15 — never a disconnected camera-app clone.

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

## 10. Brand Development Studio (expanded, recorded 2026-12-25)

Names explicitly, per owner instruction, what was previously only referenced inline alongside Advertising (§4) and Product & Fashion (§7) — the dedicated Brand Kit/identity work gets its own section so it isn't lost in a batch summary line:

- **Professional logo design** — manual, AI-assisted, and conversational creation through the one shared Yandé architecture (never a separate agent); real, editable vector/mark output, not a flattened image; variations (horizontal/stacked/icon-only/monochrome) as real alternate forms of the same brand identity, not disconnected one-off generations.
- **Production-ready packaging** — structural packaging design (dielines, fold lines, bleed/trim for boxes, labels, bags, bottles), building on the Graphic Design & Print Studio's real production-export work (§11) and Product & Fashion Studio's tech-pack work (§7), not a third parallel print pipeline.
- **Manufacturer Handoff Center** — the real handoff point from a finished, approved design (packaging, apparel tech pack, product spec) to an actual manufacturer: production-ready file export, spec sheets, revision history, and sample-approval tracking. Reuses Product & Fashion Studio's tech-pack/colorway work (§7) and the Merchandise & Print-on-Demand manufacturing-integration work (§11) — this is the same handoff concern named twice from two directions (one maker-focused, one retail-focused), not two separate systems. Audit both before building; do not duplicate.
- All of the above reuse Brand Kit, Brand Brain, and the Creative Review/Taste Lab/Archives discipline (§12) the same way every other department does — a logo or packaging design is reviewed, approved, revised, and locked through the same Creative Review Room as any other creative output, never a bespoke approval flow.
- **Artist Branding, Music Artwork and Era Designer (recorded 2026-12-25):** identity-preserving artist photography (the artist's authentic appearance preserved through any AI-assisted generation, never genericized), single covers, album artwork, and complete music marketing campaigns — reuses this section's logo/identity work and Advertising's (§4) campaign generation rather than a separate music-specific engine. "Era Designer" names the ability to version an artist's visual identity over time (distinct eras/releases) while keeping the underlying identity coherent — reuses Creative Archives (§12) for the version history, not a new versioning system.

**Future, explicitly not now:** OpportunityOS integration with Africa Industrial Intelligence — connecting a brand's real, Manufacturer-Handoff-Center-ready production specs to Opportunity OS's economic-discovery layer (`docs/OPPORTUNITY-OS-MASTER-SPEC.md`, `docs/KEBU-OPPORTUNITY-OS.md`) so a customer's production-ready design can eventually surface real African manufacturing capacity/opportunities. Recorded here so it is not lost, explicitly deferred — no Africa Industrial Intelligence data source, schema, or integration exists yet, and none is implied to exist by this entry.

## 11. Publishing, Print, Digital Products & Merchandise

- **Professional Publishing & Editorial Studio:** magazines, books, e-books, newspapers, catalogs, lookbooks, journals, planners, workbooks, educational publications — professional typography, master pages, linked text frames, chapter management, editorial collaboration, print preflight, bleed/trim, color management, PDF/X and EPUB export. Interactive digital publications (animation, video, audio, interactive products, shoppable content) build on the real multi-page canvas model Stage 2's deck/moodboard/magazine generators already use — extend that, don't build a second document type.
- **Graphic Design & Print Studio:** vector artwork, illustration, typography, seamless patterns, textile prints, color separation, halftones, print placement, production-ready exports, for apparel/accessories/posters/stationery/packaging/textiles. Production-specific workflows (screen printing, DTG, DTF, sublimation, embroidery, large-format) are genuinely hardware/process-dependent — document requirements, don't fake output fidelity.
- **Digital Product Studio:** downloadable publications, templates, educational products, fonts, graphics, presets, LUTs, motion assets, 3D assets, software components, sewing patterns — manual, AI-assisted, and conversational creation through the one shared Yandé architecture (never a separate agent per product type).
- **Merchandise & Print-on-Demand:** physical product selection, artwork placement, product customization, realistic mockups, production specs, sample approval, manufacturing integrations (independent manufacturers, customer-owned equipment), order fulfillment.
- **Creator Business Workspace:** IP ownership, licensing, royalties, digital delivery, subscription publications, product bundles, customer libraries, version updates, sales analytics. Integrates with Builder, JAAY, JENTA, ASKAAN, JOKO, JELI, FEEÑ, Assets and Aesthetics (§9) without duplicating any of their responsibilities — one source of truth per concern (e.g. JOKO remains the only payment path, per the standing platform rule).
- All of the above route through the same shared creative intelligence as every other department: Creative Director, Creative Review Room (§12), Creative Taste Lab (§12), Creative Archives (§12), Brand Brain, TAAR (§2). Preserve editable source documents, approved creative decisions, version history, and customer ownership throughout — never flatten a publication/product to a static export as its only stored form.
- Audit existing implementations (the deck/moodboard/magazine generators, the existing marketplace, Product & Fashion Studio §7) before building anything new here.

## 12. Creative Evolution Engine — Archives, Taste, Review, Look Development

A shared engine across Studio, Builder and Yandé AI (not a fourth AI system) tying together everything named "Creative Archives / Taste Lab / Review" across every owner directive this document consolidates. This is the detailed specification for roadmap phases **3K (Creative Review Room)**, **3L (Creative Taste Lab)**, and **3M (Creative Archives + Character Style Intelligence + Look Development + Set/World Development)** in `docs/product/KEBU-CREATIVE-CORE-ROADMAP.md`.

**Creative Archives.** Persistent archives for fashion, hairstyle, makeup, beauty, architecture, furniture, material, lighting, cinematography, textile, packaging, typography, animation, sound. Sources: personal uploads, historical references, TAAR imports (§2), licensed Assets (§9), original work, approved generated concepts. Every archived item preserves source attribution, permissions/usage rights, and cultural context — never stripped on import.

**Character Style Intelligence.** Permanent per-character style profiles: actual outfit photographs, wardrobe history, approved *and* rejected concepts, personal styling, hair, makeup, accessories, character development — scoped at production/season/episode/scene/shot level (same hierarchy as Film Creative Direction, §1). A stylist develops new outfits conversationally, manually, or iteratively against this history, never from a blank slate each time.

**Professional Creative Review** (= roadmap 3K, the **Creative Review Room**). One shared review workspace across every Studio product, Builder, and Creative Director:
approve/reject · favorite/archive · reject-and-learn **without** triggering regeneration · project-specific rejection · partial approval · targeted rework · element-level locking · image annotation · video timestamp feedback · side-by-side comparison · creative branching + version history · exploration of genuinely new concepts. Preserve approved elements during revision wherever technically possible. A professional can record *why* a decision works or fails (feeds Taste Lab, below) — rejection is a signal, never an automatic "try again" trigger.

**Hair & beauty innovation.** Hairstyle archives, historical techniques, multi-angle previews, original hairstyle development, makeup concepts, digital face charts, cosmetic libraries, construction guidance, professional feasibility review (can this actually be executed, not just rendered).

**Cinematic Look Development Lab.** A director/cinematographer describes emotional atmosphere, lighting, composition, camera movement, color, styling, environmental direction in natural language → Yandé generates multiple genuinely distinct, editable interpretations → iterative refinement via text/photos/video/sketches/approved references → approved concepts translate into *practical* production documentation: lighting plans, camera references, wardrobe briefs, makeup briefs, grading references. Explicitly distinguish the AI-generated visual concept from the physically-verified production plan derived from it — never conflate the two.

**Set & world development.** Architectural archives, furniture archives, material libraries, real location photographs, set concepts, spatial editing, 3D environments (reuse Stage 1's 3D engine), lighting previews, production continuity. Individual elements must be approvable/replaceable/reworkable without regenerating the whole environment.

**Creative Taste Lab** (= roadmap 3L). Scoped creative-preference profiles at personal/business/client/character/production/project level. Learns *only* from authorized feedback: approved references, rejected concepts, a professional's own explanation of why. **Rejection is never auto-interpreted as "regenerate"** — that distinction is load-bearing, not a nuance. Full customer control: inspect, correct, export, delete everything learned, at any scope.

**Original creative development.** Support reference-driven, brand-consistent, character-consistent, experimental, historical-reinterpretation, and original-invention workflows as genuinely distinct modes — and "do not simply reproduce reference designs" (§2) applies to all of them, not just TAAR imports.

**Shared intelligence, strict isolation.** One Yandé architecture serves every specialized capability above — never a disconnected AI system per discipline. Strict project- and business-level isolation on everything learned; a customer's Taste Lab/Archives data never leaks across businesses or projects.

## 13. Long-term AI resilience & competitive architecture

The strategic framework for roadmap phase **3N**. Kebu's objective: become the trusted professional environment where humans and increasingly capable AI systems do real creative and business work — not to out-compete every foundation model at generation quality. Ten areas, in the owner's own order:

1. **AI interoperability.** Builder/Studio/Code support the shared Yandé architecture *and* authorized external AI agents, through documented APIs, MCP interfaces, developer SDKs. Provider-independent model routing, replaceable providers, secure tool execution, granular permissions, spending controls, audit logs. Never force a customer off their preferred AI tooling.
2. **Creative Knowledge Engine.** Brand Brain (3H) expands into a full customer-controlled creative knowledge system: brand identity, visual taste, approved/rejected concepts, creative reasoning, product knowledge, production settings, project history, performance feedback — with inspection/correction/deletion/export at every level (ties directly to Creative Taste Lab, §12).
3. **Living creative projects.** Shared product/creative references, asset dependency tracking, proposed cross-project updates, non-destructive editing, creative branching, version comparison, selective merge. Original files and approved versions are never overwritten.
4. **Professional Studio.** Every Studio product independently complete through manual, AI-assisted, *and* AI-generated workflows — professional photography, camera tethering, film production, color grading, VFX, beauty/hair/character styling, fashion, product visualization, advertising, marketing planning, graphic design, presentations, publications, 3D, motion. Complete professional workflows matter more than feature-count breadth.
5. **Builder and Code.** Visual software development, universal interaction design, custom component generation, compatible source-code imports, GitHub sync, developer SDKs, secure execution, automated testing. Generated components stay maintainable and visually configurable wherever technically possible. Ongoing maintenance: performance inspection, accessibility, security checks, approval-based repairs. Websites serve both human visitors and authorized AI agents.
6. **Creative quality intelligence.** Automated quality inspection across websites, photographs, advertising, fashion, presentations, film, packaging, and other formats — flags defects/inconsistencies, never replaces professional human review.
7. **Business creative infrastructure.** Persistent product libraries, creative projects, client collaboration, approval workflows, production planning, project delivery, integration with independent ecosystem apps — preserving the Aesthetics/Assets distinction (§9).
8. **Developer ecosystem.** Extensible component/tool contracts, sandboxing, permissions, versioning, compatibility testing, marketplace distribution — external developers *and* authorized AI agents can build new compatible capabilities.
9. **Customer ownership and reliability.** Open formats where appropriate, source-code export, original-media preservation, backups, project portability, privacy controls, offline workflows, low-bandwidth operation. Avoid unnecessary vendor lock-in — this is a Kebu value, not just a feature request (see also `docs/product/KEBU-NO-WATCHING.md`, `docs/product/KEBU-GLOBAL-ACCESS-PHILOSOPHY.md`).
10. **Implementation discipline.** Audit before building. Preserve the December 23 Stage 1 checkpoint. Separate immediate requirements (the five flagship sites, foundational architecture) from this long-term architecture. Establish real-world professional acceptance projects and recruit independent external users for feedback once the foundational work is in place. Never duplicate an engine, weaken a test, authorize paid services, or trigger an unauthorized deployment to chase this vision faster.

This section is explicitly the slowest-priority item in the whole document, by the owner's own repeated instruction — it exists so the direction is recorded and nothing gets built that contradicts it, not as a queue of next tasks.

## 14. Verification framework

For every product and specialized workspace above, produce an individual capability matrix (in `docs/KEBU_COMPLETION_REGISTRY.md`, following the pattern already established there for Builder/Studio/Yandé in sections 22–27), classifying each named capability as exactly one of:

- **Implemented and verified end to end** (real code found, real test/browser evidence exists for the specific claim)
- **Implemented but not fully verified** (real code exists, but the specific workflow hasn't been independently exercised)
- **Partial** (some of the named capability is real, some is not)
- **Missing**
- **Externally blocked** (needs a paid provider credential, specific hardware, a desktop build, or TAAR's own independent build — name which)

Never classify a whole discipline "complete" because an editor or export button exists — verify actual manual creation, actual conversational/AI-assisted creation, save, reopen, import, export, and (where relevant) collaboration, for the specific discipline.

**Skipped tests:** the Stage 1 checkpoint records 834 skipped tests. These need to be classified by reason (paid-provider-gated, hosted-infra-gated, hardware-gated, genuinely obsolete, etc.) rather than left as one undifferentiated number — this is real audit work for whichever track picks it up next, not yet done as of this document's recording.

## 15. Architecture, Interior Design and Spatial Design

Preserve a workflow that turns a photograph or scan of a hand-drawn floor plan into a native, editable architectural 3D model. Keep the original drawing linked to the project. Let the customer correct the interpretation and confirm scale, dimensions, walls and openings before relying on the model. Interior and spatial editing use the same editable scene and persistence, including furniture, materials and lighting. Manual editing remains available with Yandé disabled. Test the workflow by saving, reopening and changing individual architectural elements. Any future SketchUp interoperability must preserve the ability to edit the model.

Tracked by queue #26 and ledger D63. The standing completion priorities apply.

## Status

This document is a two-batch consolidation of requirements, recorded 2026-12-24. No department or §11–§13 item above has had its capability matrix built yet as part of this specific document — that is deliberately left for the relevant in-progress or future track to do against real code, not guessed at here. The existing Stage 2 tracks already in flight (native parallax/Builder capability audit, AI-native Builder/Studio completion including real Studio generators for decks/moodboards/magazines, Yandé Code foundations, and May Lècor itself) already satisfy a meaningful share of what's named above (Creative Director's moodboard piece, Advertising's Reach-creative-suggestion piece, Product & Fashion's product-photography/3D-mesh piece) — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` rather than assuming anything here is still zero. §13 (long-term AI resilience) is explicitly a north-star framework, not a near-term task list — nothing in it should be picked up ahead of the five flagship sites or foundational architecture.
