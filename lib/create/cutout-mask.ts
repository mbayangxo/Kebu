/**
 * Native, deterministic pixel-mask engine for Kebu's Cutout Studio.
 *
 * Everything here runs on raw RGBA buffers (the same layout as ImageData), so the
 * editor, tests and any future worker share one implementation. It doesn't use an
 * ML model. "Remove plain background" separates a subject from a backdrop that
 * touches the photo's edges (studio walls, skies, solid colors). Complex scenes
 * need the wand and brush, or a segmentation provider adapter when one is
 * configured. The UI must say which of these produced a cutout.
 *
 * Mask convention: one byte per pixel, 255 = keep, 0 = removed.
 */

export type Rgba = Uint8ClampedArray;
export type Mask = Uint8Array;
export type Bounds = { x: number; y: number; width: number; height: number };

const MAX_DISTANCE = Math.sqrt(3 * 255 * 255);

function assertSize(img: ArrayLike<number>, width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError("Image dimensions must be positive integers.");
  }
  if (img.length !== width * height * 4) throw new RangeError("Pixel buffer does not match the image size.");
}

/** Tolerance 0–100 → squared RGB distance threshold. */
export function toleranceThreshold(tolerance: number): number {
  const t = Number.isFinite(tolerance) ? Math.max(0, Math.min(100, tolerance)) : 0;
  const d = (t / 100) * MAX_DISTANCE;
  return d * d;
}

function distanceSq(img: Rgba, i: number, r: number, g: number, b: number) {
  const dr = img[i] - r, dg = img[i + 1] - g, db = img[i + 2] - b;
  return dr * dr + dg * dg + db * db;
}

export function fullMask(width: number, height: number): Mask {
  return new Uint8Array(width * height).fill(255);
}

/**
 * Contiguous region growing from seed pixels. A pixel joins when its color is
 * within tolerance of the color of the seed that reached it, or when it is
 * already transparent. Returns 1 for pixels in the region.
 */
export function floodRegion(img: Rgba, width: number, height: number, seeds: readonly number[], tolerance: number): Uint8Array {
  assertSize(img, width, height);
  const limit = toleranceThreshold(tolerance);
  const region = new Uint8Array(width * height);
  // Each queued pixel carries the reference color of the seed it grew from.
  const stack = new Int32Array(width * height);
  const ref = new Int32Array(width * height);
  let top = 0;
  for (const seed of seeds) {
    if (!Number.isInteger(seed) || seed < 0 || seed >= width * height || region[seed]) continue;
    region[seed] = 1;
    stack[top] = seed;
    ref[top++] = seed;
  }
  while (top > 0) {
    top--;
    const p = stack[top], origin = ref[top] * 4;
    const r = img[origin], g = img[origin + 1], b = img[origin + 2];
    const x = p % width, y = (p - x) / width;
    const neighbours = [x > 0 ? p - 1 : -1, x < width - 1 ? p + 1 : -1, y > 0 ? p - width : -1, y < height - 1 ? p + width : -1];
    for (const n of neighbours) {
      if (n < 0 || region[n]) continue;
      const i = n * 4;
      if (img[i + 3] < 8 || distanceSq(img, i, r, g, b) <= limit) {
        region[n] = 1;
        stack[top] = n;
        ref[top] = origin / 4;
        top++;
      }
    }
  }
  return region;
}

/**
 * Removes the backdrop connected to the photo's border. Border pixels are grouped
 * by color, and every border pixel close to a dominant border color seeds the fill.
 * The subject survives as long as it doesn't share the backdrop's color across a
 * continuous edge.
 */
export function removePlainBackground(img: Rgba, width: number, height: number, tolerance = 18): Mask {
  assertSize(img, width, height);
  const border: number[] = [];
  for (let x = 0; x < width; x++) { border.push(x); if (height > 1) border.push((height - 1) * width + x); }
  for (let y = 1; y < height - 1; y++) { border.push(y * width); if (width > 1) border.push(y * width + width - 1); }
  // The backdrop is the most common border colour. Other border colours seed the
  // fill only when they are close to it (gradients, vignettes). A subject that
  // touches the frame, like a dark top along the bottom edge, never seeds removal.
  const binOf = (p: number) => { const i = p * 4; return ((img[i] >> 4) << 8) | ((img[i + 1] >> 4) << 4) | (img[i + 2] >> 4); };
  const bins = new Map<number, { count: number; r: number; g: number; b: number }>();
  for (const p of border) {
    if (img[p * 4 + 3] < 8) continue;
    const key = binOf(p), i = p * 4, bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count++; bin.r += img[i]; bin.g += img[i + 1]; bin.b += img[i + 2];
    bins.set(key, bin);
  }
  let top: { count: number; r: number; g: number; b: number } | undefined;
  for (const bin of bins.values()) if (!top || bin.count > top.count) top = bin;
  const near = toleranceThreshold(tolerance);
  const backdrop = top ? [top.r / top.count, top.g / top.count, top.b / top.count] : [0, 0, 0];
  const seeds = border.filter((p) => {
    const i = p * 4;
    if (img[i + 3] < 8) return true;
    if (!top) return false;
    const dr = img[i] - backdrop[0], dg = img[i + 1] - backdrop[1], db = img[i + 2] - backdrop[2];
    return dr * dr + dg * dg + db * db <= near;
  });
  const background = floodRegion(img, width, height, seeds, tolerance);
  const mask = fullMask(width, height);
  for (let p = 0; p < mask.length; p++) if (background[p]) mask[p] = 0;
  return mask;
}

/** Magic wand: grow a region from one pixel, then remove it from or restore it to the mask. */
export function wandSelect(img: Rgba, width: number, height: number, mask: Mask, x: number, y: number, tolerance: number, mode: "remove" | "keep"): Mask {
  assertSize(img, width, height);
  const px = Math.floor(x), py = Math.floor(y);
  const next = new Uint8Array(mask);
  if (px < 0 || py < 0 || px >= width || py >= height) return next;
  const region = floodRegion(img, width, height, [py * width + px], tolerance);
  const value = mode === "keep" ? 255 : 0;
  for (let p = 0; p < next.length; p++) if (region[p]) next[p] = value;
  return next;
}

/** Paints a round brush stroke segment into the mask in place. */
export function paintStroke(mask: Mask, width: number, height: number, from: { x: number; y: number }, to: { x: number; y: number }, radius: number, keep: boolean): void {
  const r = Math.max(0.5, radius), value = keep ? 255 : 0;
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, r / 2)));
  for (let s = 0; s <= steps; s++) {
    const cx = from.x + (to.x - from.x) * (s / steps), cy = from.y + (to.y - from.y) * (s / steps);
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(width - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(height - 1, Math.ceil(cy + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) mask[y * width + x] = value;
    }
  }
}

export function invertMask(mask: Mask): Mask {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = 255 - mask[i];
  return out;
}

/** Soft edge: two separable box-blur passes (≈ Gaussian) of the given radius. */
export function featherMask(mask: Mask, width: number, height: number, radius: number): Mask {
  const r = Math.max(0, Math.min(64, Math.round(radius)));
  if (!r) return new Uint8Array(mask);
  const a = new Float32Array(mask), b = new Float32Array(mask.length);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[row + Math.min(width - 1, Math.max(0, x))];
      for (let x = 0; x < width; x++) {
        b[row + x] = sum / (2 * r + 1);
        sum += a[row + Math.min(width - 1, x + r + 1)] - a[row + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += b[Math.min(height - 1, Math.max(0, y)) * width + x];
      for (let y = 0; y < height; y++) {
        a[y * width + x] = sum / (2 * r + 1);
        sum += b[Math.min(height - 1, y + r + 1) * width + x] - b[Math.max(0, y - r) * width + x];
      }
    }
  }
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.max(0, Math.min(255, a[i])));
  return out;
}

/** Applies the mask as alpha without ever making an already transparent pixel opaque. */
export function applyMask(img: Rgba, mask: Mask): Rgba {
  if (img.length !== mask.length * 4) throw new RangeError("Mask does not match the image size.");
  const out = new Uint8ClampedArray(img);
  for (let p = 0; p < mask.length; p++) out[p * 4 + 3] = Math.round((img[p * 4 + 3] * mask[p]) / 255);
  return out;
}

/** Mean colour of fully-removed pixels (mask below `threshold`) — the real estimate
 * `decontaminateEdges` unmixes against when no caller-supplied colour is given. Returns null when
 * nothing was removed (nothing to decontaminate against). */
export function estimateRemovedBackgroundColor(img: Rgba, mask: Mask, threshold = 16): { r: number; g: number; b: number } | null {
  let r = 0, g = 0, b = 0, n = 0;
  for (let p = 0; p < mask.length; p++) {
    if (mask[p] > threshold) continue;
    const i = p * 4;
    r += img[i]; g += img[i + 1]; b += img[i + 2]; n++;
  }
  if (!n) return null;
  return { r: r / n, g: g / n, b: b / n };
}

/**
 * Background-colour decontamination ("defringing" / spill suppression): a cutout's own real
 * remaining problem AFTER masking, not covered by feathering or the mask itself. A feathered or
 * naturally soft (hair, fur, fine fabric) edge pixel is genuinely a blend of the kept subject and
 * the removed background — reducing only its alpha (what `applyMask` does) leaves that old
 * background colour physically mixed into the pixel's RGB, so compositing the cutout onto a NEW
 * background still shows a visible fringe of the OLD one. This unmixes the real linear blend
 * (`pixel = alpha*foreground + (1-alpha)*background`) to recover the foreground colour alone,
 * only on the genuinely semi-transparent edge band (`0 < mask < 255`) — fully kept and fully
 * removed pixels are returned unchanged, exactly as they already were.
 *
 * `backgroundColor` defaults to `estimateRemovedBackgroundColor`'s own real estimate (the mean
 * colour of what this exact mask actually removed) when not supplied — never a guessed constant.
 */
export function decontaminateEdges(img: Rgba, mask: Mask, width: number, height: number, backgroundColor?: { r: number; g: number; b: number }): Rgba {
  assertSize(img, width, height);
  const bg = backgroundColor ?? estimateRemovedBackgroundColor(img, mask);
  const out = new Uint8ClampedArray(img);
  if (!bg) return out; // nothing was removed by this mask — nothing to unmix against
  for (let p = 0; p < mask.length; p++) {
    const m = mask[p];
    if (m <= 0 || m >= 255) continue; // only the genuine semi-transparent edge band
    const alpha = m / 255;
    const i = p * 4;
    out[i] = Math.round((img[i] - (1 - alpha) * bg.r) / alpha);
    out[i + 1] = Math.round((img[i + 1] - (1 - alpha) * bg.g) / alpha);
    out[i + 2] = Math.round((img[i + 2] - (1 - alpha) * bg.b) / alpha);
  }
  return out;
}

/** Tight bounds of visible pixels (alpha above threshold), or null if nothing is kept. */
export function visibleBounds(img: Rgba, width: number, height: number, padding = 0, threshold = 8): Bounds | null {
  assertSize(img, width, height);
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (img[(y * width + x) * 4 + 3] > threshold) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return null;
  const pad = Math.max(0, Math.floor(padding));
  const x = Math.max(0, minX - pad), y = Math.max(0, minY - pad);
  return { x, y, width: Math.min(width - 1, maxX + pad) - x + 1, height: Math.min(height - 1, maxY + pad) - y + 1 };
}

export function cropRgba(img: Rgba, width: number, bounds: Bounds): Rgba {
  const out = new Uint8ClampedArray(bounds.width * bounds.height * 4);
  for (let y = 0; y < bounds.height; y++) {
    const start = ((bounds.y + y) * width + bounds.x) * 4;
    out.set(img.subarray(start, start + bounds.width * 4), y * bounds.width * 4);
  }
  return out;
}

/** Share of pixels kept (0–1). */
export function keptShare(mask: Mask): number {
  if (!mask.length) return 0;
  let kept = 0;
  for (let i = 0; i < mask.length; i++) kept += mask[i];
  return kept / (255 * mask.length);
}

/** Fits a source size inside a working limit without upscaling. */
export function workingSize(width: number, height: number, limit = 1600): { width: number; height: number; scale: number } {
  if (!(width > 0 && height > 0)) throw new RangeError("Image has no size.");
  const scale = Math.min(1, limit / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}
