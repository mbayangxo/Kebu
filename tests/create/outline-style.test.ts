/**
 * Real decorative silhouette outline + shadow — the capability named missing by the
 * owner's 2026-12-30 May Lècor benchmark clarification ("provide adjustable outline
 * thickness, color, inner and outer placement, multiple strokes, offset, contour
 * smoothing and shadows... for cutout subjects, typography, shapes"). Before this,
 * grep confirmed zero outline/stroke schema fields existed anywhere except a plain
 * `buttonStyle: "outline"` button variant and a single center-placed text stroke
 * (`outlineColor`/`outlineWidth`, no inner/outer, no multi-stroke, no shadow).
 */
import { describe, expect, it } from "vitest";
import { outlineStyleSchema, outlineStrokeRadii, outlineIsVisible, DEFAULT_OUTLINE_STYLE } from "@/lib/create/outline-style";

describe("outlineStyleSchema", () => {
  it("defaults to disabled with sane values", () => {
    const parsed = outlineStyleSchema.parse({});
    expect(parsed.enabled).toBe(false);
    expect(parsed.placement).toBe("outside");
    expect(parsed.strokeCount).toBe(1);
    expect(parsed.shadow.enabled).toBe(false);
  });

  it("accepts all three placements", () => {
    for (const placement of ["outside", "inside", "center"] as const) {
      const parsed = outlineStyleSchema.parse({ enabled: true, placement, width: 10, strokeCount: 2 });
      expect(parsed.placement).toBe(placement);
    }
  });

  it("rejects width/strokeCount outside their real bounds rather than silently clamping", () => {
    expect(() => outlineStyleSchema.parse({ width: 999 })).toThrow();
    expect(() => outlineStyleSchema.parse({ strokeCount: 99 })).toThrow();
  });

  it("rejects a malformed color", () => {
    expect(() => outlineStyleSchema.parse({ color: "not-a-color" })).toThrow();
  });

  it("validates the shadow sub-object with its own bounds", () => {
    const parsed = outlineStyleSchema.parse({ shadow: { enabled: true, blur: 20, offsetX: -10, offsetY: 15, opacity: 0.6 } });
    expect(parsed.shadow).toEqual({ enabled: true, color: "#000000", blur: 20, offsetX: -10, offsetY: 15, opacity: 0.6 });
  });

  it("DEFAULT_OUTLINE_STYLE is a valid parse of {}", () => {
    expect(DEFAULT_OUTLINE_STYLE).toEqual(outlineStyleSchema.parse({}));
  });
});

describe("outlineStrokeRadii", () => {
  it("returns exactly one radius for the default single stroke", () => {
    const style = outlineStyleSchema.parse({ enabled: true, width: 6 });
    expect(outlineStrokeRadii(style)).toEqual([6]);
  });

  it("returns N increasing radii for multiple strokes, offset apart", () => {
    const style = outlineStyleSchema.parse({ enabled: true, width: 4, strokeCount: 3, strokeOffset: 5 });
    expect(outlineStrokeRadii(style)).toEqual([4, 9, 14]);
  });
});

describe("outlineIsVisible", () => {
  it("is false when disabled, even with a nonzero width", () => {
    expect(outlineIsVisible(outlineStyleSchema.parse({ enabled: false, width: 10 }))).toBe(false);
  });
  it("is false when enabled but width is 0 and shadow is off", () => {
    expect(outlineIsVisible(outlineStyleSchema.parse({ enabled: true, width: 0 }))).toBe(false);
  });
  it("is true when enabled with a real width", () => {
    expect(outlineIsVisible(outlineStyleSchema.parse({ enabled: true, width: 4 }))).toBe(true);
  });
  it("is true when enabled with width 0 but shadow is on (a pure drop shadow, no stroke)", () => {
    expect(outlineIsVisible(outlineStyleSchema.parse({ enabled: true, width: 0, shadow: { enabled: true } }))).toBe(true);
  });
  it("is false for undefined/null (an element with no outline configured at all)", () => {
    expect(outlineIsVisible(undefined)).toBe(false);
    expect(outlineIsVisible(null)).toBe(false);
  });
});
