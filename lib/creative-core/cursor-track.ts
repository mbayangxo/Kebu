/**
 * Native cursor-following "eyes" / generalized cursor tracking for a selected image region
 * (section C: "Cursor-following eyes using segmented photographs or video assets. Generalized
 * cursor tracking for selected image regions."). Acceptance test H1 — "a portrait website with
 * stationary photography, cursor-following eyes and vertically animated buildings" — is the
 * concrete demonstration this capability closes.
 *
 * Deliberately NOT the same math as `parallax.ts`'s mouse input: parallax computes one
 * viewport-relative pointer offset and applies it identically to every mouse-reactive element
 * on the page (the same nudge, wherever the element sits) — correct for "the whole page drifts
 * with the cursor," wrong for "this pupil looks at the cursor," which needs the vector from
 * THIS element's own on-screen center to the cursor, normalized and clamped to a small socket
 * radius so the tracked region visibly looks toward the pointer without ever drifting outside
 * its own eye socket. Available only on `image` and `video` (a segmented photo/video region),
 * not section/group/text — eyes are a visual-region concept, not a generic layout one.
 *
 * Same opaque-field + reserved-key (`_cursorTrack`) convention `motion.ts`/`parallax.ts`
 * established, applied via the CSS `translate` property (never `transform`) so it composes
 * with an element's own authored rotate/scale instead of fighting over the same property —
 * exactly `parallax.ts`'s own composition discipline, reused rather than reinvented.
 */
import { z } from "zod";
import type { Device, KcdNode } from "./model";

const enabledOverride = z.strictObject({ enabled: z.boolean().optional() });

export const nativeCursorTrackSchema = z.strictObject({
  version: z.literal(1),
  enabled: z.boolean(),
  /** How far the tracked region may shift from its resting position, in px — the socket radius. */
  maxOffsetPx: z.number().finite().min(1).max(60),
  /** 0 = ignores the cursor entirely; 1 = reaches maxOffsetPx as soon as the cursor is a little away. */
  strength: z.number().min(0).max(1),
  /** px distance from this element's own center at which tracking saturates to maxOffsetPx — a
   * small reach reads as "alert, snappy eyes"; a large one as "slow, subtle drift." */
  reachPx: z.number().finite().min(10).max(4000),
  /** The accessible fallback when the visitor prefers reduced motion — never a silent no-op. */
  reducedMotion: z.enum(["disable", "static"]),
  /** Per-breakpoint enable override; a key absent on a device inherits the base value. */
  devices: z.strictObject({ tablet: enabledOverride.optional(), mobile: enabledOverride.optional() }).optional(),
});

export type NativeCursorTrack = z.infer<typeof nativeCursorTrackSchema>;

export const defaultNativeCursorTrack: NativeCursorTrack = {
  version: 1,
  enabled: true,
  maxOffsetPx: 10,
  strength: 0.8,
  reachPx: 400,
  reducedMotion: "static",
};

export function nativeCursorTrackEnabled(track: NativeCursorTrack, device: Device): boolean {
  if (device === "desktop") return track.enabled;
  return track.devices?.[device]?.enabled ?? track.enabled;
}

export interface CursorTrackOffset {
  x: number;
  y: number;
}

/**
 * Pure: given this element's own on-screen center and the cursor's current page position,
 * returns the px offset to translate it by. `reach` normalizes distance-from-center to 0–1
 * (clamped) before scaling to `maxOffsetPx`, so a cursor right next to the element gives a
 * small nudge and a cursor far away saturates at the full socket radius — not an instant jump.
 */
export function cursorTrackOffsetAt(
  track: NativeCursorTrack,
  centerX: number,
  centerY: number,
  cursorX: number,
  cursorY: number,
): CursorTrackOffset {
  const dx = cursorX - centerX;
  const dy = cursorY - centerY;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.0001) return { x: 0, y: 0 };
  const reach = Math.max(0, Math.min(1, dist / track.reachPx)) * track.strength;
  const magnitude = reach * track.maxOffsetPx;
  const x = (dx / dist) * magnitude;
  const y = (dy / dist) * magnitude;
  // Normalize -0 the same way parallax.ts does, for byte-identical snapshot/test output.
  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}

export function validateNativeCursorTrack(node: KcdNode): { ok: true } | { ok: false; error: string } {
  if (node.cursorTrack === undefined) return { ok: true };
  if (node.type !== "image" && node.type !== "video") {
    return { ok: false, error: "Cursor tracking is only available on image and video elements." };
  }
  const parsed = nativeCursorTrackSchema.safeParse(node.cursorTrack);
  if (!parsed.success) return { ok: false, error: "Invalid cursor tracking: choose supported cursor-tracking settings." };
  return { ok: true };
}
