import { describe, expect, test } from "vitest";
import { fullMask, type Bounds, type Rgba } from "@/lib/create/cutout-mask";
import { checkProductPhotoSubject, checkSubjectOverlaps, mergeProductPhotoReports, type ProductPhotoReport } from "@/lib/create/product-photo-checks";

/** A fully opaque RGBA block of `width`×`height`, optionally with a border ring of a given alpha. */
function opaqueBlock(width: number, height: number, opts: { ringAlpha?: number; ringWidth?: number } = {}): Rgba {
  const img = new Uint8ClampedArray(width * height * 4);
  const ringWidth = opts.ringWidth ?? 3;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onRing = x < ringWidth || x >= width - ringWidth || y < ringWidth || y >= height - ringWidth;
      const alpha = onRing && opts.ringAlpha !== undefined ? opts.ringAlpha : 255;
      img.set([10, 20, 30, alpha], (y * width + x) * 4);
    }
  }
  return img;
}

function boundsAt(x: number, y: number, width: number, height: number): Bounds {
  return { x, y, width, height };
}

describe("checkProductPhotoSubject", () => {
  test("a clean, well-sized, centered cutout has no issues and is ready", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask: fullMask(10, 10),
      exported: { width: 400, height: 400, pixels: opaqueBlock(400, 400), bounds: boundsAt(100, 100, 400, 400) },
    });
    expect(report.ready).toBe(true);
    expect(report.issues).toEqual([]);
    expect(report.score).toBe(100);
  });

  test("a nearly-empty mask is a blocker, even if exported happens to be non-null", () => {
    const mask = fullMask(10, 10);
    for (let i = 1; i < mask.length; i++) mask[i] = 0; // keep only 1/100 of the mask
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask,
      exported: { width: 4, height: 4, pixels: opaqueBlock(4, 4), bounds: boundsAt(0, 0, 4, 4) },
    });
    expect(report.ready).toBe(false);
    expect(report.issues.map((i) => i.id)).toEqual(["mask:s1"]);
  });

  test("a null exported (nothing kept) is the same blocker", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask: fullMask(10, 10),
      exported: null,
    });
    expect(report.ready).toBe(false);
    expect(report.issues[0].category).toBe("mask");
  });

  test("a small cutout warns about resolution", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask: fullMask(10, 10),
      exported: { width: 120, height: 120, pixels: opaqueBlock(120, 120), bounds: boundsAt(0, 0, 120, 120) },
    });
    expect(report.issues.map((i) => i.id)).toContain("resolution:s1");
    expect(report.ready).toBe(true); // a warning never blocks
  });

  test("a subject touching every edge of the photo warns about framing", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 400,
      imageHeight: 400,
      mask: fullMask(10, 10),
      exported: { width: 400, height: 400, pixels: opaqueBlock(400, 400), bounds: boundsAt(0, 0, 400, 400) },
    });
    expect(report.issues.map((i) => i.id)).toContain("framing:s1");
  });

  test("a wide semi-transparent edge ring warns about leftover fringe", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask: fullMask(10, 10),
      exported: { width: 300, height: 300, pixels: opaqueBlock(300, 300, { ringAlpha: 120, ringWidth: 3 }), bounds: boundsAt(50, 50, 300, 300) },
    });
    expect(report.issues.map((i) => i.id)).toContain("edges:s1");
  });

  test("a crisp (fully opaque or fully transparent) edge does not trigger the fringe warning", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask: fullMask(10, 10),
      exported: { width: 300, height: 300, pixels: opaqueBlock(300, 300), bounds: boundsAt(50, 50, 300, 300) },
    });
    expect(report.issues.map((i) => i.id)).not.toContain("edges:s1");
  });

  test("an extremely long/thin cutout warns about aspect ratio", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 2000,
      imageHeight: 2000,
      mask: fullMask(10, 10),
      exported: { width: 900, height: 250, pixels: opaqueBlock(900, 250), bounds: boundsAt(0, 0, 900, 250) },
    });
    expect(report.issues.map((i) => i.id)).toContain("aspect:s1");
  });

  test("score drops by 15 per blocker and 4 per warning, floored at 0", () => {
    const report = checkProductPhotoSubject({
      subjectId: "s1",
      imageWidth: 1000,
      imageHeight: 1000,
      mask: fullMask(10, 10),
      exported: { width: 120, height: 900, pixels: opaqueBlock(120, 900), bounds: boundsAt(0, 0, 120, 900) },
    });
    // small (warning) + extreme aspect (warning) = 2 warnings, no blockers.
    expect(report.totals).toEqual({ blockers: 0, warnings: 2 });
    expect(report.score).toBe(92);
  });
});

describe("checkSubjectOverlaps / mergeProductPhotoReports", () => {
  test("two subjects covering almost the same area are flagged", () => {
    const issues = checkSubjectOverlaps([
      { id: "s1", bounds: boundsAt(0, 0, 100, 100) },
      { id: "s2", bounds: boundsAt(5, 5, 100, 100) },
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0].id).toBe("batch:s1:s2");
    expect(issues[0].category).toBe("batch");
  });

  test("two genuinely disjoint subjects are not flagged", () => {
    const issues = checkSubjectOverlaps([
      { id: "s1", bounds: boundsAt(0, 0, 50, 50) },
      { id: "s2", bounds: boundsAt(200, 200, 50, 50) },
    ]);
    expect(issues).toEqual([]);
  });

  test("merge combines per-subject issues and batch issues into one report with a correct total", () => {
    const clean: ProductPhotoReport = { ready: true, score: 100, issues: [], totals: { blockers: 0, warnings: 0 } };
    const warned: ProductPhotoReport = {
      ready: true,
      score: 96,
      issues: [{ id: "resolution:s2", category: "resolution", severity: "warning", subjectId: "s2", message: "m", fix: "f", aiFixable: false }],
      totals: { blockers: 0, warnings: 1 },
    };
    const batchIssues = checkSubjectOverlaps([
      { id: "s1", bounds: boundsAt(0, 0, 100, 100) },
      { id: "s2", bounds: boundsAt(0, 0, 100, 100) },
    ]);
    const merged = mergeProductPhotoReports([clean, warned], batchIssues);
    expect(merged.totals).toEqual({ blockers: 0, warnings: 2 });
    expect(merged.ready).toBe(true);
  });
});
