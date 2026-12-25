# Kebu — Universal Interactive Experience Engine

Recorded 2026-12-25, consolidating three verbatim owner directives sent together: **Universal Interactive Experience Engine**, **Recurring, Live and Event-Driven Interactive Experiences**, and the **K-Direction Complete Immersive Experience Acceptance Gate**. This is a requirements document, not a completion claim — cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` for what is actually built, and `docs/KEBU_IMPLEMENTATION_QUEUE.md` for current status.

**Binding clarification, stated at the top because it governs everything below:** K-Direction is an acceptance project, not a specialized product or exclusive implementation. Every capability required to build K-Direction's experience must be a genuine, general Kebu capability available to any customer, for any industry. Nothing in this document is to be built as K-Direction-specific code.

## 1. Experience Designer

Connected scenes, branching journeys, cinematic introductions, interactive environments, animated characters, camera choreography, spatial audio, lighting, physics, conditional progression, personalized content, and functional business workflows — combinable within one website alongside traditional pages (a customer can mix ordinary pages, immersive environments, and hybrid experiences in one project). Needs real visual scene sequencing: timelines, triggers, conditions, variables, transitions, and reusable interaction logic — as an extension of the real timeline/interaction/animation engines already shipped (`docs/KEBU_IMPLEMENTATION_QUEUE.md` item #4), not a parallel system.

## 2. Universal Reusability

Save, extract, reuse, customize, and share individual components, interactions, animations, characters, scenes, environments, and complete experience workflows across a customer's own authorized projects. Integrates with the existing Component Library (Kebu Code's component/instance mechanism, `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` rows D18-D20), Aesthetics, and Assets (the binding §9 distinction in the Studio departments roadmap) — never a second, parallel reuse mechanism. No flagship-specific hardcoding, ever.

## 3. Extensible Creative Architecture

Customers are not limited to predefined effects/presets. Kebu Code and the existing component SDK support secure custom interactions, rendering, and functional components — reusing the real sandboxed `iframe`/`allow-scripts` isolation already shipped, never a new, separately-sandboxed execution surface. Custom capabilities expose editable properties/controls in Builder wherever technically supported (the same discipline the native parallax/cursorTrack inspectors already demonstrate).

## 4. Build It For Me — experience-level, not page-level

Yandé must understand complete creative experiences, not merely generate page layouts: experience planning, storyboarding, reference analysis, asset creation, native scene construction, interaction development, functional workflows, browser inspection, iterative correction, and targeted conversational editing. This is the same analyze→reconstruct→render→inspect→correct loop already specified for Visual Reference Intelligence (`docs/product/KEBU-UNIVERSAL-BUILDER-AND-SCREENSHOT-TO-WEBSITE.md` §3.1), scaled up from a single page to a full connected-scene experience — the same engine, not a second one. Manual, AI-assisted, and full-AI creation operate on the **same underlying editable project** throughout.

## 5. Expanded Experience Capabilities — audit, don't assume

Audit real support for: interactive characters, branching narratives, first-person/third-person navigation, dynamic environments, particles (shipped, queue item #4), lighting/reflections (the `immersive-space` engine's day/sunset/night + studio reflections, shipped), procedural effects, interactive films, game-like experiences, virtual exhibitions, product customization, virtual events, and supported AR/VR. Track every genuinely missing item as its own ledger row — do not duplicate anything that already exists (the audit-first discipline already binding on every batch this session).

## 5.1 Universal Immersive Environment Builder (recorded 2026-12-25)

Triggered by a real, named gap: the May Lècor creative-direction audit confirmed K-Direction's `<Cabin/>` and NDAOAN House's `<TelevisionRoom/>` are both bespoke, hand-wired React components — there is **no generic, reusable "create a 3D environment from a blank project" Builder/Studio capability today.** This expands §1/§5 to close that gap directly, not as a side effect of building a third bespoke environment.

**Customers must be able to create original interactive 3D environments from a blank project**, using native Builder/Studio tools, supporting: rooms, buildings, outdoor environments, and connected worlds; editable scene hierarchies; custom and imported 3D objects; architectural/environmental construction; materials, textures, lighting, and atmospheric effects; interactive cameras and cinematic sequences; walking, flying, orbiting, and guided navigation; interactive objects and conditional behaviors; portals connecting scenes/environments; characters, dialogue, and spatial audio; integration with forms, commerce, personalized documents, and other business workflows; mixed 2D/photographic/video/3D compositions; and responsive/lower-performance alternatives.

**Every one of these capabilities must be manually accessible and integrated into Yandé through D32** (queue #15's Universal Yandé Creative Tool Access), **with genuine persistence verified through D33** (the real local Supabase acceptance environment) — this is not a parallel requirement, it plugs into the same two tracks already in flight.

**Audit and generalize the existing K-Direction/NDAOAN House components first, wherever feasible** — preserve their existing functionality and creative identity; do not throw away two real, working, customer-facing environments to build a third thing from scratch. **Do not build a third bespoke, one-off 3D environment for May Lècor (or anyone else) as a substitute for this reusable capability** — the whole point of naming this gap is that the next environment anyone needs should be built on a real platform primitive, not another hand-wired component.

## 6. Recurring, Live and Event-Driven Interactive Experiences

K-Direction Airlines is explicitly a **recurring artist-launch platform**, not a one-time demonstration. Its requirements translate into universal capabilities:

- **Reusable master experiences with independently customizable instances** — one experience "type" (e.g. "artist launch flight"), each real instance (each artist's own launch) independently content-customized and independently creative-directed (see below).
- **Scheduled premieres, countdowns, and automatic scene transformations** — a real scheduling mechanism (reusing Automations where it already exists, not a parallel scheduler) that transforms a scene's state at a defined time.
- **Dynamic event directories and release calendars.**
- **Personalized tickets, invitations, boarding passes, memberships, and access credentials** — the same real per-visitor personalized-document capability named in §8 below, generalized (a ticket, an invitation, a membership card, and a boarding pass are the same underlying capability with different presentation).
- **Conditional access, exclusive content, and customer progression** — gating content by a real credential/membership state, and tracking a visitor's progression through an experience.
- **Interactive directories connecting people, products, destinations, and experiences** — reusing Contacts/the product catalog/Analytics where they already exist.
- **Synchronized multimedia premieres and live events** — reusing the real-time Rooms infrastructure (`app/api/rooms/*`) for the live/synchronized piece, never a second real-time system.
- **Loyalty, rewards, and customer engagement.**
- **Connected physical and digital experiences through QR codes and validated credentials** — a real, verifiable credential (not a cosmetic QR image), reusing Kebu's real auth/identity system.
- **Live Experience Control Room** — a real operator-facing surface for scheduling, monitoring, and authorized scene control during a live event, integrated with Rooms.
- **Independent creative direction for each instance of a recurring experience** — reusing the Creative Director module (queue #6) rather than a parallel per-instance creative system.
- **Customer information collection, consent management, and authorized business integrations** — real forms with real, separately-optional consent (see §8 step 3), reusing Forms/Contacts, never a bespoke data-collection path per experience.

**Integration points, named explicitly:** Builder, Studio, Rooms, Animation, 3D, Kebu Code, Forms, Automations, Contacts, Analytics, JAAY, and Yandé, each reused where appropriate — audit every one of these before building anything that duplicates its existing responsibility.

**Verification:** K-Direction is one demanding acceptance project (§8); unrelated industries (fashion showrooms, museums, virtual retail, interactive entertainment, architectural tours) must also be verified, through both real customer-facing Builder/Studio tools and separately through Build It For Me. A static demonstration or a hardcoded website does not satisfy this requirement, for any of them.

## 7. Professional Acceptance — functional bar for all of the above

Functional workflows, native editability, persistence, responsive behavior, accessibility, performance, security, and low-data alternatives are required for every capability in this document — the same bar already enforced throughout this queue, restated here because this is a new, larger surface.

## 8. K-Direction — the Complete Immersive Experience Acceptance Gate

**K-Direction is not simply an interactive aircraft cabin or a boarding-pass template.** The complete required experience, verbatim:

> K-Direction Records — Direction: Stardom. K-Direction Airlines. Taking Flight. Flight KD001 — May Lècor. "May I Introduce Myself."

The required customer journey, step by step:

1. **Cinematic opening** — a branded aircraft flying through the sky, cinematic camera movement, lighting, music, and sound.
2. **A K-Direction flight attendant appears**, welcomes the visitor, and invites them to obtain a complimentary flight ticket.
3. **The visitor enters their information, confirms a $0 ticket, and receives a personalized boarding pass.** Marketing consent must be a **separate, optional** checkbox — never bundled into the ticket confirmation itself.
4. **The visitor approaches the aircraft entrance and clicks the interactive door.**
5. **The door opens and the camera transitions into a photorealistic interactive cabin.**
6. **The visitor explores the cabin** — objects, seats, screens, windows, music, artist information.
7. **A cinematic takeoff, flight, and arrival sequence occurs.**
8. **The visitor exits the aircraft and enters the artist's own immersive world.**
9. **The artist is introduced** through music, films, photography, biography, releases, and other interactive content.

### 8.1 What must be verified — combinations, not just components

- Cinematic video **and** real-time 3D, combined.
- Animated characters with synchronized dialogue (the flight attendant).
- Interactive camera movement.
- Scene sequencing and transitions (opening → ticket → door → cabin → flight → artist world).
- Conditional interactions and visitor progression (the journey only advances once each step's real condition is met — e.g. the ticket is confirmed before the door becomes clickable).
- Functional forms and customer records (the real ticket-confirmation form, writing a real record).
- Dynamic, personalized boarding passes (a real per-visitor generated artifact, not static copy — this is ledger row D27, generalized).
- Audio, lighting, physics, and animation, combined in the same sequence.
- Multiple immersive environments within one website (the cabin and the artist's world are both real 3D/immersive environments, connected).
- Mobile, tablet, accessibility, and reduced-motion alternatives for the entire journey, not just individual pieces of it.

### 8.2 Audit requirement — before adding anything

Audit the existing timeline, Rooms, interaction engine, animation engine, 3D engine, video tools, and Yandé architecture first. Identify the **exact** remaining gaps between the existing K-Direction template (the real "Taking Flight" hero + `<Cabin/>` engine already shipped, queue item #2) and this complete nine-step journey — not a vague "needs more work," a precise list. As of this directive's recording, the known concrete gaps are tracked in `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` rows D26-D29 (registration/ticketing, personalized-document generation, entrance→exploration→arrival sequencing, recurring-launch mechanism) — this acceptance gate is the fuller verification target those rows exist to satisfy; a real audit may surface more and should add rows rather than skip past them.

### 8.3 Verify both creation paths

Both manual creation (through real Builder/Studio tools) and Build It For Me creation must be verified — a customer should be able to describe an entire experience like this one and have Yandé construct an editable project containing connected scenes, interactions, and functional workflows (per §4 above).

### 8.4 Completion bar

**Do not mark K-Direction fully complete until the actual end-to-end journey (all nine steps) is demonstrated through a real browser recording.** Individual components working in isolation (the cabin engine, the flight hero, a parallax effect) do not satisfy this — the full, connected sequence does.

## 9. Sequencing

This is an **expansion of the existing universal Builder, AI-native creation, and interactive experience requirements already in the queue — not a disconnected duplicate product.** Audit existing capabilities first; record genuinely missing requirements in the deferred-items ledger; do not hardcode anything airline- or K-Direction-specific. Preserves the existing implementation queue and all active development assignments — does not interrupt any of them. No additional spending or deployment authorized.
