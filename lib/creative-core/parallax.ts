/**
 * Native, per-element scroll/mouse/touch parallax + pinning — the single parallax engine for
 * Builder (and, through the same `motion-core` easing, Studio). Every eligible native primitive
 * (section, group, text, image, video) can carry one of these on `KcdNode.parallax`, independent
 * of its siblings: enabling it on one element never moves another.
 *
 * Deliberately reuses `lib/create/motion-core`'s `Easing`/`easeProgress`/`scrollProgress` — the
 * "single motion core for Studio and Builder" — instead of a second easing vocabulary, and the
 * same opaque-field + reserved-key (`_parallax`) convention `motion.ts` already established so
 * this is additive, not a parallel engine.
 */
import { z } from "zod";
import type { Device, KcdNode } from "./model";

/** Mirrors `lib/create/motion-core`'s `Easing` union — kept in sync deliberately (creative-core
 * cannot import from `lib/create`; see tests/creative-core/import-boundary.test.ts). */
export const parallaxEasing = z.enum(["linear", "smooth", "in", "out", "hold", "in-out-quad"]);

const axisOverride = z.strictObject({
  enabled: z.boolean().optional(),
  xSpeed: z.number().finite().min(-3).max(3).optional(),
  ySpeed: z.number().finite().min(-3).max(3).optional(),
  xDistancePx: z.number().finite().min(0).max(2000).optional(),
  yDistancePx: z.number().finite().min(0).max(2000).optional(),
});

const parallaxPathPoint = z.strictObject({
  /** Position within this element's own pinned/visible travel window, 0–1. */
  progress: z.number().min(0).max(1),
  /** Percent of the configured x/y distance budget, signed (negative = opposite direction). */
  x: z.number().min(-100).max(100),
  y: z.number().min(-100).max(100),
});

const pinSchema = z.strictObject({
  enabled: z.boolean(),
  /** Scroll px offset from the moment the element's top reaches the pin line (negative = pin earlier). */
  startOffsetPx: z.number().finite().min(-2000).max(2000),
  /** How much scroll distance (px) the pin holds for before releasing. */
  durationPx: z.number().finite().min(100).max(20000),
  /** "snap": the element jumps back into flow; "fade": it cross-fades out as it releases. */
  release: z.enum(["snap", "fade"]),
});

const inputSchema = z.strictObject({
  scroll: z.boolean(),
  mouse: z.strictObject({ enabled: z.boolean(), strength: z.number().min(0).max(1) }),
  touch: z.strictObject({ enabled: z.boolean(), strength: z.number().min(0).max(1) }),
});

export const nativeParallaxSchema = z.strictObject({
  version: z.literal(1),
  enabled: z.boolean(),
  /** "path" ignores xSpeed/ySpeed and follows `path` instead — everything else (distance caps,
   * easing, pin, input) still applies. */
  axis: z.enum(["x", "y", "both", "path"]),
  /** Scroll-driven factor; sign is direction (negative reverses it), independent per axis. */
  xSpeed: z.number().finite().min(-3).max(3),
  ySpeed: z.number().finite().min(-3).max(3),
  /** Caps on travel in each axis, independent of speed (distance and speed are separate dials). */
  xDistancePx: z.number().finite().min(0).max(2000),
  yDistancePx: z.number().finite().min(0).max(2000),
  /** Diagonal / custom motion path as percent-of-distance keyframes; only used when axis === "path". */
  path: z.array(parallaxPathPoint).max(12).optional(),
  easing: parallaxEasing,
  pin: pinSchema,
  input: inputSchema,
  /** The accessible fallback when the visitor prefers reduced motion — never a silent no-op. */
  reducedMotion: z.enum(["disable", "static", "fade"]),
  /** Per-breakpoint overrides; a key absent on a device inherits the base value (D4 convention). */
  devices: z.strictObject({ tablet: axisOverride.optional(), mobile: axisOverride.optional() }).optional(),
});

export type NativeParallax = z.infer<typeof nativeParallaxSchema>;
export type ParallaxPathPoint = z.infer<typeof parallaxPathPoint>;
export type ParallaxPin = z.infer<typeof pinSchema>;

export const defaultNativeParallax: NativeParallax = {
  version: 1,
  enabled: true,
  axis: "y",
  xSpeed: 0,
  ySpeed: 0.3,
  xDistancePx: 200,
  yDistancePx: 200,
  easing: "linear",
  pin: { enabled: false, startOffsetPx: 0, durationPx: 800, release: "snap" },
  input: { scroll: true, mouse: { enabled: false, strength: 0.3 }, touch: { enabled: false, strength: 0.3 } },
  reducedMotion: "static",
};

export function nativeParallaxEnabled(parallax: NativeParallax, device: Device): boolean {
  if (device === "desktop") return parallax.enabled;
  return parallax.devices?.[device]?.enabled ?? parallax.enabled;
}

/** Effective per-device config: base values with that device's overridden keys replaced. */
export function resolveParallaxForDevice(parallax: NativeParallax, device: Device): NativeParallax {
  if (device === "desktop") return parallax;
  const override = parallax.devices?.[device];
  if (!override) return parallax;
  return {
    ...parallax,
    enabled: override.enabled ?? parallax.enabled,
    xSpeed: override.xSpeed ?? parallax.xSpeed,
    ySpeed: override.ySpeed ?? parallax.ySpeed,
    xDistancePx: override.xDistancePx ?? parallax.xDistancePx,
    yDistancePx: override.yDistancePx ?? parallax.yDistancePx,
  };
}

/** Clamp a raw signed travel value to its configured distance budget. */
function clampTravel(value: number, distancePx: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(-distancePx, Math.min(distancePx, value));
  return clamped === 0 ? 0 : clamped; // normalize -0
}

export interface ParallaxOffset {
  x: number;
  y: number;
}

/**
 * The element's x/y offset (px) at a given 0–1 progress through its own travel window
 * (scroll progress through its pin/viewport window, or the mouse/touch progress for those
 * inputs — the caller picks which progress to combine and at what weight). Pure: no DOM.
 */
export function parallaxOffsetAt(parallax: NativeParallax, progress: number, easeFn: (t: number, easing: string) => number): ParallaxOffset {
  const t = easeFn(Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0, parallax.easing);
  if (parallax.axis === "path" && parallax.path?.length) {
    const pts = [...parallax.path].sort((a, b) => a.progress - b.progress);
    const first = pts[0]!, last = pts[pts.length - 1]!;
    let a = first, b = last;
    if (t <= first.progress) { a = first; b = first; }
    else if (t >= last.progress) { a = last; b = last; }
    else {
      for (let i = 1; i < pts.length; i++) {
        if (t <= pts[i]!.progress) { a = pts[i - 1]!; b = pts[i]!; break; }
      }
    }
    const span = b.progress - a.progress;
    const local = span > 0 ? (t - a.progress) / span : 0;
    const xPct = a.x + (b.x - a.x) * local;
    const yPct = a.y + (b.y - a.y) * local;
    return { x: clampTravel((xPct / 100) * parallax.xDistancePx, parallax.xDistancePx), y: clampTravel((yPct / 100) * parallax.yDistancePx, parallax.yDistancePx) };
  }
  const xOn = parallax.axis === "x" || parallax.axis === "both";
  const yOn = parallax.axis === "y" || parallax.axis === "both";
  const x = xOn ? clampTravel(t * parallax.xSpeed * parallax.xDistancePx, parallax.xDistancePx) : 0;
  const y = yOn ? clampTravel(t * parallax.ySpeed * parallax.yDistancePx, parallax.yDistancePx) : 0;
  return { x, y };
}

export function validateNativeParallax(node: KcdNode): { ok: true } | { ok: false; error: string } {
  if (node.parallax === undefined) return { ok: true };
  const parsed = nativeParallaxSchema.safeParse(node.parallax);
  if (!parsed.success) return { ok: false, error: "Invalid parallax: choose supported parallax settings." };
  return { ok: true };
}
