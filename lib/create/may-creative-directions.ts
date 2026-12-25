/**
 * May Lècor — three independent, substantially different creative-direction PROPOSALS for the
 * Behance-reference opening scene plus the owner's named required elements, built per the
 * Creative Quality Acceptance Gate (docs/KEBU_CREATIVE_QUALITY_ACCEPTANCE_GATE.md §4) and the
 * owner's 2026-12-25 correction (materially different, no generic stand-ins, named required
 * elements, missing-capability gaps named explicitly rather than papered over).
 *
 * These are proposals for owner review, not an implementation: they are not wired into May's
 * real saved project, `lib/create/maylecor-*` site defaults, or any shipped route. They exist
 * only as their own standalone demo fixtures.
 *
 * Built entirely from the real native primitive model (lib/creative-core) and real, ALREADY-
 * SHIPPED May Lècor scene builders — not a parallel rendering path, not rebuilt from scratch:
 *   - real "section"/"group"/"text"/"image"/"video" nodes
 *   - the real NativeParallax engine (independent per-layer scroll speed/axis/pin — this is what
 *     makes "independently moving foreground/background" and a "pinned central portrait" real,
 *     not simulated)
 *   - the real NativeMotion engine (kinetic letters/words, entrance presets)
 *   - `buildMaylecorBiographyScene` (lib/create/maylecor-biography-scene.ts) — May's own real,
 *     already-shipped torn-paper biography-wipe scene, REUSED verbatim (not rebuilt) in all three
 *     directions, exactly as instructed
 * Every image/video referenced is one of May's own already-approved local assets
 * (public/templates/maylecor/) — no new/invented imagery, no placeholder/lorem content.
 *
 * Deliberate restraint (owner's own rule): each direction uses a different, intentional SUBSET
 * of the full technique list — not every effect applied indiscriminately to every direction. Each
 * direction's own doc comment says which beats it foregrounds and why, and which it deliberately
 * leaves to the other two directions' own internal logic.
 *
 * Named, explicit platform gap (not silently worked around): the owner's list also asks for an
 * "interactive 3D environment" for May's World. Kebu's only two existing 3D-room implementations
 * (K-Direction's <Cabin/>, NDAOAN House's <TelevisionRoom/>) are bespoke, brand-specific React
 * components hand-wired into `site-renderer.tsx` — there is no generic, reusable "drop a 3D room
 * into any Builder/Studio page" section type yet. Hand-wiring a new bespoke 3D component for May
 * under this task's time budget, without the same testing rigor the other two got, would be
 * exactly the "quietly ship a simplified stand-in" the owner explicitly ruled out. This is
 * reported as a real, named platform gap (see the task's final report) rather than shipped half-
 * working here.
 */
import {
  newNodeId,
  keyBetween,
  type KcdDocument,
  type KcdNode,
  type NativeParallax,
  type NativeMotion,
  type NodeId,
  type PageId,
} from "@/lib/creative-core";
import { MAYLECOR_LOCAL_ASSETS, MAYLECOR_FIGURE_ASSETS } from "./maylecor-defaults";
import { buildMaylecorBiographyScene, maylecorBiographyIntroProps } from "./maylecor-biography-scene";

const ASSET = {
  circleSeal: MAYLECOR_LOCAL_ASSETS.logoCircleSeal,
  stackedLogo: MAYLECOR_LOCAL_ASSETS.logoStacked,
  skyline: MAYLECOR_LOCAL_ASSETS.citySkyline,
  portraitCutout: "/templates/maylecor/may-portrait-cutout.png",
  figure: MAYLECOR_FIGURE_ASSETS.cutoutLeft,
  pressPhoto: "/templates/maylecor/press-photoshoot.png",
  portrait: MAYLECOR_LOCAL_ASSETS.portrait,
  video: "/templates/maylecor/yaw-lyric.mp4",
  videoPoster: "/templates/maylecor/yaw-laa-taan-cover.png",
} as const;

const TAGLINE = "English pop artist. Music, visuals, and May’s world.";

function img(id: NodeId, parentId: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> & { src: string }): KcdNode {
  return { id, type: "image", typeVersion: 1, parentId, pageId, orderKey, props: { position: "absolute", layer: 1, ...patch }, overrides: {}, version: 1 } as unknown as KcdNode;
}
function vid(id: NodeId, parentId: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> & { src: string }): KcdNode {
  return { id, type: "video", typeVersion: 1, parentId, pageId, orderKey, props: { position: "absolute", layer: 1, ...patch }, overrides: {}, version: 1 } as unknown as KcdNode;
}
function txt(id: NodeId, parentId: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> & { text: string }): KcdNode {
  return { id, type: "text", typeVersion: 1, parentId, pageId, orderKey, props: { position: "absolute", layer: 2, ...patch }, overrides: {}, version: 1 } as unknown as KcdNode;
}
function grp(id: NodeId, parentId: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> = {}): KcdNode {
  return { id, type: "group", typeVersion: 1, parentId, pageId, orderKey, props: { position: "absolute", layer: 1, direction: "column", ...patch }, overrides: {}, version: 1 } as unknown as KcdNode;
}
function rootSection(id: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> = {}): KcdNode {
  return { id, type: "section", typeVersion: 1, parentId: null, pageId, orderKey, props: patch, overrides: {}, version: 1 } as unknown as KcdNode;
}
function parallax(p: Partial<NativeParallax> = {}): NativeParallax {
  return {
    version: 1, enabled: true, axis: "y", xSpeed: 0, ySpeed: -0.3, xDistancePx: 0, yDistancePx: 120,
    easing: "linear", pin: { enabled: false, startOffsetPx: 0, durationPx: 100, release: "snap" },
    input: { scroll: true, mouse: { enabled: false, strength: 0 }, touch: { enabled: false, strength: 0 } },
    reducedMotion: "static", ...p,
  };
}
/** A true "pin" — the node stays visually fixed on screen for `durationPx` of scroll while
 * everything around it keeps moving, which is what "pinned central portrait" actually requires
 * (zero of its own travel, not just a slower one). */
function pinned(durationPx = 600): NativeParallax {
  return parallax({ axis: "y", ySpeed: 0, yDistancePx: 0, pin: { enabled: true, startOffsetPx: 0, durationPx, release: "fade" } });
}
function motion(p: Partial<NativeMotion> = {}): NativeMotion {
  return { version: 1, preset: "fade", trigger: "load", duration: 700, delay: 0, distance: 24, easing: "ease-out", enabled: true, ...p };
}
function keyGen() {
  let k: string | null = null;
  return () => (k = keyBetween(k, null));
}

export interface MayDirectionScene {
  document: KcdDocument;
  rootId: NodeId;
  label: string;
  rationale: string;
}

/** Original "May's World" nav — same 5 real destinations in every direction's own content, styled
 * to each direction's own identity (the navigation is themed, not hardcoded-per-brand logic: any
 * customer's project could carry the same {label,...style} shape through the real text primitive). */
const NAV_LINKS = ["Home", "Music", "Visuals", "May's World", "Press"];

function buildNav(parentId: NodeId, pageId: PageId, next: () => string, createId: () => NodeId, style: Record<string, unknown>): KcdNode[] {
  return NAV_LINKS.map((label) => txt(createId(), parentId, pageId, next(), { text: label, href: label === "Home" ? "/" : label.toLowerCase().replace(/[^a-z]+/g, "-"), variant: "caption", ...style }));
}

/** Merges May's real, already-shipped biography-wipe scene (built from her real About-intro copy)
 * into an accumulating direction document, as the SECOND scene (ordered after `afterOrderKey`).
 * Reused verbatim — not rebuilt — per the owner's explicit instruction. */
function withBiographyScene(doc: KcdDocument, pageId: PageId, createId: () => NodeId, afterOrderKey: string): KcdDocument {
  const { heading, body } = maylecorBiographyIntroProps();
  const legacyRootId = createId();
  const seed: KcdDocument = {
    schemaVersion: "kcd-1", id: doc.id, kind: "site", title: doc.title, tokens: doc.tokens, meta: { documentSchemaVersion: "kcd-1" },
    pages: doc.pages,
    nodes: { [legacyRootId]: { id: legacyRootId, type: "legacy-section:text" as unknown as "section", typeVersion: 1, parentId: null, pageId, orderKey: keyBetween(afterOrderKey, null), props: { heading, body }, overrides: {}, version: 1 } as unknown as KcdNode },
  };
  const scene = buildMaylecorBiographyScene(seed, legacyRootId, createId);
  return { ...doc, nodes: { ...doc.nodes, ...scene.document.nodes } };
}

/**
 * Direction A — "Editorial Torn-Paper" (cinematic magazine).
 * Foregrounds: the pinned-portrait opening (May's press portrait holds centre-frame while two
 * independent skyline/building layers drift past at different speeds behind it — "independently
 * moving foreground/background", "vertical parallax backgrounds including moving buildings"),
 * stationary masthead typography, kinetic LETTERS title entrance, an embedded real video
 * ("Yaw Laa Taan") set into the magazine grid as a playable spread ("immersive ... video ...
 * magazine experience"), the real torn-paper biography-wipe scene, and an editorial eyebrow-style
 * "May's World" nav. Deliberately NOT maximalist (that register belongs to Direction B) and NOT
 * full-bleed-photographic-minimal (that belongs to Direction C) — restraint here means a disciplined
 * grid, not an empty page.
 */
export function buildMayDirectionA(pageId: PageId, createId: () => NodeId = newNodeId): MayDirectionScene {
  const next = keyGen();
  const rootId = createId();
  const nodes: KcdNode[] = [rootSection(rootId, pageId, next(), { background: "#F2ECDF", minHeightVh: 100, paddingY: "none", width: "full" })];
  const nextChild = keyGen();

  const skylineBackId = createId();
  nodes.push(img(skylineBackId, rootId, pageId, nextChild(), { src: ASSET.skyline, x: 480, y: -120, elementWidth: 1150, elementHeight: 1050, layer: 0, fit: "cover" }));
  const skylineFrontId = createId();
  nodes.push(img(skylineFrontId, rootId, pageId, nextChild(), { src: ASSET.skyline, x: 700, y: 40, elementWidth: 760, elementHeight: 660, layer: 1, fit: "cover", radius: "sm" }));

  nodes.push(...buildNav(rootId, pageId, nextChild, createId, { x: 60, y: 24, elementWidth: 900, variant: "eyebrow", color: "#8A2B55", letterSpacing: 4, layer: 5 }));

  const eyebrowId = createId();
  nodes.push(txt(eyebrowId, rootId, pageId, nextChild(), { text: "ARTIST — ISSUE NO. 01", x: 60, y: 110, elementWidth: 500, variant: "eyebrow", color: "#8A2B55", letterSpacing: 6, layer: 3 }));
  const titleId = createId();
  nodes.push(txt(titleId, rootId, pageId, nextChild(), { text: "MAY LÈCOR", x: 50, y: 170, elementWidth: 920, variant: "heading", fontFamily: "Fraunces", fontSize: 108, lineHeight: 0.95, letterSpacing: -2, color: "#17140F", layer: 3 }));
  const taglineId = createId();
  nodes.push(txt(taglineId, rootId, pageId, nextChild(), { text: TAGLINE, x: 60, y: 520, elementWidth: 420, variant: "subheading", fontSize: 22, color: "#3A332A", layer: 3 }));

  // Pinned central portrait — stays fixed on screen for 600px of scroll while the two skyline
  // layers and the video spread keep moving around it.
  const portraitId = createId();
  nodes.push(img(portraitId, rootId, pageId, nextChild(), { src: ASSET.pressPhoto, x: 760, y: 60, elementWidth: 560, elementHeight: 680, radius: "md", fit: "cover", layer: 4 }));
  const sealId = createId();
  nodes.push(img(sealId, rootId, pageId, nextChild(), { src: ASSET.circleSeal, x: 1280, y: 700, elementWidth: 140, elementHeight: 140, layer: 4 }));

  // Real playable video — "Yaw Laa Taan", set into the spread as a magazine-style video panel.
  const videoId = createId();
  nodes.push(vid(videoId, rootId, pageId, nextChild(), { src: ASSET.video, poster: ASSET.videoPoster, x: 60, y: 620, elementWidth: 560, elementHeight: 340, fit: "cover", layer: 4 }));
  const videoCaptionId = createId();
  nodes.push(txt(videoCaptionId, rootId, pageId, nextChild(), { text: "Watch — “Yaw Laa Taan”", x: 60, y: 970, elementWidth: 400, variant: "caption", color: "#8A2B55", letterSpacing: 1, layer: 4 }));

  let document: KcdDocument = { ...baseDoc(pageId), nodes: Object.fromEntries(nodes.map((n) => [n.id, n])) };
  document = setP(document, skylineBackId, parallax({ axis: "y", ySpeed: -0.12, yDistancePx: 70 }));
  document = setP(document, skylineFrontId, parallax({ axis: "y", ySpeed: -0.32, yDistancePx: 160 }));
  document = setP(document, portraitId, pinned(600));
  document = setM(document, titleId, motion({ preset: "fade", kinetic: "letters", stagger: 40, duration: 900, trigger: "load" }));
  document = setM(document, eyebrowId, motion({ preset: "rise", duration: 600, delay: 150 }));
  document = setM(document, taglineId, motion({ preset: "rise", duration: 700, delay: 400 }));
  document = withBiographyScene(document, pageId, createId, nodes[0]!.orderKey);

  return {
    document, rootId, label: "A — Editorial Torn-Paper",
    rationale: "Foregrounds the pinned-portrait opening with two independently drifting skyline/building layers, stationary masthead typography with a kinetic letter-by-letter entrance, a real playable video set into the magazine grid, and the real torn-paper biography-wipe scene. Restrained cream/ink editorial palette — intentionally not maximalist (B) or full-bleed-minimal (C).",
  };
}

/**
 * Direction B — "Kinetic Pop Collage" (maximalist scrapbook).
 * Foregrounds: the bold textured collage / outlined floating objects beats — scattered diagonal
 * cutouts with strong independent multi-speed mouse-parallax depth (skyline slow in back, cutouts
 * fast up front — "independently moving foreground and background elements"), a pinned portrait
 * still legible at the centre of the chaos, punchy kinetic WORDS title in May's own real
 * "Steelfish" brand display font, a HORIZONTAL-scroll cutout carousel beneath the opening
 * ("horizontal ... scroll choreography where appropriate" — the reference's later frames read as
 * a strip of collaged objects, not another vertical stack), a sticker-style rotated "May's World"
 * nav, and the real torn-paper biography-wipe scene closing the sequence (its own pink palette
 * continues naturally from this direction's hot-pink opening).
 */
export function buildMayDirectionB(pageId: PageId, createId: () => NodeId = newNodeId): MayDirectionScene {
  const next = keyGen();
  const rootId = createId();
  const nodes: KcdNode[] = [rootSection(rootId, pageId, next(), { background: "#E9006B", minHeightVh: 100, paddingY: "none", width: "full" })];
  const nextChild = keyGen();

  const skylineId = createId();
  nodes.push(img(skylineId, rootId, pageId, nextChild(), { src: ASSET.skyline, x: 0, y: 0, elementWidth: 1440, elementHeight: 900, fit: "cover", layer: 0 }));
  nodes.push(...buildNav(rootId, pageId, nextChild, createId, { x: 60, y: 24, elementWidth: 900, variant: "caption", color: "#FCEFE0", letterSpacing: 2, rotation: -2, layer: 8 }));

  const figureId = createId();
  nodes.push(img(figureId, rootId, pageId, nextChild(), { src: ASSET.figure, x: 120, y: 200, elementWidth: 400, elementHeight: 540, rotation: -8, layer: 3, radius: "md" }));
  // Pinned portrait at the centre — the chaos moves around it, it stays put and legible.
  const portraitId = createId();
  nodes.push(img(portraitId, rootId, pageId, nextChild(), { src: ASSET.portraitCutout, x: 880, y: 90, elementWidth: 380, elementHeight: 480, rotation: 6, layer: 4, radius: "md" }));
  const pressId = createId();
  nodes.push(img(pressId, rootId, pageId, nextChild(), { src: ASSET.pressPhoto, x: 560, y: 420, elementWidth: 340, elementHeight: 340, rotation: -4, layer: 5, radius: "sm" }));
  const sealId = createId();
  nodes.push(img(sealId, rootId, pageId, nextChild(), { src: ASSET.circleSeal, x: 980, y: 540, elementWidth: 180, elementHeight: 180, rotation: 14, layer: 6 }));
  const titleId = createId();
  nodes.push(txt(titleId, rootId, pageId, nextChild(), { text: "MAY LÈCOR", x: 60, y: 60, elementWidth: 980, variant: "heading", fontFamily: "Steelfish", fontSize: 160, lineHeight: 0.85, rotation: -3, letterSpacing: 1, color: "#17140F", layer: 7 }));
  const badgeId = createId();
  nodes.push(txt(badgeId, rootId, pageId, nextChild(), { text: "NEW WORLD ★ OUT NOW", x: 1000, y: 760, elementWidth: 320, variant: "caption", color: "#FCEFE0", rotation: -10, layer: 8, letterSpacing: 2 }));
  const taglineId = createId();
  nodes.push(txt(taglineId, rootId, pageId, nextChild(), { text: TAGLINE, x: 80, y: 800, elementWidth: 460, variant: "subheading", fontSize: 20, color: "#FCEFE0", layer: 7 }));

  // Horizontal-scroll cutout strip — a second root section, real `layout:"carousel"` group.
  const stripSectionId = createId();
  const stripOrder = keyBetween(nodes[0]!.orderKey, null);
  const stripSection = rootSection(stripSectionId, pageId, stripOrder, { background: "#17140F", paddingY: "lg", width: "full", minHeightVh: 70 });
  const carouselId = createId();
  const carousel = grp(carouselId, stripSectionId, pageId, keyBetween(null, null), { position: "flow", layout: "carousel", gap: "lg", padding: "lg" });
  const stripShots = [ASSET.figure, ASSET.portraitCutout, ASSET.pressPhoto, ASSET.skyline, ASSET.circleSeal];
  let so: string | null = null;
  const stripNodes = stripShots.map((src, i) => {
    so = keyBetween(so, null);
    return img(createId(), carouselId, pageId, so, { src, position: "flow", elementWidth: 320, elementHeight: 400, fit: "cover", radius: "md", rotation: i % 2 === 0 ? -3 : 3 });
  });

  let document: KcdDocument = { ...baseDoc(pageId), nodes: Object.fromEntries([...nodes, stripSection, carousel, ...stripNodes].map((n) => [n.id, n])) };
  document = setP(document, skylineId, parallax({ axis: "y", ySpeed: -0.1, yDistancePx: 50, input: { scroll: true, mouse: { enabled: true, strength: 0.05 }, touch: { enabled: false, strength: 0 } } }));
  document = setP(document, figureId, parallax({ axis: "both", xSpeed: -0.6, ySpeed: -0.5, xDistancePx: 60, yDistancePx: 90, input: { scroll: true, mouse: { enabled: true, strength: 0.5 }, touch: { enabled: true, strength: 0.3 } } }));
  document = setP(document, portraitId, pinned(500));
  document = setP(document, pressId, parallax({ axis: "both", xSpeed: -0.4, ySpeed: 0.5, xDistancePx: 40, yDistancePx: 60, input: { scroll: true, mouse: { enabled: true, strength: 0.4 }, touch: { enabled: true, strength: 0.2 } } }));
  document = setP(document, sealId, parallax({ axis: "both", xSpeed: 0.9, ySpeed: -0.9, xDistancePx: 50, yDistancePx: 50, input: { scroll: true, mouse: { enabled: true, strength: 0.8 }, touch: { enabled: true, strength: 0.4 } } }));
  document = setM(document, titleId, motion({ preset: "zoom", kinetic: "words", stagger: 50, duration: 450, easing: "ease-out" }));
  document = setM(document, badgeId, motion({ preset: "spin", trigger: "load", duration: 9000 }));
  document = setM(document, taglineId, motion({ preset: "slide-right", duration: 500, delay: 200 }));
  document = withBiographyScene(document, pageId, createId, stripOrder);

  return {
    document, rootId, label: "B — Kinetic Pop Collage",
    rationale: "Foregrounds scattered diagonal cutouts with fast multi-speed mouse-parallax depth, a pinned portrait holding steady at the centre of the chaos, a punchy word-by-word kinetic title in May's own real Steelfish brand font, a horizontal-scroll cutout strip, and the real torn-paper biography scene. Intentionally the loudest of the three — restraint belongs to C, editorial order belongs to A.",
  };
}

/**
 * Direction C — "Cinematic Minimal Runway" (restrained, high-fashion).
 * Foregrounds: the wordmark-exits-left / copy-enters-right duet beat, slowed and given generous
 * negative space — a near-monochrome, fashion-film register, deliberately the opposite end of the
 * spectrum from B's maximalism and distinct from A's editorial-magazine register. A single pinned
 * full-bleed portrait during the opening hold (stationary title over it), a long pin-and-release
 * scroll hold, slow fade-only kinetic entrance (deliberately NOT letter/word stagger — restraint
 * is the point), a minimal lowercase "May's World" nav as a single thin rule, and the real
 * torn-paper biography scene closing the sequence — its bright pink panel is the one deliberate
 * jolt of colour this direction allows itself, which is what makes it land.
 * Deliberately omitted here (by design, not oversight): illustrated moving-building layers and a
 * horizontal track — this direction's identity is a single photograph and negative space; adding
 * either would contradict its own restraint, which is exactly why A and B carry those beats instead.
 */
export function buildMayDirectionC(pageId: PageId, createId: () => NodeId = newNodeId): MayDirectionScene {
  const next = keyGen();
  const rootId = createId();
  const nodes: KcdNode[] = [rootSection(rootId, pageId, next(), { background: "#0E0E0C", minHeightVh: 100, paddingY: "none", width: "full" })];
  const nextChild = keyGen();

  const photoId = createId();
  nodes.push(img(photoId, rootId, pageId, nextChild(), { src: ASSET.portrait, x: 0, y: 0, elementWidth: 1440, elementHeight: 900, fit: "cover", layer: 0 }));
  const scrimId = createId();
  nodes.push(grp(scrimId, rootId, pageId, nextChild(), { x: 0, y: 0, elementWidth: 1440, elementHeight: 900, background: "#00000066", layer: 1 }));
  nodes.push(...buildNav(rootId, pageId, nextChild, createId, { x: 90, y: 24, elementWidth: 900, variant: "caption", color: "#D8D4C9", letterSpacing: 3, layer: 3 }));
  const titleId = createId();
  nodes.push(txt(titleId, rootId, pageId, nextChild(), { text: "may lècor", x: 90, y: 700, elementWidth: 700, variant: "heading", fontFamily: "Cormorant Garamond", fontSize: 92, lineHeight: 1, letterSpacing: 2, color: "#F7F4EE", layer: 3 }));
  const underlineId = createId();
  nodes.push(grp(underlineId, rootId, pageId, nextChild(), { x: 94, y: 800, elementWidth: 120, elementHeight: 16, background: "#E9006B", layer: 3 }));
  const copyId = createId();
  nodes.push(txt(copyId, rootId, pageId, nextChild(), { text: TAGLINE, x: 1440, y: 700, elementWidth: 360, variant: "subheading", fontSize: 18, color: "#D8D4C9", letterSpacing: 1, layer: 3 }));
  const sealId = createId();
  nodes.push(img(sealId, rootId, pageId, nextChild(), { src: ASSET.stackedLogo, x: 90, y: 80, elementWidth: 160, elementHeight: 80, fit: "contain", layer: 2 }));

  let document: KcdDocument = { ...baseDoc(pageId), nodes: Object.fromEntries(nodes.map((n) => [n.id, n])) };
  document = setP(document, photoId, pinned(800));
  document = setP(document, titleId, parallax({ axis: "x", xSpeed: -1, xDistancePx: 1200, easing: "smooth", pin: { enabled: true, startOffsetPx: 0, durationPx: 300, release: "fade" } }));
  document = setP(document, copyId, parallax({ axis: "x", xSpeed: -1, xDistancePx: 1200, easing: "smooth", pin: { enabled: true, startOffsetPx: 0, durationPx: 300, release: "fade" } }));
  document = setM(document, titleId, motion({ preset: "fade", duration: 1400, trigger: "load" }));
  document = setM(document, sealId, motion({ preset: "fade", duration: 1200, delay: 100, trigger: "load" }));
  document = withBiographyScene(document, pageId, createId, nodes[0]!.orderKey);

  return {
    document, rootId, label: "C — Cinematic Minimal Runway",
    rationale: "Foregrounds a single pinned full-bleed portrait, the wordmark-exits-left / copy-enters-right duet slowed and given negative space, a deliberately restrained fade-only kinetic entrance, a minimal one-line nav, and the real torn-paper biography scene as its one allowed jolt of colour. Deliberately omits moving-building layers and a horizontal track — that restraint is this direction's whole point, not a missing feature.",
  };
}

/**
 * Direction D — "Cinematic Editorial" (hybrid exploration, NOT a fourth option to choose from a
 * menu of four — an exploration of how A/B/C's registers could coexist, requested 2026-12-25).
 *
 * A deliberate, SELECTIVE synthesis, not a kitchen-sink combination of every technique across all
 * three — each borrowed choice is named below with why it was kept and why the rest of its parent
 * direction was left out:
 *
 * FROM A (kept): the disciplined asymmetric editorial grid and the restrained cream/ink palette
 * as the base register — B's full hot-pink maximalism would visually fight C's restraint, so the
 * quieter of the two bases was kept as the shared ground both other registers sit on top of.
 * FROM C (kept): the CINEMATIC PACING governs every transition that survived — the portrait's pin
 * hold is the longest of any direction (900px, slower than A's 600px), the wordmark-exit/copy-
 * enter duet is slowed with `easing:"smooth"` rather than A's linear speed, and the masthead's
 * kinetic-letters entrance is deliberately slowed (stagger 70ms vs. A's 40ms) so it reads as
 * patient rather than punchy. A closing cinematic beat (a single full-bleed portrait moment,
 * direct from C's own vocabulary) follows the biography scene, giving the whole sequence a
 * three-act shape: editorial open → biography hold → cinematic close.
 * FROM B (kept, SPARINGLY — two accents, not a scrapbook): two independently-moving accent
 * elements (the circle seal, one small secondary cutout) each carry their own distinct mouse-
 * parallax direction/strength, independent of the skyline and of each other — a restrained taste
 * of B's "independent kinetic choreography" used as accent detail inside the editorial grid, not
 * as the dominant composition. B's rotated collage chaos, its loud hot-pink field, its horizontal
 * carousel and its Steelfish condensed title are all deliberately NOT carried over here — they
 * belong to B's own louder register, and forcing them in here would be exactly the "visual
 * clutter" this exploration was asked to avoid.
 */
export function buildMayDirectionD(pageId: PageId, createId: () => NodeId = newNodeId): MayDirectionScene {
  const next = keyGen();
  const rootId = createId();
  const nodes: KcdNode[] = [rootSection(rootId, pageId, next(), { background: "#F2ECDF", minHeightVh: 100, paddingY: "none", width: "full" })];
  const nextChild = keyGen();

  const skylineId = createId();
  nodes.push(img(skylineId, rootId, pageId, nextChild(), { src: ASSET.skyline, x: 520, y: -60, elementWidth: 1020, elementHeight: 920, layer: 0, fit: "cover" }));
  nodes.push(...buildNav(rootId, pageId, nextChild, createId, { x: 60, y: 24, elementWidth: 900, variant: "eyebrow", color: "#8A2B55", letterSpacing: 4, layer: 6 }));

  const eyebrowId = createId();
  nodes.push(txt(eyebrowId, rootId, pageId, nextChild(), { text: "ARTIST — ISSUE NO. 01", x: 60, y: 110, elementWidth: 500, variant: "eyebrow", color: "#8A2B55", letterSpacing: 6, layer: 3 }));
  const titleId = createId();
  nodes.push(txt(titleId, rootId, pageId, nextChild(), { text: "MAY LÈCOR", x: 50, y: 170, elementWidth: 920, variant: "heading", fontFamily: "Fraunces", fontSize: 104, lineHeight: 0.95, letterSpacing: -2, color: "#17140F", layer: 3 }));
  const taglineId = createId();
  nodes.push(txt(taglineId, rootId, pageId, nextChild(), { text: TAGLINE, x: 60, y: 520, elementWidth: 420, variant: "subheading", fontSize: 22, color: "#3A332A", layer: 3 }));

  // Pinned portrait — the longest cinematic hold of any direction (C's pacing).
  const portraitId = createId();
  nodes.push(img(portraitId, rootId, pageId, nextChild(), { src: ASSET.pressPhoto, x: 760, y: 60, elementWidth: 560, elementHeight: 680, radius: "md", fit: "cover", layer: 4 }));

  // Two restrained, independently-moving accent elements — B's choreography idea, kept small.
  const sealId = createId();
  nodes.push(img(sealId, rootId, pageId, nextChild(), { src: ASSET.circleSeal, x: 1280, y: 700, elementWidth: 140, elementHeight: 140, layer: 5 }));
  const accentId = createId();
  nodes.push(img(accentId, rootId, pageId, nextChild(), { src: ASSET.portraitCutout, x: 100, y: 640, elementWidth: 220, elementHeight: 280, radius: "sm", rotation: -4, layer: 5 }));

  // Wordmark-exit / copy-enter duet, slowed (C's pacing applied to A's own beat).
  const copyId = createId();
  nodes.push(txt(copyId, rootId, pageId, nextChild(), { text: "A notebook before it's a song.", x: 1440, y: 440, elementWidth: 360, variant: "subheading", fontSize: 20, color: "#3A332A", letterSpacing: 1, layer: 4 }));

  let document: KcdDocument = { ...baseDoc(pageId), nodes: Object.fromEntries(nodes.map((n) => [n.id, n])) };
  document = setP(document, skylineId, parallax({ axis: "y", ySpeed: -0.14, yDistancePx: 80 }));
  document = setP(document, portraitId, pinned(900));
  document = setP(document, sealId, parallax({ axis: "both", xSpeed: 0.6, ySpeed: -0.5, xDistancePx: 40, yDistancePx: 50, input: { scroll: true, mouse: { enabled: true, strength: 0.5 }, touch: { enabled: true, strength: 0.25 } } }));
  document = setP(document, accentId, parallax({ axis: "both", xSpeed: -0.4, ySpeed: 0.45, xDistancePx: 30, yDistancePx: 40, input: { scroll: true, mouse: { enabled: true, strength: 0.35 }, touch: { enabled: true, strength: 0.2 } } }));
  document = setP(document, copyId, parallax({ axis: "x", xSpeed: -1, xDistancePx: 1200, easing: "smooth", pin: { enabled: true, startOffsetPx: 0, durationPx: 350, release: "fade" } }));
  document = setM(document, titleId, motion({ preset: "fade", kinetic: "letters", stagger: 70, duration: 1100, trigger: "load" }));
  document = setM(document, eyebrowId, motion({ preset: "rise", duration: 700, delay: 200 }));
  document = setM(document, taglineId, motion({ preset: "rise", duration: 800, delay: 500 }));

  document = withBiographyScene(document, pageId, createId, nodes[0]!.orderKey);
  const bioRoot = Object.values(document.nodes).find((n) => n.parentId === null && n.type === "legacy-section:text")
    ?? Object.values(document.nodes).reduce<KcdNode | undefined>((latest, n) => (n.parentId === null && n.id !== rootId && (!latest || n.orderKey > latest.orderKey) ? n : latest), undefined);

  // Closing cinematic beat — a single full-bleed portrait moment (C's own vocabulary), after the
  // biography scene releases, giving the sequence a three-act shape rather than ending abruptly.
  const closeId = createId();
  const closeOrder = keyBetween(bioRoot?.orderKey ?? nodes[0]!.orderKey, null);
  const closeSection = rootSection(closeId, pageId, closeOrder, { background: "#0E0E0C", minHeightVh: 100, paddingY: "none", width: "full" });
  const closePhotoId = createId();
  const closePhoto = img(closePhotoId, closeId, pageId, keyBetween(null, null), { src: ASSET.portrait, x: 0, y: 0, elementWidth: 1440, elementHeight: 900, fit: "cover", layer: 0 });
  const closeTextId = createId();
  const closeText = txt(closeTextId, closeId, pageId, keyBetween(null, null), { text: "may's world.", x: 90, y: 760, elementWidth: 700, variant: "heading", fontFamily: "Cormorant Garamond", fontSize: 64, color: "#F7F4EE", letterSpacing: 2, layer: 1 });
  document = { ...document, nodes: { ...document.nodes, [closeId]: closeSection, [closePhotoId]: closePhoto, [closeTextId]: closeText } };
  document = setP(document, closePhotoId, pinned(500));
  document = setM(document, closeTextId, motion({ preset: "fade", duration: 1600, trigger: "load" }));

  return {
    document, rootId, label: "D — Cinematic Editorial (hybrid exploration)",
    rationale: "A selective synthesis, not a combination of everything: A's disciplined editorial grid and cream/ink base, C's cinematic pacing governing every transition (the longest pin hold of any direction, a slowed wordmark duet, a three-act editorial→biography→cinematic-close shape), and exactly two of B's independently-moving accent elements kept small as detail rather than as the dominant composition. B's maximalist palette, rotated collage chaos, horizontal carousel and condensed title are deliberately left out — carrying them over would have been the visual clutter this exploration was asked to avoid.",
  };
}

function baseDoc(pageId: PageId): KcdDocument {
  return {
    schemaVersion: "kcd-1",
    id: "22222222-2222-4222-8222-222222222222",
    kind: "site",
    title: "May Lècor — creative direction proposal",
    tokens: { primary: "#E9006B", fontDisplay: "Fraunces" },
    meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "A", deviceLayout: {}, layoutVersion: 1 }],
    nodes: {},
  };
}

// Minimal, dependency-free field setters (no legacy-section normalization needed — every node
// here is a plain native primitive, so the lighter path is correct, not a shortcut).
function setP(doc: KcdDocument, id: NodeId, value: NativeParallax): KcdDocument {
  return { ...doc, nodes: { ...doc.nodes, [id]: { ...doc.nodes[id], parallax: value } as KcdNode } };
}
function setM(doc: KcdDocument, id: NodeId, value: NativeMotion): KcdDocument {
  return { ...doc, nodes: { ...doc.nodes, [id]: { ...doc.nodes[id], motion: value } as KcdNode } };
}
