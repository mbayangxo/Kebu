/**
 * Portable, baked decorative outline for generic (non-May) cutouts.
 *
 * D79's real finding: the silhouette outline described in `outline-style.ts` only ever
 * exists as a live SVG filter applied to the May Lècor hero's own layers
 * (`silhouette-outline.tsx`) — a real customer following Cutout Studio's own documented
 * path (D77) has no discoverable way to put an outline on their own cutout at all,
 * because that path only ever saves a plain transparent PNG with no outline-rendering
 * infrastructure wired in anywhere downstream (a freeform canvas object, a product
 * photo, a generic image section — none of them know what an SVG `filter:url(#...)` is).
 *
 * Rather than require every one of those surfaces to adopt the DOM/SVG filter system,
 * this bakes the same real alpha-edge-following outline directly into the exported
 * pixels at save time, so the result is one ordinary transparent PNG that already has
 * its outline — it works anywhere a plain image works, with zero additional wiring.
 *
 * Deliberately scoped, not silently simplified: this ships `placement: "outside"` only
 * (the common case, and what both of May's own two hero cutouts already use) and does
 * not implement `strokeCount`, `strokeOffset`, `smoothing`, or `shadow` from the full
 * `OutlineStyle` schema — `inside`/`center` placement and the remaining knobs are a
 * real, named follow-up, not claimed done here.
 *
 * Algorithm: a two-pass chamfer distance transform (a standard, fast approximation of a
 * Euclidean distance transform — not an exact EDT, accurate to within a few percent,
 * which is more than enough for a decorative stroke) over a thresholded alpha mask,
 * giving each outside pixel its approximate distance to the nearest opaque subject
 * pixel. "solid" paints every pixel within `width` of that edge. "zigzag" reuses the
 * exact same idea as the live SVG filter (perturb the dilated boundary with a coarse,
 * low-frequency noise field before thresholding it — see silhouette-outline.tsx's own
 * comment on why a low frequency reads as jagged/torn rather than a stippled blur) by
 * adding a coarse value-noise offset to the per-pixel threshold radius instead of a
 * constant one.
 */

export type BakedOutlineStyle = {
  enabled: boolean;
  /** #rrggbb */
  color: string;
  /** 0-24px, matches OutlineStyle.width's own range. */
  width: number;
  pattern: "solid" | "zigzag";
};

export const DEFAULT_BAKED_OUTLINE_STYLE: BakedOutlineStyle = {
  enabled: false,
  color: "#ffffff",
  width: 6,
  pattern: "solid",
};

/** Alpha below this does not count as "the subject" for the distance transform. */
const ALPHA_THRESHOLD = 32;

/**
 * How much extra transparent margin an exported crop needs so a baked outline of this
 * style isn't itself clipped at the image's own edge. Mirrors the live filter's own
 * `zigzagPad` reasoning (silhouette-outline.tsx) — zigzag needs more headroom than solid
 * because its threshold radius can exceed the base width by the noise amplitude.
 */
export function bakedOutlinePadding(style: BakedOutlineStyle): number {
  if (!style.enabled || style.width <= 0) return 0;
  const amplitude = style.pattern === "zigzag" ? style.width * 0.9 : 0;
  return Math.ceil(style.width + amplitude) + 4;
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return [255, 255, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Two-pass chamfer distance transform. `inside` is a boolean Uint8Array (1 = subject).
 * Returns, for every pixel, an approximate distance in pixels to the nearest `inside`
 * pixel (0 for pixels that are themselves inside).
 */
function chamferDistanceOutside(inside: Uint8Array, width: number, height: number): Float32Array {
  const INF = 1e6;
  const dist = new Float32Array(width * height);
  for (let i = 0; i < dist.length; i++) dist[i] = inside[i] ? 0 : INF;
  const ORTH = 1;
  const DIAG = Math.SQRT2;
  // Forward pass: top-left to bottom-right.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + ORTH);
      if (y > 0) d = Math.min(d, dist[i - width] + ORTH);
      if (x > 0 && y > 0) d = Math.min(d, dist[i - width - 1] + DIAG);
      if (x < width - 1 && y > 0) d = Math.min(d, dist[i - width + 1] + DIAG);
      dist[i] = d;
    }
  }
  // Backward pass: bottom-right to top-left.
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      let d = dist[i];
      if (x < width - 1) d = Math.min(d, dist[i + 1] + ORTH);
      if (y < height - 1) d = Math.min(d, dist[i + width] + ORTH);
      if (x < width - 1 && y < height - 1) d = Math.min(d, dist[i + width + 1] + DIAG);
      if (x > 0 && y < height - 1) d = Math.min(d, dist[i + width - 1] + DIAG);
      dist[i] = d;
    }
  }
  return dist;
}

/** Deterministic hash → [0,1), used as the value-noise lattice's per-corner value. */
function hash2(ix: number, iy: number): number {
  let h = ix * 374761393 + iy * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return ((h >>> 0) % 10000) / 10000;
}

/** Smooth (bilinear + smoothstep) value noise in roughly [-1, 1], sampled at a coarse
 *  cell size so the result reads as a handful of large waves, not high-frequency static —
 *  the same "low frequency reads as jagged/torn, not stippled" lesson silhouette-outline.tsx
 *  documents for the live filter. */
function coarseNoise(x: number, y: number, cell: number): number {
  const gx = x / cell, gy = y / cell;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const fx = gx - x0, fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const v00 = hash2(x0, y0), v10 = hash2(x0 + 1, y0);
  const v01 = hash2(x0, y0 + 1), v11 = hash2(x0 + 1, y0 + 1);
  const top = v00 + (v10 - v00) * sx;
  const bottom = v01 + (v11 - v01) * sx;
  const v = top + (bottom - top) * sy;
  return v * 2 - 1;
}

/**
 * Bakes a real, alpha-edge-following outline into the given RGBA buffer (outside
 * placement only — see module doc). Returns a new buffer the same size; does not
 * mutate the input.
 */
export function applyBakedOutline(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  style: BakedOutlineStyle,
): Uint8ClampedArray {
  if (!style.enabled || style.width <= 0) return new Uint8ClampedArray(pixels);
  const inside = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < inside.length; i++, p += 4) {
    inside[i] = pixels[p + 3] >= ALPHA_THRESHOLD ? 1 : 0;
  }
  const dist = chamferDistanceOutside(inside, width, height);
  const [r, g, b] = hexToRgb(style.color);
  const amplitude = style.pattern === "zigzag" ? style.width * 0.9 : 0;
  // Coarse cell size scaled to the stroke width, same spirit as the live filter's own
  // baseFrequency tuning — a handful of large waves across the stroke, not static.
  const cell = Math.max(18, style.width * 6);

  const out = new Uint8ClampedArray(pixels);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (inside[i]) continue; // the subject's own pixels are untouched
      const d = dist[i];
      const radius = style.width + (amplitude ? coarseNoise(x, y, cell) * amplitude : 0);
      if (d > radius) continue; // outside the ring entirely
      // Soft 1px antialiased edge at the ring's own outer boundary, so it isn't a
      // hard-jaggy pixel staircase.
      const coverage = d <= radius - 1 ? 1 : Math.max(0, radius - d);
      if (coverage <= 0) continue;
      const p = i * 4;
      const existingAlpha = out[p + 3] / 255;
      const ringAlpha = coverage;
      // "Over" compositing: ring color under whatever (feathered edge) alpha the
      // source pixel already carries here (almost always 0 this far from the subject,
      // but the feathered rim can overlap the first ring pixels).
      const outAlpha = existingAlpha + ringAlpha * (1 - existingAlpha);
      if (outAlpha <= 0) continue;
      out[p] = (out[p] * existingAlpha + r * ringAlpha * (1 - existingAlpha)) / outAlpha;
      out[p + 1] = (out[p + 1] * existingAlpha + g * ringAlpha * (1 - existingAlpha)) / outAlpha;
      out[p + 2] = (out[p + 2] * existingAlpha + b * ringAlpha * (1 - existingAlpha)) / outAlpha;
      out[p + 3] = Math.round(outAlpha * 255);
    }
  }
  return out;
}
