/**
 * Multi-subject product photography on top of Kebu's native cutout-mask
 * engine (`lib/create/cutout-mask.ts`). A single product photo often shows
 * several items (a bottle and its cap, a product and a close-up of its
 * label) that need separate transparent cutouts. This module adds no new
 * pixel operations of its own — every mask edit still goes through the
 * exact same `wandSelect`/`paintStroke`/`removePlainBackground`/
 * `featherMask` primitives, just applied to one of several independent
 * masks ("subjects") over the same decoded photo instead of a single one.
 */
import { applyMask, cropRgba, featherMask, fullMask, visibleBounds, type Bounds, type Mask, type Rgba } from "./cutout-mask";

export type ProductSubject = {
  id: string;
  name: string;
  mask: Mask;
  feather: number;
};

export function newSubject(id: string, name: string, width: number, height: number, feather = 1): ProductSubject {
  return { id, name, mask: fullMask(width, height), feather };
}

/**
 * Seeds a new subject from the Segmentation and Matting Engine's (ledger D36,
 * lib/create/segmentation-engine.ts) automatic mask — a point-prompted SlimSAM click for one of
 * several items in a product shot, or a MODNet/BiRefNet pass for the shot's main subject. Still
 * produces an ordinary `ProductSubject`: `wandSelect`/`paintStroke`/`featherMask` all work on the
 * result exactly as if a human had drawn it by hand, same as every other subject's mask — this
 * only changes where the STARTING mask comes from, never the editing path after it.
 */
export function subjectFromAutomaticMask(id: string, name: string, mask: Mask, feather = 1): ProductSubject {
  return { id, name, mask, feather };
}

/** First unused "s1", "s2", ... id — stable even after a subject in the middle is deleted. */
export function nextSubjectId(existing: readonly { id: string }[]): string {
  const used = new Set(existing.map((s) => s.id));
  let n = existing.length + 1;
  while (used.has(`s${n}`)) n++;
  return `s${n}`;
}

/** First unused "Subject N" name. */
export function nextSubjectName(existing: readonly { name: string }[]): string {
  const used = new Set(existing.map((s) => s.name));
  let n = existing.length + 1;
  while (used.has(`Subject ${n}`)) n++;
  return `Subject ${n}`;
}

export type ExportedSubject = {
  id: string;
  name: string;
  width: number;
  height: number;
  pixels: Rgba;
  /** Bounds within the *original, full* working image this was cropped from. */
  bounds: Bounds;
};

/**
 * Feathers, masks and trims one subject to its visible bounds. Returns null
 * when the subject's mask keeps nothing (an all-erased subject) — callers
 * should not upload or count a null result, the same "nothing to save"
 * guard the single-subject save flow already has.
 */
export function exportSubject(
  image: { width: number; height: number; pixels: Rgba },
  subject: ProductSubject,
  padding = 4,
): ExportedSubject | null {
  const soft = subject.feather ? featherMask(subject.mask, image.width, image.height, subject.feather) : subject.mask;
  const cut = applyMask(image.pixels, soft);
  const bounds = visibleBounds(cut, image.width, image.height, padding);
  if (!bounds) return null;
  const pixels = cropRgba(cut, image.width, bounds);
  return { id: subject.id, name: subject.name, width: bounds.width, height: bounds.height, pixels, bounds };
}

/** Exports every subject, in order, skipping (not erroring on) any with nothing kept. */
export function exportAllSubjects(
  image: { width: number; height: number; pixels: Rgba },
  subjects: readonly ProductSubject[],
  padding = 4,
): ExportedSubject[] {
  const out: ExportedSubject[] = [];
  for (const subject of subjects) {
    const exported = exportSubject(image, subject, padding);
    if (exported) out.push(exported);
  }
  return out;
}

/** Filesystem/URL-safe slug from a subject's own name, for naming an export file. */
export function subjectSlug(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "subject"
  );
}
