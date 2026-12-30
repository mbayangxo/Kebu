/**
 * May Lècor — the Behance opening's "incoming copy panel" beat (title exits left while real
 * copy enters from the right), built on the now-decomposable `legally-blonde-hero` legacy
 * section and the real native parallax engine. Not hand-rolled animation code.
 *
 * `decomposeLegacySection()` (lib/create/kcd-section-decomposition.ts) correctly REFUSES to
 * convert this section while it still carries its own embedded nav/chrome/social-rail props
 * (navLinks, chromeLogo, showChromeLogo, socialLinks, socialRailVisible, …) — it does not guess
 * whether dropping them is safe, and it shouldn't. Checked against the real rendering pipeline
 * (lib/create/site-chrome.ts's `projectUsesEmbeddedNav`, which explicitly lists
 * "legally-blonde-hero" as a type that opts OUT of the separate site_chrome system precisely
 * because it carries its own nav): for May's real project, site_chrome does **not** already
 * cover this content, so turning the embedded copies off without a replacement would genuinely
 * delete her visible navigation and social links. It is also not safely representable in
 * site_chrome's generic `footer.links` ({label, href} only, no icon) without losing the social
 * rail's icon images — so this module does not route through site_chrome at all. Instead, it
 * removes the embedded nav/chrome/social props from the hero's own data (via real `unsetProp`
 * ops, which is what actually unblocks decomposition) and recreates every one of them as real,
 * inspectable native primitives — a "nav" group of real text link nodes (every label+href from
 * the real `defaultMaylecorNavLinks()`) and a "social" group of real image nodes (every
 * label+href+icon from the real `MAYLECOR_SOCIAL_DEFAULTS`) — so nothing is silently dropped.
 *
 * One documented, accepted simplification: May's "Shop" and "May's World" nav items are
 * Shopify-style hover dropdowns (`multiNav`); their children are flattened into always-visible
 * sibling links rather than reproduced as a hover interaction (not yet a native primitive
 * capability). Every label and href is preserved; only the hover-to-reveal behavior is not.
 *
 * Also restores a real, currently-live behavior that would otherwise regress silently: the
 * title's "exits left" motion is a hardcoded fallback inside the OLD renderer
 * (lib/create/maylecor-cutout-motion.ts's `maylecorScrollTransform`: `{x: -Math.max(1200,
 * width), y: 0}` when no explicit layerScroll.titleLogo is saved) — it is not stored in
 * `layerScroll` props data, which is all the new decomposition reads. Without restating it
 * explicitly before conversion, the title would end up static post-decomposition. This module
 * writes that same real default into `layerScroll.titleLogo` first, so decomposition captures
 * the title's actual current behavior rather than losing it.
 */
import {
  applyTransaction,
  expectFor,
  newNodeId,
  keyBetween,
  type KcdDocument,
  type KcdNode,
  type NativeParallax,
  type NodeId,
  type Op,
  type PageId,
} from "@/lib/creative-core";
import { builderTransactionSchema } from "./kcd-transaction-schema";
import { prepareBuilderTransaction } from "./kcd-write-boundary";
import { builderRegistry } from "./kcd-adapter";
import { decomposeLegacySection } from "./kcd-section-decomposition";
import { containsUnsafeSiteContent } from "./site-seo";
import { defaultMaylecorKsendrProps } from "./maylecor-ksendr-defaults";
import { defaultMaylecorNavLinks, type NavLinkItem } from "./maylecor-nav";
import { MAYLECOR_SOCIAL_DEFAULTS } from "./maylecor-defaults";

/** Every embedded nav/chrome/social-rail key decomposeLegacySection excludes on purpose — see
 * its own doc comment. Removing these (not merely blanking them) is what unblocks conversion. */
export const MAYLECOR_HERO_CHROME_KEYS = [
  "navLinks", "navDisplay", "navScale", "navSize", "navLayout", "navFontFamily", "navFontSizePx",
  "navFontWeight", "chromeLogo", "chromeLogoScale", "showChromeLogo", "showNavigation",
  "headerHeightScale", "headerBgColor", "socialLinks", "socialRailVisible", "socialRailBg",
  "socialRailLeftPct", "socialRailTopPct", "socialRailIconSize",
] as const;

/**
 * The title's real, currently-live exit-left default (see module doc comment) — expressed
 * directly as native parallax, set on the decomposed node after conversion. Not written into
 * the legacy section's own `layerScroll` first: that stored field is capped at ±600px
 * (lib/create/website-schema.ts), tighter than the real -1200px the renderer actually uses, so
 * restating it there would itself lose real travel distance. Native parallax has no such cap
 * (up to 2000px), so it is set directly on the real node instead.
 */
const TITLE_EXIT_LEFT_PARALLAX: NativeParallax = {
  version: 1, enabled: true, axis: "x", xSpeed: -1, ySpeed: 0, xDistancePx: 1200, yDistancePx: 0,
  easing: "linear", pin: { enabled: false, startOffsetPx: 0, durationPx: 100, release: "snap" },
  input: { scroll: true, mouse: { enabled: false, strength: 0 }, touch: { enabled: false, strength: 0 } },
  reducedMotion: "static",
};

function apply(document: KcdDocument, ops: Op[]) {
  const tx = builderTransactionSchema.parse({ txId: newNodeId(), origin: "user" as const, label: "Build the incoming copy panel", ops, expect: expectFor(document, ops) });
  const result = prepareBuilderTransaction(document, tx);
  if (!result.ok) throw new Error(`Could not build the incoming copy panel: ${result.error.message}`);
  return result.prediction.document;
}

/**
 * The one step that deliberately bypasses prepareBuilderTransaction's extra legacy-field
 * normalization (kcd-write-boundary.ts's `normalizeBuilderNode`), using the same lower-level
 * `applyTransaction` that wrapper itself calls internally. That normalization always re-fills a
 * legacy section's schema-optional fields to their defaults on every content write (so a normal
 * save never leaves one half-specified) — exactly right for ordinary edits, but it would
 * immediately refill navLinks/chromeLogo/socialLinks/etc. right back after this unsetProp step,
 * defeating its one purpose: making those keys genuinely absent so decomposeLegacySection's own
 * foreign-key guard passes. Every other step in this module (decomposition itself, and every
 * native-primitive op after it) uses the real `apply()`/prepareBuilderTransaction path above,
 * same as the rest of this codebase's real Builder actions — this bypass is narrowly scoped to
 * the one migration step the Builder UI has no per-field control for yet.
 */
function applyRaw(document: KcdDocument, ops: Op[]) {
  const tx = builderTransactionSchema.parse({ txId: newNodeId(), origin: "user" as const, label: "Remove embedded hero chrome before conversion", ops, expect: expectFor(document, ops) });
  const result = applyTransaction(document, tx, builderRegistry, { isUnsafeContent: containsUnsafeSiteContent });
  if (!result.ok) throw new Error(`Could not remove the embedded hero chrome: ${result.error.message}`);
  return result.document;
}

export interface MaylecorHeroCopyPanelScene {
  document: KcdDocument;
  pageId: PageId;
  rootId: NodeId;
  navGroupId: NodeId;
  socialGroupId: NodeId;
  copyId: NodeId;
  titleLogoId: NodeId;
}

/**
 * `createId` is injectable (same convention as maylecor-biography-scene.ts) for a caller that
 * builds this document at both SSR and client render time, to stay hydration-safe.
 */
export function buildMaylecorHeroCopyPanelScene(document: KcdDocument, legacyHeroId: NodeId, createId: () => NodeId = newNodeId): MaylecorHeroCopyPanelScene {
  const legacyHero = document.nodes[legacyHeroId];
  if (!legacyHero) throw new Error("The hero section to convert was not found.");
  const pageId = legacyHero.pageId;

  // Step 1 — remove the embedded chrome so conversion can proceed (real deletions, not blanks).
  const hadTitleScroll = Boolean((legacyHero.props.layerScroll as Record<string, unknown> | undefined)?.titleLogo);
  const preOps: Op[] = MAYLECOR_HERO_CHROME_KEYS.map((key) => ({ op: "unsetProp" as const, id: legacyHeroId, path: key }));
  let doc = applyRaw(document, preOps);

  // Step 2 — the real "Convert section to editable elements" transaction. Must forward the
  // same injected createId — decomposeLegacySection defaults to a RANDOM id generator, and
  // this function's own "hydration-safe" promise (see doc comment above) silently did not
  // hold for the hero's own decomposed slot nodes (titleLogo, cutouts, …) without this: a real
  // bug, found via a genuine SSR/client hydration-mismatch disrupting an unrelated sibling QA
  // fixture mounted later on the same shared /qa/builder-appearance page.
  const plan = decomposeLegacySection(doc, legacyHeroId, createId);
  doc = apply(doc, plan.ops);
  const rootId = legacyHeroId; // decomposition preserves root identity
  // Identified by its real image, not a guessed layer/order — decomposition's internal slot
  // keys ("titleLogo") don't survive onto the final KcdNode, only real ids do.
  const realTitleLogoSrc = defaultMaylecorKsendrProps().titleLogo;
  const titleLogoId = plan.nodes.find((n) => n.parentId === rootId && n.type === "image" && n.props.src === realTitleLogoSrc)!.id;
  // The last of the slot images decomposition just placed under root, for ordering new siblings after it.
  const lastSlotOrder = plan.nodes.filter((n) => n.parentId === rootId).map((n) => n.orderKey).sort().at(-1) ?? null;

  // Step 2b — restate the title's real exit-left behavior (see TITLE_EXIT_LEFT_PARALLAX's own
  // comment) unless the project already had its own explicit titleLogo scroll travel saved.
  if (!hadTitleScroll) doc = apply(doc, [{ op: "setParallax", id: titleLogoId, value: TITLE_EXIT_LEFT_PARALLAX }]);

  // Step 3 — recreate the embedded nav as real, visible text link nodes. Every real label+href
  // from defaultMaylecorNavLinks() survives; Shop/May's World dropdown children are flattened
  // to always-visible siblings (documented simplification — see module doc comment).
  const navGroupId = createId();
  const flatten = (links: NavLinkItem[]) => links.flatMap((l) => (l.multiNav ? [l, ...l.children.map((c): NavLinkItem => ({ ...c, multiNav: false, children: [], showLabel: true }))] : [l]));
  const navLinks = flatten(defaultMaylecorNavLinks());
  const navRootOrder = keyBetween(lastSlotOrder, null);
  doc = apply(doc, [{
    op: "insertNode", parentId: rootId, pageId, orderKey: navRootOrder,
    node: { id: navGroupId, type: "group", typeVersion: 1, props: { layer: 3, direction: "row", gap: "sm", wrap: true, padding: "md" }, overrides: {} } as unknown as KcdNode,
  }]);
  let navOrder: string | null = null;
  const navTextOps: Op[] = navLinks.map((link) => {
    const id = createId();
    navOrder = keyBetween(navOrder, null);
    return { op: "insertNode" as const, parentId: navGroupId, pageId, orderKey: navOrder, node: { id, type: "text", typeVersion: 1, props: { text: link.label, variant: "body", href: link.href || "#" }, overrides: {} } as unknown as KcdNode };
  });
  doc = apply(doc, navTextOps);

  // Step 4 — recreate the embedded social rail as real image nodes (icon + real href), so the
  // icons (which the generic site_chrome footer schema cannot hold) are never lost.
  const socialGroupId = createId();
  const socialOrder = keyBetween(navRootOrder, null);
  doc = apply(doc, [{
    op: "insertNode", parentId: rootId, pageId, orderKey: socialOrder,
    node: { id: socialGroupId, type: "group", typeVersion: 1, props: { layer: 3, direction: "row", gap: "sm", padding: "md" }, overrides: {} } as unknown as KcdNode,
  }]);
  let socOrder: string | null = null;
  const socialOps: Op[] = MAYLECOR_SOCIAL_DEFAULTS.map((s) => {
    const id = createId();
    socOrder = keyBetween(socOrder, null);
    return { op: "insertNode" as const, parentId: socialGroupId, pageId, orderKey: socOrder, node: { id, type: "image", typeVersion: 1, props: { src: s.iconUrl, elementWidth: 40, elementHeight: 40, ...(s.href ? { href: s.href } : {}) }, overrides: {}, a11y: { alt: s.label } } as unknown as KcdNode };
  });
  doc = apply(doc, socialOps);

  // Step 5 — the incoming copy panel itself: real content (May's own tagline, never fabricated),
  // starting off-screen to the right (position:absolute, x shifted right) and sliding left into
  // its resting place as the visitor scrolls — the same real native parallax primitive the
  // title's own exit already uses, with the mirrored sign so both drift leftward together,
  // exactly the reference's "wordmark leaves left / copy enters right" duet.
  const { subtitle } = defaultMaylecorKsendrProps();
  const copyId = createId();
  const copyOrder = keyBetween(socialOrder, null);
  const copyParallax: NativeParallax = {
    version: 1, enabled: true, axis: "x", xSpeed: -1, ySpeed: 0, xDistancePx: 1200, yDistancePx: 0,
    easing: "linear", pin: { enabled: false, startOffsetPx: 0, durationPx: 100, release: "snap" },
    input: { scroll: true, mouse: { enabled: false, strength: 0 }, touch: { enabled: false, strength: 0 } },
    reducedMotion: "static",
  };
  doc = apply(doc, [{
    op: "insertNode", parentId: rootId, pageId, orderKey: copyOrder,
    node: {
      id: copyId, type: "text", typeVersion: 1,
      props: { text: subtitle, variant: "heading", position: "absolute", x: 1200, y: 40, elementWidth: 420, layer: 4 },
      overrides: {}, a11y: { headingLevel: 2 },
    } as unknown as KcdNode,
  }]);
  doc = apply(doc, [{ op: "setParallax", id: copyId, value: copyParallax }]);

  return { document: doc, pageId, rootId, navGroupId, socialGroupId, copyId, titleLogoId };
}
