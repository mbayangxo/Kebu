# Kebu — Architecture, Interior Design and Spatial Design professional department

**Recorded:** 2026-12-30, per owner directive, expanding queue #26 from a preservation placeholder into a full deferred-department specification. **This document records requirements. It does not itself implement anything, and recording an item here is not a claim that it is built.** Per the owner's explicit instruction accompanying this directive, recording this specification does **not** interrupt current Builder-completion work — no implementation against this document is authorized until given explicitly as its own directive.

**Provenance note, stated honestly:** the owner's 2026-12-30 instruction refers to "the existing Architecture, Interior Design and Spatial Design requirements... including the recently discussed sketch-to-editable-3D architectural workflow." A repository-wide search (queue #26, recorded 2026-12-30) found no prior trace of this department anywhere in this codebase's docs. This document is therefore built from the owner's own two directives — the original preservation instruction and this expansion instruction — not from a fuller pre-existing spec this repository never held. If a fuller version exists in a conversation or document outside this repository, it should be supplied so this document can be corrected against it rather than guessed at further.

**January 2, 2027 preservation:** the owner restated that Architect keeps this complete approved specification, including architecture, interior design, CAD/BIM, synchronized 2D/3D, and urban/spatial design. Implementation remains unstarted and does not interrupt current Builder/D34 work. Separately, the owner asked to preserve previously discussed **Engineering and Technology Innovation** requirements. A search of this repository, the original `/Users/mbayangdiallo/kebu` workspace, and reachable docs found no matching source specification. Those requirements are therefore recorded as a missing source, not invented here.

## Standing priority order

1. **Current Builder-completion work is not interrupted.** Builder Core, Professional 3D, advanced animation, interactive experiences, mobile/tablet editing, Screenshot to Website, Build It For Me, and the flagship acceptance projects (the original five, plus OUEST as an additional sixth) all take priority over anything in this document.
2. **Audit existing infrastructure before building anything.** This department sits directly on top of two already-real Kebu systems — Builder's KCD document model (`lib/creative-core/model.ts`) and the 3D immersive-space engine (`lib/create/immersive-space*.ts`, real glTF/GLB import, physics, materials, lighting, camera navigation, portals) — and must extend them, never fork a third, parallel document or rendering model. Whoever eventually implements this reads both in full before writing anything, the same discipline every other department in this roadmap follows.
3. **No unauthorized deployments, no paid API credits/services, no live JOKO payment activation, never skip or weaken a test to get a passing result.**
4. Nothing in this document is scheduled. It exists so the requirement is not lost, not so it is queued ahead of the Builder-completion work already in flight.

## 1. Sketch, photograph and floor-plan interpretation

Accept a hand sketch, a photograph of a physical space, or an existing floor-plan image/PDF as a real input, and produce a structured, editable starting point — never a flattened image presented as if it were an editable drawing. This is the "recently discussed sketch-to-editable-3D architectural workflow" the owner's directive names specifically: the destination of this interpretation step is the native 2D drafting model (§2) and, from there, the synchronized 3D model (§3) — not a one-shot image-to-render trick with nothing underneath it a person can actually edit afterward.

- Distinguish, honestly and visibly to the user, between what the interpretation step is confident about (wall lines, door/window openings it can detect with real geometric evidence) and what it is inferring or guessing (exact dimensions not marked on the source, room labels, material intent) — the same "illustrative preview vs. verified result" honesty principle this roadmap's Film Creative Direction department (§1 of the Studio roadmap) already applies to its own Scene Look Simulator.
- A sketch or photo interpretation is always a proposal a human reviews and corrects before it becomes the real drafting document — never an automatic, unreviewed commit, the same `Transaction`-authority pattern every other Yandé-assisted edit in this codebase already uses.
- Investigate real open-source/licensable floor-plan and sketch vectorization approaches before building a bespoke model from scratch; record what is found, what it costs, and what its real accuracy looks like against this repository's own acceptance-test discipline (difficult real inputs, not cherry-picked clean ones) — the same investigate-before-build discipline the Technology Intelligence registry already applies elsewhere in this codebase.

## 2. Native editable 2D architectural drafting

A real, native 2D drafting surface — walls, openings, rooms, dimension lines, annotations — as genuinely editable vector geometry, not a raster drawing tool and not a repurposed version of Builder's page-layout primitives (section/group/text/image/video) forced to mean something they don't. This is new, dedicated geometry, reusing Builder's existing vector/editing conventions (selection, snapping, undo/redo, version history) where they already generalize, not reusing the page-layout document model itself.

- Real-world units and scale throughout, not the pixel-relative sizing Builder's own page layouts use — a wall drawn at 4m must stay 4m through every edit, export and 3D sync.
- Standard drafting conventions: wall thickness, door/window swing direction, room labeling and computed area, dimension strings that update live as geometry changes.
- Manual editing must be complete and correct with zero AI involvement (see §9) — this is a professional drafting tool first, an AI-assisted one second.

## 3. Synchronized 2D-to-3D architectural modeling

The 2D drafting document (§2) and its 3D representation are kept synchronized as one underlying model, edited from either view — not two separate documents a person has to manually keep in agreement, and not a one-way "export to 3D" that then diverges from the 2D source the moment either side is touched again.

- Extend the existing real 3D immersive-space engine (`lib/create/immersive-space*.ts`) for the 3D side rather than building a second 3D renderer — walls, rooms and openings become real geometry in that same engine, with the same real physics/collision/camera-navigation/lighting/materials infrastructure the rest of Kebu's 3D work already has, not a stripped-down architectural-only viewer.
- A 2D edit (move a wall) must produce a correct, immediate 3D consequence (the wall moves, openings it carried move with it, adjacent rooms' areas recompute) and vice versa — this bidirectional correctness is the actual hard requirement here, not either direction alone.
- Investigate whether the existing `KcdNode`/KCD model generalizes to carry 2D-drafting-specific node kinds (walls, openings, dimension annotations) the way `parallax`/`motion`/`interaction` already generalized as opaque, capability-gated fields on the five native primitives — or whether architectural geometry genuinely needs its own document kind under `lib/creative-core/model.ts`'s existing `kind: "site" | "design" | ...` discriminator (the same kind of real architectural question D18/D22's still-unreconciled Kebu Code / KCD-translator work already raises elsewhere in this codebase) — name this as a real design decision for whoever implements this, not something to guess at here.

## 4. Parametric building components and accurate dimensions

Walls, doors, windows, stairs and similar components behave as real parametric objects — resizing a door opening keeps it a valid door, not an arbitrarily stretched rectangle; a wall's length, a room's area, and a building's total footprint are always computed from the real geometry, never a separately-typed-in number that can silently disagree with the drawing.

- Reuse the lesson already learned the hard way elsewhere in this codebase (`lib/studio/editor-craft.ts`'s non-uniform platform-resize defect, found and fixed in the Studio professional-departments work): a resize operation must scale a parametric component correctly for what it actually is, never apply one blind scale factor to everything.
- Real-world accuracy is the acceptance bar — a professional architect or interior designer must be able to trust the dimensions this tool reports, not treat them as approximate.

## 5. Interior design, furniture, materials and lighting

Interior-specific professional work, built on the same 3D engine and its existing materials/lighting infrastructure (§3), not a separate interior-only renderer:

- A furniture/fixture library with real dimensions, placeable and collidable in the 3D model using the same real collision system (`SolidObstacle`/`collidableObstaclesOf`/`resolveObjectCollision`) the Professional 3D track already built and proved out (including that track's own real, disclosed limitation: fixtures without an explicit size, and multiple obstacles closer together than twice the visitor radius, are named open gaps there too — this department inherits those same limits until that track closes them, not a reason to rebuild collision a second time here).
- Material and lighting selection reusing the 3D engine's existing real material/lighting system, extended with interior-specific presets (paint, flooring, fabric, fixtures) rather than a parallel materials model.
- Clear separation between a designer's original layout/material choices (this department's own content) and any manufacturer/retailer product data this eventually connects to (same "do not misrepresent sourced content as this product's own creation" discipline this codebase already applies to OUEST's editorial use of real external craft citations) — if a real furniture/product catalog is ever wired in, it is sourced and credited honestly, never presented as if Kebu designed the physical product.

## 6. Landscape, urban and spatial planning

Site-level and multi-building/multi-space planning — property boundaries, outdoor landscaping elements, multi-building site layouts, basic urban-planning-scale composition (streets, blocks, setbacks) — as a real extension of the same 3D/2D synchronized model (§3) at a larger scale, not a separate planning tool with its own document format.

- This is the least-specified area of the owner's directive and the one most likely to need real additional product-architecture decisions (what "urban planning" concretely means for Kebu's actual customers — a single-building architect/interior designer versus a multi-building developer are quite different user needs) before implementation; whoever picks this up should treat that scoping question as a real, named decision point, not something to assume silently.

## 7. Architectural visualization and interactive walkthroughs

Photorealistic-leaning visualization and real, navigable walkthroughs of a modeled space — reusing the 3D engine's existing real free-navigation (walk/fly/orbit, collision-aware per the Professional 3D track) and camera/lighting/materials infrastructure, not a separate walkthrough renderer.

- Distinguish, the same way Film Creative Direction's Scene Look Simulator already must, between an illustrative rendering and a dimensionally-accurate one — never present a stylized visualization as if it were a verified, to-scale representation of the drafted geometry unless it actually is one.
- A walkthrough must be genuinely interactive (real camera control, real collision against the modeled walls/furniture) — not a pre-rendered flythrough video standing in for interactivity, the same "distinguish editable interaction from flattened video" discipline this codebase applies to animation and screenshot-to-website work elsewhere.

## 8. CAD, BIM, IFC, SketchUp and Blender interoperability, where feasible

Investigate real import/export interoperability with the professional formats architects and interior designers already use — IFC (buildingSMART's open BIM standard), SketchUp's formats, Blender (already a real, investigated dependency path elsewhere in this codebase per the Technology Intelligence registry's Blender findings — a sandboxed queued-worker pipeline, not a request-time dependency), and CAD/BIM interchange more broadly.

- "Where feasible" is the owner's own qualifier — this is explicitly not a blanket promise to support every professional format at launch. Whoever implements this investigates real licensing terms, real format-fidelity limitations, and real implementation cost for each candidate format before committing to it, the same investigate-before-build discipline this roadmap applies everywhere else, and reports honestly which formats are realistic for this repository's resources and which are not.
- A format round-trip claim (import then export) must be verified against a real file from the real target application, not assumed from a format specification alone — the same "verify, don't trust the spec sheet" discipline this whole project applies to every other technology claim.

## 9. Native Yandé-assisted creation and editing

The same real Yandé creative-tools architecture (`lib/yande/creative-tools.ts`, the D32 registry pattern — value-patch, creation, and selection capability shapes, with the hallucinated-reference-rejection discipline that pattern already has) extends to this department's own native controls, not a separate AI system. Per the owner's own standing "Kebu must be AI-native but never AI-dependent" directive (ledger D57), every Yandé-assisted capability here needs a genuine, complete manual equivalent first (§10) — Yandé is additive to a working manual tool, never a substitute for a missing one.

- Concretely, this likely means new D32 capability registrations once this department has real native controls to expose: proposing a wall placement, suggesting a material, interpreting a sketch (§1) as a reviewable patch — following the same shape discipline D32's audit already established (a 4th "sub-element targeting" shape was named and left open there, D58 — if this department's needs turn out to need a similarly new shape, name it precisely rather than forcing an existing one).

## 10. Complete manual functionality, professional exports, persistence, and engineering-validation boundaries

- **Manual-first, same as every other department.** A user must be able to draft, model, furnish, visualize and walk through a space entirely by hand, with AI disabled entirely (per the real account/project AI-toggle this codebase already built, ledger D57) and with zero functional loss beyond the AI-assist itself.
- **Professional exports**: real industry-format exports (§8) plus Kebu's own durable, re-openable project format — the same "a project outlives the AI that helped create it" principle ledger D57/the AI-Independence directive already established for every other department.
- **Persistence**: this department's documents persist through the same real project/version-history/publishing infrastructure every other Builder-adjacent document already uses, not a separate storage system.
- **Engineering-validation boundary, stated explicitly and honestly:** this tool helps a professional draft, visualize and communicate a design. It is **not** a structural, electrical, plumbing, fire-safety or building-code compliance engine, and must never present its output as professionally engineering-validated or code-compliant. Any dimension, load, or clearance this tool reports is a design aid for a licensed professional to verify independently — this boundary must be stated plainly to the user wherever it could otherwise be mistaken for engineering sign-off, the same honesty this codebase applies everywhere it could otherwise overclaim (never representing a placeholder as a working model, never representing an illustrative preview as a verified result).
