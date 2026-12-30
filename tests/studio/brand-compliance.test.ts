import { describe, expect, it } from "vitest";
import { approvedColors, approvedFonts, checkPageBrandCompliance } from "@/lib/studio/brand-compliance";
import type { BrandKitRow } from "@/lib/studio/brand-kit";
import type { CanvasLayer, CanvasPage } from "@/lib/studio/canvas-document";

function kit(partial: Partial<BrandKitRow> = {}): BrandKitRow {
  return {
    id: "k1", owner_id: "o1", business_id: null, name: "Kit",
    logo_url: "", primary_color: "#0F0D33", accent_color: "#E05A2B",
    background_color: "#FAFAF8", text_color: "#0F0D33",
    font_display: "Fraunces", font_body: "system-ui",
    created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
    ...partial,
  };
}
function layer(partial: Partial<CanvasLayer>): CanvasLayer {
  return { id: "l1", type: "rect", name: "Layer", x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, locked: false, ...partial };
}
function page(layers: CanvasLayer[]): CanvasPage {
  return { id: "p1", name: "Page", width: 1080, height: 1080, backgroundColor: "#000", layers };
}

describe("approvedColors / approvedFonts — the kit's own allowlist, never a guessed palette", () => {
  it("includes the four named roles plus colorRoles/typographyRoles", () => {
    const b = kit({ color_roles: { cta: "#FF0000" }, typography_roles: { heading: "Poppins" } });
    const colors = approvedColors(b);
    expect(colors.has("#0f0d33")).toBe(true);
    expect(colors.has("#e05a2b")).toBe(true);
    expect(colors.has("#ff0000")).toBe(true);
    const fonts = approvedFonts(b);
    expect(fonts.has("fraunces")).toBe(true);
    expect(fonts.has("poppins")).toBe(true);
  });
});

describe("checkPageBrandCompliance — real enforcement against the kit's real values", () => {
  it("is compliant when every layer uses an approved color and font", () => {
    const b = kit();
    const p = page([
      layer({ type: "text", text: "Hello", fill: "#0F0D33", fontFamily: "Fraunces" }),
      layer({ type: "rect", fill: "#E05A2B" }),
    ]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.compliant).toBe(true);
    expect(report.violations).toEqual([]);
  });

  it("flags a fill color that is not in the kit's palette", () => {
    const b = kit();
    const p = page([layer({ type: "rect", fill: "#00FF00" })]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.compliant).toBe(false);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]).toMatchObject({ layerId: "l1", field: "fill", value: "#00FF00" });
  });

  it("flags an unapproved font on a text layer, but only text layers are checked for fonts", () => {
    const b = kit();
    const p = page([layer({ type: "text", text: "Hi", fontFamily: "Comic Sans" })]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]?.field).toBe("fontFamily");
  });

  it("never flags pure white, pure black or transparent — universal neutrals, not brand violations", () => {
    const b = kit();
    const p = page([
      layer({ id: "a", fill: "#ffffff" }),
      layer({ id: "b", fill: "#000000" }),
      layer({ id: "c", type: "text", color: "transparent" }),
    ]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.compliant).toBe(true);
  });

  it("ignores invisible layers (opacity 0) — nothing a viewer would ever see can violate the brand", () => {
    const b = kit();
    const p = page([layer({ fill: "#00FF00", opacity: 0 })]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.compliant).toBe(true);
  });

  it("flags an image whose sourceAssetId is not on the kit's approved-asset allowlist", () => {
    const b = kit({ approved_asset_ids: ["11111111-1111-4111-8111-111111111111"] });
    const p = page([layer({ type: "image", imageUrl: "https://x.test/a.jpg", sourceAssetId: "22222222-2222-4222-8222-222222222222" })]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.violations).toHaveLength(1);
    expect(report.violations[0]?.field).toBe("sourceAsset");
  });

  it("does NOT enforce the asset allowlist when the kit has configured none — an empty list means unconfigured, not nothing approved", () => {
    const b = kit({ approved_asset_ids: [] });
    const p = page([layer({ type: "image", imageUrl: "https://x.test/a.jpg", sourceAssetId: "any-asset-at-all" })]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.compliant).toBe(true);
  });

  it("checks fill, text color and stroke independently on the same layer", () => {
    const b = kit();
    const p = page([layer({ type: "text", fill: "#00FF00", color: "#00FF00", stroke: "#00FF00" })]);
    const report = checkPageBrandCompliance(p, b);
    expect(report.violations).toHaveLength(3);
    expect(report.violations.map((v) => v.field).sort()).toEqual(["color", "fill", "stroke"]);
  });
});
