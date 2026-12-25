import { z } from "zod";
import { defaultNativeCursorTrack, nativeCursorTrackSchema, type NativeCursorTrack } from "@/lib/creative-core";

/**
 * Yande conversational cursor-tracking ("eyes") edits — the Builder analogue of
 * `lib/yande/parallax-edit.ts`, applying the exact same safety pattern to the Builder's native
 * cursorTrack capability instead of parallax:
 *
 * - Only a bounded subset of fields can change (enabled, the socket radius, strength, reach,
 *   reduced-motion fallback) — never the per-device override object, which stays a visual-
 *   editor-only control for this first slice, same as parallax's own device overrides.
 * - The model is given the element's own real current cursor-tracking settings and told to
 *   change only what the instruction actually asks for; an empty patch when it can't confidently
 *   help is the honest answer, not a forced guess.
 * - The merged result is validated again here with the exact same `nativeCursorTrackSchema` the
 *   visual editor and the `setCursorTrack` op already enforce — a hallucinated out-of-range value
 *   is rejected outright, never clamped or silently accepted.
 * - The caller applies the result through the exact same `setCursorTrack` op every other UI-
 *   driven cursor-tracking edit already uses (see app/components/create/kcd/
 *   cursor-track-controls.tsx) — no separate mutation path, no bypass of undo/save/versioning.
 */
export const cursorTrackEditPatchSchema = z.object({
  enabled: z.boolean().optional(),
  maxOffsetPx: z.number().min(1).max(60).optional(),
  strength: z.number().min(0).max(1).optional(),
  reachPx: z.number().min(10).max(4000).optional(),
  reducedMotion: z.enum(["disable", "static"]).optional(),
});

export type CursorTrackEditPatch = z.infer<typeof cursorTrackEditPatchSchema>;

export function buildCursorTrackEditSystemPrompt(current: NativeCursorTrack | undefined, instruction: string): string {
  const base = current ?? { ...defaultNativeCursorTrack, enabled: false };
  return [
    "You translate one plain-language instruction into a small, bounded cursor-tracking (\"eyes\" that follow the visitor's cursor) patch for ONE already-selected image or video element in a Kebu Builder page.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    "You may only set: enabled, maxOffsetPx (1-60, the socket radius it can shift within), strength (0-1, how strongly it tracks the cursor), reachPx (10-4000, how far away the cursor can be before the effect saturates), reducedMotion (disable/static).",
    "You cannot move, resize or reposition the element itself, and you cannot set per-device overrides — if the instruction asks for one of those, return no fields at all rather than guessing a different one.",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Current real settings: ${JSON.stringify({
      enabled: base.enabled, maxOffsetPx: base.maxOffsetPx, strength: base.strength, reachPx: base.reachPx, reducedMotion: base.reducedMotion,
    })}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the element's current cursor-tracking settings and
 * re-validate it with the exact schema the visual editor uses — never clamp, reject outright on
 * an invalid result. */
export function applyCursorTrackEditPatch(current: NativeCursorTrack | undefined, patch: CursorTrackEditPatch): { ok: true; track: NativeCursorTrack } | { ok: false; error: string } {
  const base = current ?? defaultNativeCursorTrack;
  const next: NativeCursorTrack = {
    ...base,
    enabled: patch.enabled ?? base.enabled,
    maxOffsetPx: patch.maxOffsetPx ?? base.maxOffsetPx,
    strength: patch.strength ?? base.strength,
    reachPx: patch.reachPx ?? base.reachPx,
    reducedMotion: patch.reducedMotion ?? base.reducedMotion,
  };
  const parsed = nativeCursorTrackSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "That change would be an invalid cursor-tracking setting." };
  return { ok: true, track: parsed.data };
}
