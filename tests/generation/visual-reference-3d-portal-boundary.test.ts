import { describe, expect, it } from "vitest";
import { sitePlanSchema } from "@/lib/create/experience-engine";
import { sectionPropsSchema } from "@/lib/creative-core/primitives";

/**
 * A precise, re-checkable capture of a real structural finding from the
 * spec §2.5 acceptance-test audit (Visual Reference Intelligence, queue
 * #10, ledger D31): screenshot-to-website reconstruction
 * (lib/generation/engine.ts, via this exact `sitePlanSchema`) and the real
 * 3D immersive-space engine + portal primitive (lib/create/immersive-space.ts,
 * lib/create/space-interactions.ts's `enter-portal`) are two structurally
 * separate document systems today — confirmed by reading the actual schema
 * code, not inferred from naming or docs.
 *
 * `sitePlanSchema`'s candidate (the ONLY shape a Builder screenshot-to-
 * website reconstruction can produce) is built from exactly 5 native
 * primitive types, none of which carry any 3D/space/portal concept. The
 * real 3D engine and its real, tested `enter-portal` action exist only on
 * the OTHER Builder document model (`WebsiteDefinition`'s own "gallery"
 * section with `layout: "space"`, produced by the separate
 * lib/create/ai-generate.ts text-brief pipeline, never by the reference-
 * image-driven engine this spec section is about).
 *
 * This test exists so that §2.5's "immersive environments (the real
 * 3D/immersive-space engine, not a flat image standing in for one)" and
 * "interactive portals" acceptance-test items are never quietly assumed
 * reachable from screenshot-to-website: it will start failing — a useful,
 * visible signal, not a silent drift — the moment someone adds a 3D/space/
 * portal primitive to this schema, which is exactly when those two
 * acceptance-test items become honestly attemptable here.
 */
describe("Visual Reference Intelligence's real document-model boundary (spec §2.5)", () => {
  it("sitePlanSchema's planned-node types are exactly the 5 flat 2D primitives — no 3D/space/portal type exists yet", () => {
    const nodeTypes = (sitePlanSchema.shape.pages.element.shape.nodes.element.options as { shape: { type: { value: string } } }[])
      .map((option) => option.shape.type.value)
      .sort();
    expect(nodeTypes).toEqual(["group", "image", "section", "text", "video"]);
  });

  it("the generic section primitive itself carries no layout/space/portal field a reconstruction could route a 3D environment through", () => {
    expect(Object.keys(sectionPropsSchema.shape)).not.toContain("layout");
    expect(Object.keys(sectionPropsSchema.shape)).not.toContain("spacePreset");
  });
});
