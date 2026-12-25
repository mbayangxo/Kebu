/**
 * May Lècor — a SINGLE opening composition (not a full website), built from REAL newly-extracted
 * photographic cutouts and a real independently-editable architectural cutout, per the owner's
 * 2026-12-25 rejection and required redesign.
 *
 * Every non-rectangular asset referenced here was produced this session with Kebu's own real,
 * already-shipped pixel-mask engine (`lib/create/cutout-mask.ts` — flood-fill, magic wand, brush,
 * feather — no ML model, no segmentation provider, because none is configured in this
 * environment) against May's own real source photographs. See the task report for the exact
 * script, the exact wand/brush parameters used, and — honestly — where the tool's precision
 * broke down on a harder case. These are NOT the site's existing `may-figure.png`/`portrait.jpg`
 * rectangles with a decorative mask drawn over them:
 *   - `/templates/maylecor/proposal-cutouts/portrait-cutout.png` — May's real headshot/shoulders,
 *     segmented from its plain studio backdrop via `removePlainBackground` + a light feather.
 *     Natural hair-strand edges, no added outline.
 *   - `/templates/maylecor/proposal-cutouts/gown-upper-cutout.png` — the upper body/sleeves/bodice
 *     of one of May's real gown photographs, segmented from a genuinely busy backdrop (a draped
 *     curtain and stone columns) via several real magic-wand clicks per background region plus a
 *     real brush pass to clear the flanking floral props — the "complex scenes need the wand and
 *     brush" case the engine's own doc comment names.
 *   - `/templates/maylecor/proposal-cutouts/tower-cutout.png` — ONE individual building,
 *     hand-rotoscoped with the real brush tool out of the site's single flattened skyline image
 *     (`city-skyline.png`), so it can move independently of the rest of the skyline — the
 *     "architectural cutouts ... as independently editable assets" requirement, demonstrated on
 *     one real building rather than claimed in the abstract.
 *
 * What this intentionally is NOT: a full page, a nav, a biography scene, multiple pages. Per
 * instruction, this is the opening composition only, to be reviewed before any further proposal.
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
import { MAYLECOR_LOCAL_ASSETS } from "./maylecor-defaults";

const ASSET = {
  skylineFull: MAYLECOR_LOCAL_ASSETS.citySkyline,
  tower: "/templates/maylecor/proposal-cutouts/tower-cutout.png",
  portraitCutout: "/templates/maylecor/proposal-cutouts/portrait-cutout.png",
  gownCutout: "/templates/maylecor/proposal-cutouts/gown-upper-cutout.png",
} as const;

function img(id: NodeId, parentId: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> & { src: string }): KcdNode {
  return { id, type: "image", typeVersion: 1, parentId, pageId, orderKey, props: { position: "absolute", layer: 1, ...patch }, overrides: {}, version: 1 } as unknown as KcdNode;
}
function txt(id: NodeId, parentId: NodeId, pageId: PageId, orderKey: string, patch: Record<string, unknown> & { text: string }): KcdNode {
  return { id, type: "text", typeVersion: 1, parentId, pageId, orderKey, props: { position: "absolute", layer: 2, ...patch }, overrides: {}, version: 1 } as unknown as KcdNode;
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
function pinned(durationPx = 700): NativeParallax {
  return parallax({ axis: "y", ySpeed: 0, yDistancePx: 0, pin: { enabled: true, startOffsetPx: 0, durationPx, release: "fade" } });
}
function motion(p: Partial<NativeMotion> = {}): NativeMotion {
  return { version: 1, preset: "fade", trigger: "load", duration: 700, delay: 0, distance: 24, easing: "ease-out", enabled: true, ...p };
}
function keyGen() { let k: string | null = null; return () => (k = keyBetween(k, null)); }
function setP(doc: KcdDocument, id: NodeId, value: NativeParallax): KcdDocument { return { ...doc, nodes: { ...doc.nodes, [id]: { ...doc.nodes[id], parallax: value } as KcdNode } }; }
function setM(doc: KcdDocument, id: NodeId, value: NativeMotion): KcdDocument { return { ...doc, nodes: { ...doc.nodes, [id]: { ...doc.nodes[id], motion: value } as KcdNode } }; }

export interface MayOpeningLayer { id: string; name: string; describes: string }

export interface MayCutoutLibraryOpening {
  document: KcdDocument;
  layers: MayOpeningLayer[];
}

/**
 * Independent layers, back to front (this is the "visual breakdown of the independent layers"
 * the report presents alongside this function):
 *   L1 background  — the existing full skyline (slow vertical drift, the base cityscape)
 *   L2 midground   — the one newly-extracted independent tower (its own, faster vertical drift —
 *                     genuinely demonstrates "independent buildings... at different speeds",
 *                     not a claim about the rest of the skyline, which stays one fused image here)
 *   L3 subject     — May's real portrait cutout, PINNED (stationary) for the opening hold
 *   L4 foreground  — May's real gown-photo cutout, independently drifting on its own path,
 *                     separate from the tower and from the portrait
 *   L5 typography  — "MAY LÈCOR", stationary during the pinned hold, kinetic-letters entrance only
 */
export function buildMayCutoutLibraryOpening(pageId: PageId, createId: () => NodeId = newNodeId): MayCutoutLibraryOpening {
  const next = keyGen();
  const rootId = createId();
  const nodes: KcdNode[] = [rootSection(rootId, pageId, next(), { background: "#141018", minHeightVh: 100, paddingY: "none", width: "full" })];
  const nextChild = keyGen();

  const skylineId = createId();
  nodes.push(img(skylineId, rootId, pageId, nextChild(), { src: ASSET.skylineFull, x: 0, y: 40, elementWidth: 1440, elementHeight: 820, fit: "cover", layer: 0 }));

  const towerId = createId();
  nodes.push(img(towerId, rootId, pageId, nextChild(), { src: ASSET.tower, x: 980, y: 180, elementWidth: 150, elementHeight: 860, fit: "contain", layer: 1 }));

  const portraitId = createId();
  nodes.push(img(portraitId, rootId, pageId, nextChild(), { src: ASSET.portraitCutout, x: 500, y: 110, elementWidth: 520, elementHeight: 680, fit: "contain", layer: 3 }));

  const gownId = createId();
  nodes.push(img(gownId, rootId, pageId, nextChild(), { src: ASSET.gownCutout, x: 70, y: 420, elementWidth: 360, elementHeight: 310, fit: "contain", layer: 2 }));

  const titleId = createId();
  nodes.push(txt(titleId, rootId, pageId, nextChild(), { text: "MAY LÈCOR", x: 420, y: 760, elementWidth: 600, variant: "heading", fontFamily: "Fraunces", fontSize: 72, letterSpacing: -1, color: "#F7F4EE", layer: 4 }));

  let document: KcdDocument = {
    schemaVersion: "kcd-1", id: "33333333-3333-4333-8333-333333333333", kind: "site",
    title: "May Lècor — opening composition (cutout-library redesign)",
    tokens: { primary: "#E9006B", fontDisplay: "Fraunces" }, meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "A", deviceLayout: {}, layoutVersion: 1 }],
    nodes: Object.fromEntries(nodes.map((n) => [n.id, n])),
  };
  document = setP(document, skylineId, parallax({ axis: "y", ySpeed: -0.12, yDistancePx: 60 }));
  document = setP(document, towerId, parallax({ axis: "y", ySpeed: -0.4, yDistancePx: 220, input: { scroll: true, mouse: { enabled: true, strength: 0.15 }, touch: { enabled: false, strength: 0 } } }));
  document = setP(document, portraitId, pinned(700));
  document = setP(document, gownId, parallax({ axis: "both", xSpeed: 0.3, ySpeed: -0.35, xDistancePx: 50, yDistancePx: 140, input: { scroll: true, mouse: { enabled: true, strength: 0.4 }, touch: { enabled: true, strength: 0.2 } } }));
  document = setM(document, titleId, motion({ preset: "fade", kinetic: "letters", stagger: 55, duration: 900, trigger: "load" }));

  const layers: MayOpeningLayer[] = [
    { id: skylineId, name: "L1 — background skyline", describes: "The site's existing full skyline image, slow vertical drift (ySpeed -0.12). Not newly cut this round — kept as the base cityscape." },
    { id: towerId, name: "L2 — independent tower (new real cutout)", describes: "The one newly brush-rotoscoped building, moving at its own, faster vertical speed (-0.4) plus a small mouse-parallax amount, independent of the rest of the skyline." },
    { id: portraitId, name: "L3 — May's portrait (new real cutout, PINNED)", describes: "Real plain-background segmentation (removePlainBackground + feather). Pinned stationary for 700px of scroll, per the owner's 'keep the portrait and artist name stationary' requirement." },
    { id: gownId, name: "L4 — foreground gown cutout (new real cutout)", describes: "Real wand+brush segmentation from a busy backdrop (curtain + columns). Independently drifting on its own diagonal path, separate from the tower and the portrait." },
    { id: titleId, name: "L5 — stationary title", describes: "No parallax at all (truly static during the opening hold) — only a one-time kinetic-letters entrance on load." },
  ];
  return { document, layers };
}
