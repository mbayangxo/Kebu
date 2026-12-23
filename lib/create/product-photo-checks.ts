/**
 * Product Photography's own Marketplace-Ready-style checker — a static,
 * deterministic analyzer over one cutout's pixels (not a provider call, not
 * an AI opinion). Same shape as `lib/create/marketplace-ready-checker.ts`
 * deliberately — `issues[]` with a plain-language `message`/`fix` and an
 * honest `aiFixable`, a `ready` flag, a score — so this reads as the same
 * family of tool: the customer reviews and fixes, nothing is auto-applied
 * or silently blocked.
 *
 * Deliberately NOT covered here (would need a real segmentation/vision
 * model, not a pixel-buffer walk): whether the cutout is actually *correct*
 * (the right product, no missing fingers/limbs, color-accurate under the
 * studio's lighting). This only catches mechanical defects a pixel buffer
 * can actually prove: too small, almost nothing kept, no margin at all,
 * a feather/background halo left on the edge, an extreme aspect ratio, and
 * — across a batch — two subjects that are really the same cutout twice.
 */
import { keptShare, type Bounds, type Mask, type Rgba } from "./cutout-mask";

export type ProductPhotoCategory = "resolution" | "framing" | "edges" | "mask" | "batch";
export type ProductPhotoSeverity = "blocker" | "warning";

export type ProductPhotoIssue = {
  /** Stable, dedupe-safe id: category:subjectId[:otherSubjectId] */
  id: string;
  category: ProductPhotoCategory;
  severity: ProductPhotoSeverity;
  subjectId: string;
  message: string;
  fix: string;
  aiFixable: boolean;
};

export type ProductPhotoReport = {
  /** True only when there are zero blockers. Warnings never block saving or exporting. */
  ready: boolean;
  /** 0–100. 100 minus 15 per blocker and 4 per warning, floored at 0. */
  score: number;
  issues: ProductPhotoIssue[];
  totals: { blockers: number; warnings: number };
};

const MIN_DIMENSION_WARN = 240;
const NEARLY_EMPTY_SHARE = 0.015;
const EXTREME_ASPECT_RATIO = 3;
const FRINGE_RING_SHARE_WARN = 0.35;
const OVERLAP_IOU_WARN = 0.5;

function scoreOf(issues: readonly ProductPhotoIssue[]): number {
  let blockers = 0, warnings = 0;
  for (const i of issues) if (i.severity === "blocker") blockers++; else warnings++;
  return Math.max(0, 100 - blockers * 15 - warnings * 4);
}

function reportOf(issues: ProductPhotoIssue[]): ProductPhotoReport {
  let blockers = 0, warnings = 0;
  for (const i of issues) if (i.severity === "blocker") blockers++; else warnings++;
  return { ready: blockers === 0, score: scoreOf(issues), issues, totals: { blockers, warnings } };
}

/**
 * Share of the exported, cropped RGBA's *outer ring* (its own edge, inset by
 * `ringWidth`) whose alpha is neither fully transparent nor fully opaque.
 * A real cutout's edge is mostly either 0 or 255 outside a thin feathered
 * rim; a wide band of partial alpha there usually means leftover
 * background color bleeding through, or feather set far higher than the
 * subject needs.
 */
function edgeFringeShare(pixels: Rgba, width: number, height: number, ringWidth = 3): number {
  if (width < ringWidth * 2 + 1 || height < ringWidth * 2 + 1) return 0;
  let ring = 0, partial = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const onRing = x < ringWidth || x >= width - ringWidth || y < ringWidth || y >= height - ringWidth;
      if (!onRing) continue;
      ring++;
      const a = pixels[(y * width + x) * 4 + 3];
      if (a > 10 && a < 245) partial++;
    }
  }
  return ring ? partial / ring : 0;
}

export type CheckSubjectInput = {
  subjectId: string;
  /** The full working photo's size, to detect "touches every edge". */
  imageWidth: number;
  imageHeight: number;
  /** The subject's own full-size mask, pre-feather/pre-crop — for the "nearly empty" check. */
  mask: Mask;
  /** The exported, feathered, cropped RGBA and the bounds it was cropped from. */
  exported: { width: number; height: number; pixels: Rgba; bounds: Bounds } | null;
};

/** Checks one subject's cutout. A null `exported` (nothing kept) is itself the blocker. */
export function checkProductPhotoSubject(input: CheckSubjectInput): ProductPhotoReport {
  const issues: ProductPhotoIssue[] = [];
  const { subjectId } = input;

  const share = keptShare(input.mask);
  if (share < NEARLY_EMPTY_SHARE || !input.exported) {
    issues.push({
      id: `mask:${subjectId}`,
      category: "mask",
      severity: "blocker",
      subjectId,
      message: "Almost nothing is kept in this subject's mask.",
      fix: "Undo, or use Restore to bring back the product before exporting.",
      aiFixable: false,
    });
    return reportOf(issues);
  }

  const { width, height, pixels, bounds } = input.exported;

  if (width < MIN_DIMENSION_WARN || height < MIN_DIMENSION_WARN) {
    issues.push({
      id: `resolution:${subjectId}`,
      category: "resolution",
      severity: "warning",
      subjectId,
      message: `This cutout is only ${width}×${height}px — it may look blurry enlarged in a product listing.`,
      fix: "Use a higher-resolution original photo, or avoid cropping in so tightly.",
      aiFixable: false,
    });
  }

  const touchesEveryEdge =
    bounds.x === 0 && bounds.y === 0 && bounds.x + bounds.width >= input.imageWidth && bounds.y + bounds.height >= input.imageHeight;
  if (touchesEveryEdge) {
    issues.push({
      id: `framing:${subjectId}`,
      category: "framing",
      severity: "warning",
      subjectId,
      message: "The subject touches every edge of the photo with no margin.",
      fix: "Re-shoot with more background margin, or zoom out slightly before cutting out.",
      aiFixable: false,
    });
  }

  const fringe = edgeFringeShare(pixels, width, height);
  if (fringe > FRINGE_RING_SHARE_WARN) {
    issues.push({
      id: `edges:${subjectId}`,
      category: "edges",
      severity: "warning",
      subjectId,
      message: "A wide band of partially transparent pixels runs along this cutout's edge — likely leftover background or heavy feathering.",
      fix: "Lower Soften edge, or use Restore right at the boundary to clean up the edge.",
      aiFixable: false,
    });
  }

  const longSide = Math.max(width, height), shortSide = Math.max(1, Math.min(width, height));
  if (longSide / shortSide > EXTREME_ASPECT_RATIO) {
    issues.push({
      id: `aspect:${subjectId}`,
      category: "framing",
      severity: "warning",
      subjectId,
      message: "This cutout's shape is very long and thin, which may not sit well in a square product card.",
      fix: "Crop tighter around the product, or export a second, squarer variant.",
      aiFixable: false,
    });
  }

  return reportOf(issues);
}

function iou(a: Bounds, b: Bounds): number {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width), y1 = Math.min(a.y + a.height, b.y + b.height);
  const interW = Math.max(0, x1 - x0), interH = Math.max(0, y1 - y0);
  const inter = interW * interH;
  if (!inter) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

/** Batch-level check across already-exported subjects: flags likely duplicate cutouts. */
export function checkSubjectOverlaps(subjects: readonly { id: string; bounds: Bounds }[]): ProductPhotoIssue[] {
  const issues: ProductPhotoIssue[] = [];
  for (let i = 0; i < subjects.length; i++) {
    for (let j = i + 1; j < subjects.length; j++) {
      const overlap = iou(subjects[i].bounds, subjects[j].bounds);
      if (overlap > OVERLAP_IOU_WARN) {
        issues.push({
          id: `batch:${subjects[i].id}:${subjects[j].id}`,
          category: "batch",
          severity: "warning",
          subjectId: subjects[i].id,
          message: "Two subjects cover almost the same area of the photo — likely the same product cut out twice.",
          fix: "Check whether both are meant to be separate exports, or delete one of them.",
          aiFixable: false,
        });
      }
    }
  }
  return issues;
}

/** Merges per-subject reports with any batch-level overlap issues into one combined report. */
export function mergeProductPhotoReports(reports: readonly ProductPhotoReport[], batchIssues: readonly ProductPhotoIssue[] = []): ProductPhotoReport {
  return reportOf([...reports.flatMap((r) => r.issues), ...batchIssues]);
}
