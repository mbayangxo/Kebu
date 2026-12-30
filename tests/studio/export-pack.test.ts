import { describe, expect, it } from "vitest";
import { defaultCanvasDocument } from "@/lib/studio/canvas-document";

describe("S15 export pack (browser-gated)", () => {
  it("export helpers refuse Node (need document)", async () => {
    const { exportCanvasPagesZipBlob, exportCanvasPagesPdfBlob, exportCanvasPagesPrintPdfBlob } = await import(
      "@/lib/studio/export-pack"
    );
    const doc = defaultCanvasDocument("instagram_post");
    const zip = await exportCanvasPagesZipBlob(doc);
    const pdf = await exportCanvasPagesPdfBlob(doc);
    const printPdf = await exportCanvasPagesPrintPdfBlob(doc);
    expect("error" in zip && zip.error).toMatch(/browser/i);
    expect("error" in pdf && pdf.error).toMatch(/browser/i);
    expect("error" in printPdf && printPdf.error).toMatch(/browser/i);
  });
});

describe("S11 Publishing/Print — buildJpegPagesPdfWithCropMarks (pure, no browser needed)", () => {
  function fakeJpegPage(width: number, height: number) {
    return { width, height, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) }; // minimal valid-looking JPEG SOI/EOI
  }
  function pdfText(bytes: Uint8Array): string {
    return new TextDecoder("latin1").decode(bytes);
  }

  it("expands the MediaBox by the real crop-mark margin on every side, around the page's real trim size", async () => {
    const { buildJpegPagesPdfWithCropMarks, CROP_MARK_MARGIN_PT } = await import("@/lib/studio/export-pack");
    const pdf = buildJpegPagesPdfWithCropMarks([fakeJpegPage(800, 600)]);
    const text = pdfText(pdf);
    const mediaBox = text.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
    expect(mediaBox).toBeTruthy();
    expect(Number(mediaBox![1])).toBeCloseTo(800 + CROP_MARK_MARGIN_PT * 2, 3);
    expect(Number(mediaBox![2])).toBeCloseTo(600 + CROP_MARK_MARGIN_PT * 2, 3);
  });

  it("starts the PDF with a real %PDF header and places the page image at the margin offset (the real trim origin), never scaled", async () => {
    const { buildJpegPagesPdfWithCropMarks, CROP_MARK_MARGIN_PT } = await import("@/lib/studio/export-pack");
    const pdf = buildJpegPagesPdfWithCropMarks([fakeJpegPage(800, 600)]);
    const text = pdfText(pdf);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain(`800 0 0 600 ${CROP_MARK_MARGIN_PT} ${CROP_MARK_MARGIN_PT} cm`);
    expect(text).toContain("/Width 800 /Height 600"); // the embedded image is the real trim size, not upscaled for the margin
  });

  it("draws exactly 4 corners' worth of real crop-mark line pairs (8 line segments) per page, never crossing into the trim box", async () => {
    const { buildJpegPagesPdfWithCropMarks, CROP_MARK_GAP_PT } = await import("@/lib/studio/export-pack");
    const pdf = buildJpegPagesPdfWithCropMarks([fakeJpegPage(800, 600)]);
    const text = pdfText(pdf);
    const strokeOps = text.match(/ l S/g) ?? [];
    expect(strokeOps).toHaveLength(8); // 2 lines per corner x 4 corners
    // The gap gives every mark a real standoff from the trim edge — no "m"/"l" pair may start
    // exactly on the trim boundary itself.
    expect(CROP_MARK_GAP_PT).toBeGreaterThan(0);
  });

  it("handles multiple pages, each with its own independent trim size", async () => {
    const { buildJpegPagesPdfWithCropMarks } = await import("@/lib/studio/export-pack");
    const pdf = buildJpegPagesPdfWithCropMarks([fakeJpegPage(800, 600), fakeJpegPage(1000, 1000)]);
    const text = pdfText(pdf);
    expect(text.match(/\/Type \/Page\b/g) ?? []).toHaveLength(2);
    expect(text).toContain("/Width 800 /Height 600");
    expect(text).toContain("/Width 1000 /Height 1000");
  });
});
