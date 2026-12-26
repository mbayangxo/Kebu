import { z } from "zod";
import {
  artboardSize,
  studioLayerBounds,
  STUDIO_DESIGN_TYPES,
  type CanvasLayer,
  type CanvasPage,
  type StudioDesignType,
} from "@/lib/studio/canvas-document";

/**
 * Social Media & Content Studio — intelligent per-platform resizing (roadmap
 * §4/§5): retarget a real page's real layers onto a different platform
 * format's artboard size, rather than making the creator rebuild from
 * scratch for every target.
 *
 * Honesty note: "intelligent" here means geometry-aware — it keeps the real
 * union bounding box of the page's own layers centered and never shows
 * empty space beyond the original artwork (the same contract as CSS
 * `object-fit: cover`), computed from `studioLayerBounds` (the same function
 * Studio's own alignment tools already use, so this is provably consistent
 * with what the browser actually paints). It is NOT AI saliency detection —
 * no model decides what matters in the frame; the real layer geometry does.
 */

/** Where a scaled page's visible window should start along one axis so it stays centered on the
 * real content's bounding box without ever showing space outside the scaled page itself. */
export function clampedCenterOffset(contentCenter: number, viewportSize: number, scaledPageSize: number): number {
  const idealLeft = contentCenter - viewportSize / 2;
  const maxLeft = Math.max(0, scaledPageSize - viewportSize);
  return Math.min(Math.max(idealLeft, 0), maxLeft);
}

export function unionLayerBounds(layers: CanvasLayer[]): { left: number; top: number; right: number; bottom: number } | null {
  const visible = layers.filter((l) => l.opacity > 0);
  if (!visible.length) return null;
  const boxes = visible.map(studioLayerBounds);
  return {
    left: Math.min(...boxes.map((b) => b.left)),
    top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
}

export function retargetCanvasPage(page: CanvasPage, targetWidth: number, targetHeight: number): CanvasPage {
  const scale = Math.max(targetWidth / page.width, targetHeight / page.height);
  const scaledPageWidth = page.width * scale;
  const scaledPageHeight = page.height * scale;

  const union = unionLayerBounds(page.layers);
  // No visible content (an empty page) — fall back to the page's own geometric center.
  const contentCenterX = union ? ((union.left + union.right) / 2) * scale : scaledPageWidth / 2;
  const contentCenterY = union ? ((union.top + union.bottom) / 2) * scale : scaledPageHeight / 2;

  const offsetX = clampedCenterOffset(contentCenterX, targetWidth, scaledPageWidth);
  const offsetY = clampedCenterOffset(contentCenterY, targetHeight, scaledPageHeight);

  return {
    ...page,
    width: targetWidth,
    height: targetHeight,
    layers: page.layers.map((layer) => ({
      ...layer,
      x: layer.x * scale - offsetX,
      y: layer.y * scale - offsetY,
      width: layer.width * scale,
      height: layer.height * scale,
      // Text and stroke/shadow sizing scale with the layer so the retargeted page reads the same
      // way, not suddenly tiny or oversized relative to its own box.
      fontSize: layer.fontSize !== undefined ? layer.fontSize * scale : undefined,
      strokeWidth: layer.strokeWidth !== undefined ? layer.strokeWidth * scale : undefined,
      shadowBlur: layer.shadowBlur !== undefined ? layer.shadowBlur * scale : undefined,
      shadowX: layer.shadowX !== undefined ? layer.shadowX * scale : undefined,
      shadowY: layer.shadowY !== undefined ? layer.shadowY * scale : undefined,
      cornerRadius: layer.cornerRadius !== undefined ? layer.cornerRadius * scale : undefined,
    })),
  };
}

export const retargetRequestSchema = z.object({
  targetDesignType: z.enum(STUDIO_DESIGN_TYPES),
  /** Which page to retarget; defaults to the document's first page when omitted. */
  pageId: z.string().trim().min(1).max(60).optional(),
});

/** Plain-language label for a design type, e.g. "youtube_thumbnail" -> "Youtube thumbnail". No
 * separate label table exists for every design type, so this derives one rather than guessing
 * platform-specific marketing names. */
export function designTypeDisplayName(designType: StudioDesignType): string {
  const words = designType.split("_");
  return words.map((w, i) => (i === 0 ? w[0]!.toUpperCase() + w.slice(1) : w)).join(" ");
}

/** The real per-platform retarget entry point — resolves the target's real artboard size
 * (artboardSize, the same table Studio's own "new design" flow uses) rather than taking an
 * arbitrary width/height, so a retarget always lands on a genuine supported format. */
export function retargetPageToDesignType(page: CanvasPage, targetDesignType: StudioDesignType): CanvasPage {
  const { width, height } = artboardSize(targetDesignType);
  return retargetCanvasPage(page, width, height);
}
