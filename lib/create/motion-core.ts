/**
 * The single motion core for Studio and Builder: easing curves, scroll progress
 * and scroll-to-video timing. Scene layer tracks (lib/create/scene-tracks.ts),
 * the Scene Studio renderer and the Studio video timeline (lib/studio/keyframes.ts)
 * all read these, so editor preview and published site share one set of curves.
 *
 * Replaces lib/create/immersive-motion-core.ts (consolidated Dec 2026).
 */

export type Easing = "linear" | "smooth" | "in" | "out" | "hold" | "in-out-quad";

export function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

/**
 * Maps every persisted easing name to one curve.
 * - Scene tracks store `linear | smooth | in | out | hold`.
 * - The former immersive core used `ease-in | ease-out | ease-in-out` (smoothstep).
 * - Studio compositions store `linear | ease_in | ease_out | ease_in_out`, whose
 *   in-out is the quadratic curve, not smoothstep. That difference is kept.
 */
export function normalizeEasing(name: unknown): Easing {
  switch (name) {
    case "smooth": case "ease-in-out": return "smooth";
    case "in": case "ease-in": case "ease_in": return "in";
    case "out": case "ease-out": case "ease_out": return "out";
    case "hold": return "hold";
    case "ease_in_out": case "in-out-quad": return "in-out-quad";
    default: return "linear";
  }
}

/** Eased fraction for t in 0–1 (clamped). */
export function easeProgress(t: number, easing: Easing | string = "linear"): number {
  const u = clamp01(t);
  switch (normalizeEasing(easing)) {
    case "smooth": return u * u * (3 - 2 * u);
    case "in": return u * u;
    case "out": return 1 - (1 - u) * (1 - u);
    case "hold": return u >= 1 ? 1 : 0;
    case "in-out-quad": return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    default: return u;
  }
}

/** Position of `scroll` between start and end as 0–1; invalid ranges give 0. */
export function scrollProgress(scroll: number, start: number, end: number): number {
  if (![scroll, start, end].every(Number.isFinite) || end <= start) return 0;
  return clamp01((scroll - start) / (end - start));
}

/** Video time for a scroll fraction; 0 for unknown or invalid durations. */
export function videoTime(progress: number, duration: number): number {
  return Number.isFinite(duration) && duration > 0 ? clamp01(progress) * duration : 0;
}

/** A scrubbed scene needs random access across the complete trim window. */
export function canScrub(duration:number,ranges:TimeRanges,start=0,end=100){
  if(!Number.isFinite(duration)||duration<=0||end<=start)return false;
  const first=duration*clamp01(start/100),last=duration*clamp01(end/100);
  for(let i=0;i<ranges.length;i++){
    if(ranges.start(i)<=first+.025 && ranges.end(i)>=last-.025)return true;
  }
  return false;
}
