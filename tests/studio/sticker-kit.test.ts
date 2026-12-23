import { describe, expect, it } from "vitest";
import {
  ACCESSORIES,
  EXPRESSION_PRESETS,
  EYE_STYLES,
  FACE_SHAPES,
  MOUTH_STYLES,
  defaultStickerSpec,
  renderStickerSvg,
  stickerFromExpression,
  stickerSpecSchema,
  stickerSvgDataUri,
  type ExpressionPresetName,
} from "@/lib/studio/sticker-kit";

function isSafeSvg(svg: string) {
  expect(svg).toMatch(/^<svg/);
  expect(svg.trim().endsWith("</svg>")).toBe(true);
  expect(svg).not.toMatch(/<script/i);
  expect(svg).not.toMatch(/javascript:/i);
  expect(svg).not.toMatch(/on[a-z]+\s*=/i); // no onclick/onload/... event handlers
  expect(svg).not.toMatch(/<!--/); // no comments smuggling content
}

describe("stickerSpecSchema", () => {
  it("fills in a complete default spec from an empty input", () => {
    const spec = defaultStickerSpec();
    expect(spec.faceShape).toBe("circle");
    expect(spec.eyes).toBe("happy");
    expect(spec.mouth).toBe("smile");
    expect(spec.baseColor).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it("rejects a color that isn't a 6-digit hex", () => {
    expect(stickerSpecSchema.safeParse({ baseColor: "yellow" }).success).toBe(false);
    expect(stickerSpecSchema.safeParse({ baseColor: "#abc" }).success).toBe(false);
    expect(stickerSpecSchema.safeParse({ baseColor: "#AABBCC" }).success).toBe(true);
  });

  it("rejects any value outside the closed enums — no arbitrary face/eye/mouth strings", () => {
    expect(stickerSpecSchema.safeParse({ faceShape: "<svg onload=alert(1)>" }).success).toBe(false);
    expect(stickerSpecSchema.safeParse({ eyes: "not-a-real-style" }).success).toBe(false);
    expect(stickerSpecSchema.safeParse({ mouth: "" }).success).toBe(false);
  });
});

describe("renderStickerSvg", () => {
  it("renders safe, well-formed SVG for the default spec", () => {
    isSafeSvg(renderStickerSvg({}));
  });

  it("renders safe SVG for every face shape, eye style, mouth style and accessory", () => {
    for (const faceShape of FACE_SHAPES) isSafeSvg(renderStickerSvg({ faceShape }));
    for (const eyes of EYE_STYLES) isSafeSvg(renderStickerSvg({ eyes }));
    for (const mouth of MOUTH_STYLES) isSafeSvg(renderStickerSvg({ mouth }));
    for (const accessory of ACCESSORIES) isSafeSvg(renderStickerSvg({ accessory }));
  });

  it("is deterministic — the same spec always renders identical markup", () => {
    const spec = { faceShape: "blob" as const, eyes: "star" as const, mouth: "open-laugh" as const, accessory: "party-hat" as const, blush: true };
    expect(renderStickerSvg(spec)).toBe(renderStickerSvg({ ...spec }));
  });

  it("changes output when the base or accent color changes", () => {
    const a = renderStickerSvg({ baseColor: "#FF0000" });
    const b = renderStickerSvg({ baseColor: "#00FF00" });
    expect(a).not.toBe(b);
    expect(a).toContain("#FF0000");
    expect(b).toContain("#00FF00");
  });

  it("includes blush markup only when blush is true", () => {
    expect(renderStickerSvg({ blush: true })).toMatch(/FF8FA3/);
    expect(renderStickerSvg({ blush: false })).not.toMatch(/FF8FA3/);
  });

  it("rejects an invalid spec rather than silently rendering something unexpected", () => {
    expect(() => renderStickerSvg({ faceShape: "triangle" })).toThrow();
  });
});

describe("EXPRESSION_PRESETS / stickerFromExpression", () => {
  it("covers at least ten named character expressions", () => {
    expect(Object.keys(EXPRESSION_PRESETS).length).toBeGreaterThanOrEqual(10);
  });

  it("produces a valid, safe sticker for every named expression", () => {
    for (const name of Object.keys(EXPRESSION_PRESETS) as ExpressionPresetName[]) {
      const spec = stickerFromExpression(name);
      isSafeSvg(renderStickerSvg(spec));
    }
  });

  it("lets a caller override a preset's parts (e.g. recolor a preset) without losing its expression", () => {
    const spec = stickerFromExpression("cool", { baseColor: "#123456" });
    expect(spec.accessory).toBe("sunglasses");
    expect(spec.baseColor).toBe("#123456");
  });
});

describe("stickerSvgDataUri", () => {
  it("produces a URL-encoded (not base64) data URI usable directly as an <img src>", () => {
    const uri = stickerSvgDataUri({});
    expect(uri.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(true);
    const decoded = decodeURIComponent(uri.slice(uri.indexOf(",") + 1));
    isSafeSvg(decoded);
  });
});
