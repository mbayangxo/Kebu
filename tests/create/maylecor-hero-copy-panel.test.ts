import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createRegistry, PILOT_DEFINITIONS, type KcdDocument, type NodeId } from "@/lib/creative-core";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import { createKcdPublishedSnapshot, readKcdPublishedSnapshot } from "@/lib/create/kcd-published-snapshot";
import { documentToRows, rowsToDocument } from "@/lib/create/kcd-adapter";
import { defaultMaylecorKsendrProps } from "@/lib/create/maylecor-ksendr-defaults";
import { defaultMaylecorNavLinks } from "@/lib/create/maylecor-nav";
import { MAYLECOR_SOCIAL_DEFAULTS } from "@/lib/create/maylecor-defaults";
import { buildMaylecorHeroCopyPanelScene, MAYLECOR_HERO_CHROME_KEYS } from "@/lib/create/maylecor-hero-copy-panel";
import { emptyDocument, node, PAGE_A, uuidFor } from "../creative-core/helpers";

const ROOT = uuidFor(1, 0xc0e) as NodeId;

function startingDocument(): KcdDocument {
  const doc = emptyDocument();
  doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[ROOT] = node({ id: ROOT, type: "legally-blonde-hero" as unknown as "section", pageId: PAGE_A, orderKey: "V", props: defaultMaylecorKsendrProps() as unknown as Record<string, unknown> });
  doc.nodes[ROOT]!.type = "legacy-section:legally-blonde-hero";
  return doc;
}

describe("May Lècor — incoming copy panel on the real decomposable hero", () => {
  it("converts May's real hero (with her real embedded nav/chrome/social still active) without throwing", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    expect(scene.document.nodes[scene.rootId]!.type).toBe("section");
  });

  it("every real top-level nav link survives as a real, visible text node (label and href intact)", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const navGroup = scene.document.nodes[scene.navGroupId]!;
    expect(navGroup.parentId).toBe(scene.rootId);
    const navTexts = Object.values(scene.document.nodes).filter((n) => n.parentId === scene.navGroupId);
    const real = defaultMaylecorNavLinks();
    // Every top-level label present...
    for (const link of real) expect(navTexts.some((n) => n.props.text === link.label && n.props.href === (link.href || "#"))).toBe(true);
    // ...and every flattened dropdown child present too (Shop, May's World).
    for (const link of real) if (link.multiNav) for (const child of link.children) expect(navTexts.some((n) => n.props.text === child.label && n.props.href === (child.href || "#"))).toBe(true);
  });

  it("every real social icon survives as a real image node (icon src + href + alt intact)", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const socialImages = Object.values(scene.document.nodes).filter((n) => n.parentId === scene.socialGroupId);
    expect(socialImages).toHaveLength(MAYLECOR_SOCIAL_DEFAULTS.length);
    for (const s of MAYLECOR_SOCIAL_DEFAULTS) {
      const match = socialImages.find((n) => n.props.src === s.iconUrl);
      expect(match, `missing social icon for ${s.label}`).toBeTruthy();
      expect(match!.a11y?.alt).toBe(s.label);
      if (s.href) expect(match!.props.href).toBe(s.href);
    }
  });

  it("the incoming copy panel carries May's real subtitle (never fabricated) and real leftward native parallax", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const copy = scene.document.nodes[scene.copyId]!;
    expect(copy.props.text).toBe(defaultMaylecorKsendrProps().subtitle);
    expect(copy.props.position).toBe("absolute");
    expect(Number(copy.props.x)).toBeGreaterThan(0); // starts shifted off-screen right
    const parallax = copy.parallax as { axis: string; xSpeed: number; xDistancePx: number };
    expect(parallax.axis).toBe("x");
    expect(parallax.xSpeed).toBeLessThan(0); // drifts left, mirroring the title's own exit
    expect(parallax.xDistancePx).toBeCloseTo(Number(copy.props.x), 0); // arrives near its resting spot by the end of the scroll window
  });

  it("the title's real exit-left behavior is preserved (restated into layerScroll before conversion), not silently lost", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const title = scene.document.nodes[scene.titleLogoId]!;
    const parallax = title.parallax as { axis: string; xSpeed: number } | undefined;
    expect(parallax).toBeDefined();
    expect(parallax!.axis).toBe("x");
    expect(parallax!.xSpeed).toBeLessThan(0); // exits left, same direction as the copy panel converges toward
  });

  it("none of the embedded chrome keys survive on the root section — they were real removals, not blanked values", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const rootProps = scene.document.nodes[scene.rootId]!.props;
    for (const key of MAYLECOR_HERO_CHROME_KEYS) expect(Object.hasOwn(rootProps, key)).toBe(false);
  });

  it("is genuinely publishable and survives the real production storage round-trip", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const published = createKcdPublishedSnapshot(scene.document);
    expect(readKcdPublishedSnapshot(published.snapshot)).not.toBeNull();
    const reloaded = rowsToDocument(documentToRows(scene.document)).document;
    expect(reloaded.nodes[scene.copyId]!.props.text).toBe(defaultMaylecorKsendrProps().subtitle);
    expect(Object.values(reloaded.nodes).filter((n) => n.parentId === scene.socialGroupId)).toHaveLength(MAYLECOR_SOCIAL_DEFAULTS.length);
  });

  it("renders through the real primitive renderer: nav, social icons and the real copy text all present in the actual DOM", () => {
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    const html = renderToStaticMarkup(createElement(KcdPrimitiveSubtree, { document: scene.document, rootId: scene.rootId, device: "desktop", responsive: true }));
    expect(html).toContain(defaultMaylecorKsendrProps().subtitle);
    for (const link of defaultMaylecorNavLinks()) expect(html).toContain(link.label.replace(/'/g, "&#x27;"));
    for (const s of MAYLECOR_SOCIAL_DEFAULTS) expect(html).toContain(encodeURI(s.iconUrl).replace(/&/g, "&amp;"));
  });

  it("uses the real production primitive registry without throwing", () => {
    const registry = createRegistry(PILOT_DEFINITIONS);
    const scene = buildMaylecorHeroCopyPanelScene(startingDocument(), ROOT);
    for (const n of Object.values(scene.document.nodes)) expect(registry.get(n.type)).toBeDefined();
  });
});
