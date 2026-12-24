import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createRegistry, PILOT_DEFINITIONS, type KcdDocument, type NodeId } from "@/lib/creative-core";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import { createKcdPublishedSnapshot, readKcdPublishedSnapshot } from "@/lib/create/kcd-published-snapshot";
import { collageVideoClip } from "@/lib/create/collage-video";
import { maylecorAboutMayBlocks } from "@/lib/create/maylecor-about-bio";
import {
  buildMaylecorBiographyScene,
  maylecorBiographyIntroProps,
  MAYLECOR_BIOGRAPHY_PANEL_TEXTURE,
  MAYLECOR_BIOGRAPHY_PARALLAX,
} from "@/lib/create/maylecor-biography-scene";
import { emptyDocument, node, PAGE_A, uuidFor } from "../creative-core/helpers";

const ROOT = uuidFor(1, 0xb10) as NodeId;

function startingDocument(): KcdDocument {
  const { heading, body } = maylecorBiographyIntroProps();
  const doc = emptyDocument();
  doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[ROOT] = node({ id: ROOT, type: "legacy-section:text", pageId: PAGE_A, orderKey: "V", props: { heading, body } });
  return doc;
}

describe("May Lècor — torn-paper biography-wipe scene (real Builder conversion + native parallax)", () => {
  it("converts May's real About-intro legacy section into native nodes, preserving her real words exactly", () => {
    const real = maylecorAboutMayBlocks()[0]!;
    const scene = buildMaylecorBiographyScene(startingDocument(), ROOT);
    expect(scene.document.nodes[scene.headingId]!.props.text).toBe(real.heading);
    expect(scene.document.nodes[scene.bodyId]!.props.text).toBe(real.body);
    expect(scene.document.nodes[scene.rootId]!.type).toBe("section");
  });

  it("stacks a torn-paper panel (layer 1) behind a copy container (layer 2), both real children of the section", () => {
    const scene = buildMaylecorBiographyScene(startingDocument(), ROOT);
    const panel = scene.document.nodes[scene.panelId]!, copy = scene.document.nodes[scene.copyId]!;
    expect(panel.parentId).toBe(scene.rootId);
    expect(copy.parentId).toBe(scene.rootId);
    expect(panel.props.layer).toBe(1);
    expect(copy.props.layer).toBe(2);
    expect(panel.props.mask).toBe("torn");
    expect(panel.props.src).toBe(MAYLECOR_BIOGRAPHY_PANEL_TEXTURE);
    // Reuses the site's already-approved pink paper texture — not a new/second asset.
    expect(MAYLECOR_BIOGRAPHY_PANEL_TEXTURE).toContain("/templates/maylecor/");
    expect(panel.a11y?.decorative).toBe(true); // decorative texture, never announced to assistive tech
    expect(scene.document.nodes[scene.headingId]!.parentId).toBe(scene.copyId);
    expect(scene.document.nodes[scene.bodyId]!.parentId).toBe(scene.copyId);
  });

  it("the section pins and holds at the top of the viewport — the real native parallax engine, not a second one", () => {
    const scene = buildMaylecorBiographyScene(startingDocument(), ROOT);
    const parallax = scene.document.nodes[scene.rootId]!.parallax as typeof MAYLECOR_BIOGRAPHY_PARALLAX;
    expect(parallax).toEqual(MAYLECOR_BIOGRAPHY_PARALLAX);
    expect(parallax.pin.enabled).toBe(true);
    expect(parallax.reducedMotion).toBe("static"); // real fallback, never a silent no-op
  });

  it("is genuinely publishable (passes assertKcdPublishable) and round-trips through the published snapshot", () => {
    const scene = buildMaylecorBiographyScene(startingDocument(), ROOT);
    const published = createKcdPublishedSnapshot(scene.document);
    expect(published.snapshot.rendererRequirement.minVersion).toBeGreaterThanOrEqual(8); // mask/parallax-capable renderer required
    const read = readKcdPublishedSnapshot(published.snapshot);
    expect(read).not.toBeNull();
    expect(read!.nativeDocument.nodes[scene.headingId]!.props.text).toBe(maylecorAboutMayBlocks()[0]!.heading);
  });

  it("renders through the real primitive renderer: real bio text visible, torn panel masked, section pinned sticky in the DOM", () => {
    const scene = buildMaylecorBiographyScene(startingDocument(), ROOT);
    const html = renderToStaticMarkup(
      createElement(KcdPrimitiveSubtree, { document: scene.document, rootId: scene.rootId, device: "desktop", responsive: true }),
    );
    expect(html).toContain(maylecorAboutMayBlocks()[0]!.heading);
    expect(html).toContain("clip-path:" + collageVideoClip("torn")); // the exact same torn edge as the legacy video frame
    expect(html).toContain(MAYLECOR_BIOGRAPHY_PANEL_TEXTURE);
    expect(html).toContain(`data-kcd-pin-spacer-for="${scene.rootId}"`);
    expect(html).toMatch(/data-kcd-parallax-for="[^"]+"[^>]*style="[^"]*position:sticky/);
  });

  it("uses the real production primitive registry (not a disconnected pilot registry) without throwing", () => {
    // The pilot registry mirrors production's PILOT_DEFINITIONS 1:1 for this slice; this guards
    // against the scene silently relying on a type/capability the shipped registry lacks.
    const registry = createRegistry(PILOT_DEFINITIONS);
    const scene = buildMaylecorBiographyScene(startingDocument(), ROOT);
    for (const node of Object.values(scene.document.nodes)) expect(registry.get(node.type)).toBeDefined();
  });
});
