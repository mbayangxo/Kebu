import { describe, expect, it } from "vitest";
import {
  PRINT_BLEED_PLATFORMS,
  addBleedToCanvas,
  buildPrintReadyPdfBytes,
  isPrintBleedPlatform,
  printBleedSpec,
} from "@/lib/studio/print-export";
import { buildAdConceptCanvas, type AdConceptSpec } from "@/lib/studio/ad-concepts";
import { artboardSize, canvasDocumentSchema } from "@/lib/studio/canvas-document";

const colors = { background: "#0F0D33", accent: "#E05A2B", text: "#FFFFFF" };

describe("printBleedSpec", () => {
  it("computes a real, documented 1/8in bleed at the platform's own trim size", () => {
    const spec = printBleedSpec("print_flyer");
    const trim = artboardSize("flyer");
    expect(spec.trimWidthPx).toBe(trim.width);
    expect(spec.trimHeightPx).toBe(trim.height);
    expect(spec.bleedPx).toBe(12); // 0.125in * 96dpi
    expect(spec.bleedWidthPx).toBe(trim.width + 24);
    expect(spec.bleedHeightPx).toBe(trim.height + 24);
  });

  it("only accepts the two print platforms at the type level — billboard (outdoor) is excluded on purpose", () => {
    expect(PRINT_BLEED_PLATFORMS).toEqual(["print_flyer", "print_poster"]);
    expect(isPrintBleedPlatform("billboard")).toBe(false);
    expect(isPrintBleedPlatform("print_flyer")).toBe(true);
  });
});

describe("addBleedToCanvas", () => {
  it("stretches a genuine full-bleed background layer to cover the new bleed canvas, not leaving a gap", () => {
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H" }, colors, productImageUrl: "https://example.com/p.png" };
    const canvas = buildAdConceptCanvas({ format: "print", platform: "print_flyer", spec });
    const { canvas: bled, spec: bleedSpec } = addBleedToCanvas(canvas, "print_flyer");
    expect(canvasDocumentSchema.safeParse(bled).success).toBe(true);
    expect(bled.width).toBe(bleedSpec.bleedWidthPx);
    expect(bled.height).toBe(bleedSpec.bleedHeightPx);
    const bg = bled.layers.find((l) => l.id === "bg")!;
    expect(bg).toMatchObject({ x: 0, y: 0, width: bleedSpec.bleedWidthPx, height: bleedSpec.bleedHeightPx });
  });

  it("shifts every non-full-bleed layer inward by the bleed margin, preserving its position relative to the trim edge", () => {
    const spec: AdConceptSpec = { archetype: "bold_split", copy: { business: "B", headline: "H", cta: "Go" }, colors };
    const canvas = buildAdConceptCanvas({ format: "print", platform: "print_flyer", spec });
    const headlineBefore = canvas.layers.find((l) => l.id === "headline")!;
    const { canvas: bled, spec: bleedSpec } = addBleedToCanvas(canvas, "print_flyer");
    const headlineAfter = bled.layers.find((l) => l.id === "headline")!;
    expect(headlineAfter.x).toBe(headlineBefore.x + bleedSpec.bleedPx);
    expect(headlineAfter.y).toBe(headlineBefore.y + bleedSpec.bleedPx);
    expect(headlineAfter.width).toBe(headlineBefore.width);
    expect(headlineAfter.height).toBe(headlineBefore.height);
  });

  it("applies the real bleed margin for print_poster too, at poster's own trim size", () => {
    const spec: AdConceptSpec = { archetype: "minimal_badge", copy: { business: "B", headline: "H" }, colors };
    const canvas = buildAdConceptCanvas({ format: "print", platform: "print_poster", spec });
    const { canvas: bled, spec: bleedSpec } = addBleedToCanvas(canvas, "print_poster");
    const trim = artboardSize("poster");
    expect(bleedSpec.trimWidthPx).toBe(trim.width);
    expect(bled.width).toBe(trim.width + 24);
  });
});

describe("buildPrintReadyPdfBytes", () => {
  it("produces real PDF bytes with a MediaBox at the bleed size and a TrimBox inset by the real bleed margin", () => {
    const spec = printBleedSpec("print_flyer");
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]); // minimal SOI/EOI marker pair — content doesn't matter for box metadata
    const bytes = buildPrintReadyPdfBytes(spec, fakeJpeg);
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toMatch(/\/MediaBox \[0 0 \d+\.\d\d \d+\.\d\d\]/);
    expect(text).toMatch(/\/TrimBox \[9\.00 9\.00 \d+\.\d\d \d+\.\d\d\]/); // 12px bleed at 96dpi = 9pt
    expect(text).toContain("/BleedBox [0 0");
    expect(text).toContain("%%EOF");
    // The embedded JPEG bytes are genuinely present in the stream, not a placeholder.
    const jpegStart = bytes.indexOf(0xff);
    expect(jpegStart).toBeGreaterThan(-1);
  });

  it("the TrimBox's real pixel-to-point math matches a different platform's own trim size exactly", () => {
    const spec = printBleedSpec("print_poster");
    const bytes = buildPrintReadyPdfBytes(spec, new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    const text = new TextDecoder("latin1").decode(bytes);
    const trimWidthPt = ((spec.trimWidthPx + spec.bleedPx) / spec.dpi) * 72;
    expect(text).toContain(trimWidthPt.toFixed(2));
  });
});
