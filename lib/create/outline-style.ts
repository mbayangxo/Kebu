import { z } from "zod";

/**
 * A real decorative silhouette outline — follows the actual rendered alpha edge of
 * whatever it's applied to (a precision photo cutout, a shape, or text), not a
 * bounding-box border. Rendered via an SVG filter (feMorphology dilate/erode +
 * feComposite arithmetic subtraction to get a ring mask, flood-colored, then merged
 * with the source) — see `silhouette-outline.tsx`. Never a substitute for a clean
 * cutout: this only decorates an edge that's already correctly segmented.
 */
export const outlineStyleSchema = z.object({
  enabled: z.boolean().optional().default(false),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#ffffff"),
  width: z.number().min(0).max(24).optional().default(4),
  /** Where the stroke sits relative to the silhouette edge. */
  placement: z.enum(["outside", "inside", "center"]).optional().default("outside"),
  /** Extra concentric strokes beyond the first, each offset outward by `strokeOffset`. */
  strokeCount: z.number().int().min(1).max(3).optional().default(1),
  strokeOffset: z.number().min(0).max(12).optional().default(3),
  /** Gaussian blur (px) applied to the alpha edge before computing the ring — rounds sharp corners. */
  smoothing: z.number().min(0).max(6).optional().default(0),
  /**
   * Stroke pattern (owner, 2026-12-31: "square line, a straight line, zigzag, or a different
   * shape" — not just width/placement/color). "solid" is the original smooth ring. "zigzag" is
   * a genuine jagged/torn-looking ring that still follows the real segmented silhouette — built
   * with a filter-based displacement technique (feTurbulence + feDisplacementMap perturbing the
   * morphed edge before the ring is derived), not a vector contour extraction. A true vector
   * zigzag/dashed stroke that still hugs an organic photo silhouette would need marching-squares
   * contour extraction from the alpha channel — investigated, not built: the current architecture
   * is purely raster SVG-filter based (feMorphology/feComposite on SourceAlpha), with no vector
   * path to apply stroke-dasharray to. A real "sharp/square corner" variant has the same gap: SVG
   * feMorphology does not expose control over its structuring-element shape, so a genuinely
   * square-cornered ring on an organic silhouette is the same unresolved vector-contour problem,
   * not attempted here rather than faked.
   */
  pattern: z.enum(["solid", "zigzag"]).optional().default("solid"),
  shadow: z
    .object({
      enabled: z.boolean().optional().default(false),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#000000"),
      blur: z.number().min(0).max(40).optional().default(12),
      offsetX: z.number().min(-40).max(40).optional().default(0),
      offsetY: z.number().min(-40).max(40).optional().default(8),
      opacity: z.number().min(0).max(1).optional().default(0.4),
    })
    .default({ enabled: false, color: "#000000", blur: 12, offsetX: 0, offsetY: 8, opacity: 0.4 }),
});
export type OutlineStyle = z.infer<typeof outlineStyleSchema>;

export const DEFAULT_OUTLINE_STYLE: OutlineStyle = outlineStyleSchema.parse({});

/** The radius (px) of each concentric stroke ring, outermost last — used to build the filter. */
export function outlineStrokeRadii(style: OutlineStyle): number[] {
  const radii: number[] = [];
  for (let i = 0; i < style.strokeCount; i++) {
    radii.push(style.width + i * style.strokeOffset);
  }
  return radii;
}

export function outlineIsVisible(style: OutlineStyle | undefined | null): style is OutlineStyle {
  return Boolean(style?.enabled && (style.width > 0 || style.shadow?.enabled));
}
