import { z } from "zod";

// Direct media files only. Provider iframe embeds belong to the existing Video section.
export const collageMediaUrlSchema = z.string().trim().max(2000).refine(value => {
  if (!value) return true;
  if (/^\/(?![\\/])[^\\\s]*$/.test(value)) return true;
  try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password; } catch { return false; }
}, "Use an uploaded file or a complete https address.");
export const collagePageLinkSchema = z.string().trim().max(500).refine(value => !value || /^\/(?![\\/])[^\\\s]*$/.test(value) || /^#[a-z0-9_-]+$/i.test(value) || collageMediaUrlSchema.safeParse(value).success, "Use a page path or an https link.");
export const collageVideoSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
  label: z.string().trim().min(1).max(120).default("Video"),
  src: collageMediaUrlSchema.default(""), poster: collageMediaUrlSchema.default(""),
  captionsSrc: collageMediaUrlSchema.default(""), captionsLanguage: z.string().regex(/^[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/).default("en"),
  mode: z.enum(["controls", "loop", "scrub"]).default("controls"),
  href: collagePageLinkSchema.default(""), linkLabel: z.string().trim().min(1).max(80).default("Explore this story"),
  leftPct: z.number().min(-20).max(110).default(10), topPct: z.number().min(-20).max(110).default(25),
  widthPct: z.number().min(10).max(100).default(70), aspectRatio: z.number().min(0.3).max(4).default(16/9),
  radius: z.number().min(0).max(200).default(20), zIndex: z.number().int().min(1).max(80).default(10),
  frameShape: z.enum(["rectangle", "oval", "torn", "ticket"]).optional(),
  frameWidth: z.number().min(0).max(20).optional(),
  frameColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  travelX: z.number().min(-1000).max(1000).default(0), travelY: z.number().min(-1000).max(1000).default(-80),
  rotate: z.number().min(-180).max(180).default(0), endScale: z.number().min(0.2).max(3).default(1),
  scrollStart: z.number().min(0).max(0.95).default(0), scrollEnd: z.number().min(0.01).max(1).default(1),
}).refine(value => value.scrollEnd > value.scrollStart, "End must follow start.");
export const collageVideosSchema = z.array(collageVideoSchema).max(6).refine(items => new Set(items.map(item => item.id)).size === items.length, "Video ids must be unique.");
export type CollageVideo = z.infer<typeof collageVideoSchema>;
export function collageVideoClip(shape: CollageVideo['frameShape']) {
  if(shape==='oval')return 'ellipse(50% 50% at 50% 50%)';
  // Kept byte-for-byte in sync with lib/creative-core/visual-effects.ts's own TORN_PAPER_CLIP_PATH
  // (that file's own comment explains why it's a separate literal, not a shared import, and the
  // irregular/non-periodic-notch fix this round applied to both).
  if(shape==='torn')return 'polygon(0% 2%,9.7% 2.9%,19.4% 1.5%,32.7% 1.1%,48.8% 4.1%,60.2% 0.9%,77.4% 1%,89.9% 4.1%,100% 1.5%,97.8% 15.9%,99.1% 27.6%,99% 46%,97.9% 60.7%,98.6% 75.7%,99.2% 93%,97.4% 100%,86.2% 96.1%,71.1% 98.8%,57.2% 100%,42.5% 97.2%,26.9% 99.9%,17.2% 99.1%,2% 97.4%,0% 99.3%,2.1% 82.2%,0.6% 64.8%,0.9% 48.7%,2.1% 35.5%,0.6% 24.8%,0.5% 14.2%,3% 0%)';
  if(shape==='ticket')return 'polygon(5% 0,95% 0,95% 7%,100% 12%,100% 88%,95% 93%,95% 100%,5% 100%,5% 93%,0 88%,0 12%,5% 7%)';
  return undefined;
}
/**
 * Organic/artistic non-rectangular photo-cutout-sticker frame shapes (owner, 2026-12-31: "the
 * photo doesn't make sense, it's way too square, like the edges... make the edges able to be
 * different shapes so it looks nice and artistic", not a flat rectangular crop line). Reuses
 * the exact torn-paper path above for "torn" rather than a third copy of the literal. "scallop"
 * and "blob" are new: deterministic (seeded once, baked in as a fixed polygon — same discipline
 * as "torn" above, not computed per render) smooth polar-radius perimeters — "scallop" is
 * regular rounded bumps (a stamp/sticker edge), "blob" is irregular low-frequency lumps (a
 * paint-splotch/cloud silhouette) — intentionally different from each other and from "torn"'s
 * jagged notches, so applying a different one per cutout reads as varied, not uniform rectangles.
 */
export function cutoutFrameClip(shape: "rect" | "torn" | "scallop" | "blob" | undefined) {
  if (shape === "torn") return collageVideoClip("torn");
  if (shape === "scallop") return "polygon(98.2% 50.0%,95.8% 54.8%,91.0% 58.7%,87.9% 62.3%,88.3% 67.0%,89.9% 73.0%,89.0% 78.3%,84.3% 80.8%,78.0% 81.1%,73.4% 82.2%,71.0% 86.3%,68.8% 92.1%,64.9% 95.8%,59.6% 95.1%,54.4% 91.7%,50.0% 89.8%,45.6% 91.7%,40.4% 95.1%,35.1% 95.8%,31.2% 92.1%,29.1% 86.3%,26.6% 82.2%,22.0% 81.1%,15.7% 80.8%,11.0% 78.3%,10.1% 73.0%,11.7% 67.0%,12.1% 62.3%,9.0% 58.7%,4.2% 54.8%,1.8% 50.0%,4.2% 45.2%,9.0% 41.3%,12.1% 37.7%,11.7% 33.0%,10.1% 26.9%,11.0% 21.7%,15.7% 19.2%,22.0% 18.9%,26.6% 17.8%,29.0% 13.7%,31.2% 7.9%,35.1% 4.2%,40.4% 4.9%,45.6% 8.3%,50.0% 10.2%,54.4% 8.3%,59.6% 4.9%,64.9% 4.2%,68.8% 7.9%,71.0% 13.7%,73.4% 17.8%,78.0% 18.9%,84.3% 19.2%,89.0% 21.7%,89.9% 26.9%,88.3% 33.0%,87.9% 37.7%,91.0% 41.3%,95.8% 45.2%)";
  if (shape === "blob") return "polygon(97.8% 50.0%,97.3% 56.2%,96.1% 62.4%,94.3% 68.4%,91.6% 74.0%,87.7% 78.9%,82.6% 82.6%,76.8% 84.9%,70.6% 85.7%,64.8% 85.8%,59.6% 85.7%,54.7% 86.0%,50.0% 86.8%,45.0% 87.7%,39.9% 87.8%,34.9% 86.5%,30.6% 83.6%,27.4% 79.4%,25.3% 74.7%,23.7% 70.2%,21.8% 66.3%,18.9% 62.9%,15.0% 59.4%,10.5% 55.2%,6.2% 50.0%,3.2% 43.8%,2.1% 37.2%,3.1% 30.6%,5.9% 24.5%,9.9% 19.2%,14.7% 14.7%,20.1% 11.0%,26.0% 8.4%,32.2% 7.1%,38.7% 7.7%,44.6% 9.1%,50.0% 13.6%,54.1% 18.9%,57.1% 23.6%,59.7% 26.6%,62.9% 27.6%,67.6% 27.1%,73.7% 26.3%,80.8% 26.4%,87.7% 28.2%,93.4% 32.0%,97.2% 37.4%,98.9% 43.6%)";
  return undefined; // "rect" / unset — plain rectangular box, unchanged
}
export function collageVideoProgress(layer: CollageVideo, progress: number, enabled = true) {
  return enabled ? Math.max(0, Math.min(1, (progress-layer.scrollStart)/(layer.scrollEnd-layer.scrollStart))) : 0;
}
export function collageVideoTransform(layer: CollageVideo, progress: number, enabled = true) {
  const p = collageVideoProgress(layer, progress, enabled);
  return `translate3d(${layer.travelX*p}px, ${layer.travelY*p}px, 0) rotate(${layer.rotate*p}deg) scale(${1+(layer.endScale-1)*p})`;
}
