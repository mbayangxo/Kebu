/**
 * May Lècor — torn-paper biography-wipe scene, built on Kebu's real native primitive/parallax
 * engine (lib/creative-core), not hand-rolled animation code.
 *
 * Closes a genuine gap named against the Behance/Vimeo reference (see
 * docs/audits/KEBU_MAY_BEHANCE_MOTION_2026-11-05.md): "does not add ... the biography wipe" —
 * a torn-edge pink panel that rises over the preceding scene and holds/fills the viewport,
 * revealing May's real biography, before releasing back into normal scroll.
 *
 * Built the same way the real "Convert section to editable elements" Builder action would:
 * decomposeLegacySection() turns May's existing About-intro legacy text section into ordinary
 * editable native nodes (one real, reviewable transaction), then two more ordinary transactions
 * (insertNode x2 for a decorative torn-paper panel + a copy container, moveNode x2 to place the
 * real heading/body text inside that copy container, setParallax once) use the exact same op
 * vocabulary the real Builder inspector (parallax-controls.tsx) issues. No bespoke renderer, no
 * second animation engine, no fabricated content — May's real "About May Lècor" biography text
 * (lib/create/maylecor-about-bio.ts) and the exact torn-paper texture already approved for her
 * site (public/templates/maylecor/pink-paper-original.webp) are what's on screen.
 */
import {
  expectFor,
  newNodeId,
  keyBetween,
  type KcdDocument,
  type KcdNode,
  type NativeParallax,
  type NodeId,
  type PageId,
} from "@/lib/creative-core";
import { builderTransactionSchema } from "./kcd-transaction-schema";
import { prepareBuilderTransaction } from "./kcd-write-boundary";
import { decomposeLegacySection } from "./kcd-section-decomposition";
import { maylecorAboutMayBlocks } from "./maylecor-about-bio";

/** The pink torn-paper texture every May Lecor page already uses (theme.customCss) — reused, not duplicated. */
export const MAYLECOR_BIOGRAPHY_PANEL_TEXTURE = "/templates/maylecor/pink-paper-original.webp";

/** A real, publishable rise-and-hold: pins at the viewport top for ~900px of scroll, then
 * releases back into normal flow — the closest honest match to the reference's "rises over the
 * opening and fills the view" beat that the landed pin primitive supports (see report: pinning
 * an in-flow section genuinely sticks and dominates the viewport; it does not literally overlay
 * the prior section, which the engine does not yet support). */
export const MAYLECOR_BIOGRAPHY_PARALLAX: NativeParallax = {
  version: 1,
  enabled: true,
  axis: "y",
  xSpeed: 0,
  ySpeed: 0,
  xDistancePx: 0,
  yDistancePx: 0,
  easing: "smooth",
  pin: { enabled: true, startOffsetPx: 0, durationPx: 900, release: "snap" },
  input: { scroll: true, mouse: { enabled: false, strength: 0 }, touch: { enabled: false, strength: 0 } },
  reducedMotion: "static",
};

export interface MaylecorBiographyScene {
  document: KcdDocument;
  pageId: PageId;
  rootId: NodeId;
  panelId: NodeId;
  copyId: NodeId;
  headingId: NodeId;
  bodyId: NodeId;
}

function apply(document: KcdDocument, ops: import("@/lib/creative-core").Op[]) {
  const tx = builderTransactionSchema.parse({ txId: newNodeId(), origin: "user" as const, label: "Build May's biography-wipe scene", ops, expect: expectFor(document, ops) });
  const result = prepareBuilderTransaction(document, tx);
  if (!result.ok) throw new Error(`Could not build the biography-wipe scene: ${result.error.message}`);
  return result.prediction.document;
}

/**
 * Builds the scene starting from May's real, existing legacy "About May Lècor" intro section
 * (the first block of lib/create/maylecor-about-bio.ts's maylecorAboutMayBlocks()) — the exact
 * content already live on her About page — and returns a fully native, parallax-pinned,
 * torn-paper-masked, publish-ready composition.
 */
/**
 * `createId` is injectable (same convention decomposeLegacySection itself already uses) so a
 * caller that builds this document at both SSR and client render time — e.g. a fixture's
 * `useRef(fixtureDocument())` — can pass a deterministic source and avoid a React hydration
 * mismatch from fresh random ids differing between the two renders. Production Builder calls
 * (a real "Convert section" + "Add element" click) use the default, genuinely random, `newNodeId`.
 */
export function buildMaylecorBiographyScene(document: KcdDocument, legacyRootId: NodeId, createId: () => NodeId = newNodeId): MaylecorBiographyScene {
  const legacyRoot = document.nodes[legacyRootId];
  if (!legacyRoot) throw new Error("The biography section to convert was not found.");
  const pageId = legacyRoot.pageId;

  // Step 1 — the real "Convert section to editable elements" transaction.
  const plan = decomposeLegacySection(document, legacyRootId, createId);
  let doc = apply(document, plan.ops);
  const rootId = legacyRootId; // decomposition preserves root identity
  const headingId = plan.nodes.find((n) => n.parentId === rootId && n.type === "text" && n.props.variant === "heading")!.id;
  const bodyId = plan.nodes.find((n) => n.parentId === rootId && n.type === "text" && n.props.variant === "body")!.id;
  if (!headingId || !bodyId) throw new Error("Conversion did not produce the expected heading/body text.");

  // Step 2 — insert the decorative torn-paper panel (behind) and a copy container (in front),
  // exactly the layer:1/layer:2 backdrop/copy convention decomposeLegacySection itself already
  // uses for a hero's overlay+copy — reusing that convention, not inventing a new one.
  const panelId = createId();
  const copyId = createId();
  // Placed before the (soon to be relocated) heading's current position under root, so they
  // never collide with the real children decomposition just created there.
  const panelOrder = keyBetween(null, doc.nodes[headingId]!.orderKey);
  const copyOrder = keyBetween(panelOrder, doc.nodes[headingId]!.orderKey);
  doc = apply(doc, [
    {
      op: "insertNode",
      node: {
        id: panelId, type: "image", typeVersion: 1, props: {
          src: MAYLECOR_BIOGRAPHY_PANEL_TEXTURE, fillContainer: true, layer: 1, mask: "torn", fit: "cover",
        }, overrides: {}, a11y: { decorative: true },
      } as unknown as KcdNode,
      parentId: rootId, pageId, orderKey: panelOrder,
    },
    {
      op: "insertNode",
      node: {
        id: copyId, type: "group", typeVersion: 1, props: {
          layer: 2, direction: "column", gap: "md", padding: "xl", align: "start",
        }, overrides: {},
      } as unknown as KcdNode,
      parentId: rootId, pageId, orderKey: copyOrder,
    },
  ]);

  // Step 3 — move the real heading/body text (untouched content) inside the copy container,
  // heading before body (siblings are ordered by this new orderKey, not their old one under root).
  const headingOrder = keyBetween(null, null);
  const bodyOrder = keyBetween(headingOrder, null);
  doc = apply(doc, [
    { op: "moveNode", id: headingId, parentId: copyId, orderKey: headingOrder },
    { op: "moveNode", id: bodyId, parentId: copyId, orderKey: bodyOrder },
  ]);

  // Step 4 — the root section pins and holds at the top of the viewport: the rise-and-fill beat.
  doc = apply(doc, [{ op: "setParallax", id: rootId, value: MAYLECOR_BIOGRAPHY_PARALLAX }]);

  return { document: doc, pageId, rootId, panelId, copyId, headingId, bodyId };
}

/** The real, live "About May Lècor" intro text — never placeholder copy. */
export function maylecorBiographyIntroProps(): { heading: string; body: string } {
  const intro = maylecorAboutMayBlocks()[0]!;
  return { heading: intro.heading, body: intro.body };
}
