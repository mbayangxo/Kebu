import { z } from "zod";
import { defaultNativeParallax, nativeParallaxSchema, type NativeParallax } from "@/lib/creative-core";

/**
 * Yande conversational parallax edits — the Builder analogue of
 * `lib/yande/canvas-edit.ts` (Studio's first conversational-mutation slice), applying the same
 * safety pattern to the Builder's native parallax capability instead of a Studio canvas layer:
 *
 * - Only a bounded subset of fields can change (speed, distance, axis, easing, pin, input,
 *   reduced-motion fallback) — never the custom motion-path keyframes, which stay a visual-
 *   editor-only control for this first slice, so a misread instruction can't scribble an
 *   arbitrary multi-point path onto an element.
 * - The model is given the element's own real current parallax settings and told to change only
 *   what the instruction actually asks for; an empty patch when it can't confidently help is the
 *   honest answer, not a forced guess.
 * - The merged result is validated again here with the exact same `nativeParallaxSchema` the
 *   visual editor and the `setParallax` op already enforce — a hallucinated out-of-range value is
 *   rejected outright, never clamped or silently accepted.
 * - The caller applies the result through the exact same `setParallax` op every other UI-driven
 *   parallax edit already uses (see app/components/create/kcd/parallax-controls.tsx) — no
 *   separate mutation path, no bypass of undo/save/versioning.
 */
export const parallaxEditPatchSchema = z.object({
  enabled: z.boolean().optional(),
  axis: z.enum(["x", "y", "both"]).optional(), // "path" stays a visual-editor-only choice for now
  xSpeed: z.number().min(-3).max(3).optional(),
  ySpeed: z.number().min(-3).max(3).optional(),
  xDistancePx: z.number().min(0).max(2000).optional(),
  yDistancePx: z.number().min(0).max(2000).optional(),
  easing: z.enum(["linear", "smooth", "in", "out", "hold", "in-out-quad"]).optional(),
  pinEnabled: z.boolean().optional(),
  pinStartOffsetPx: z.number().min(-2000).max(2000).optional(),
  pinDurationPx: z.number().min(100).max(20000).optional(),
  pinRelease: z.enum(["snap", "fade"]).optional(),
  scroll: z.boolean().optional(),
  mouseEnabled: z.boolean().optional(),
  mouseStrength: z.number().min(0).max(1).optional(),
  touchEnabled: z.boolean().optional(),
  touchStrength: z.number().min(0).max(1).optional(),
  reducedMotion: z.enum(["disable", "static", "fade"]).optional(),
});

export type ParallaxEditPatch = z.infer<typeof parallaxEditPatchSchema>;

export function buildParallaxEditSystemPrompt(current: NativeParallax | undefined, instruction: string): string {
  const base = current ?? { ...defaultNativeParallax, enabled: false };
  return [
    "You translate one plain-language instruction into a small, bounded parallax/scroll-choreography patch for ONE already-selected element in a Kebu Builder page.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    "You may only set: enabled, axis (x/y/both — never \"path\"; a custom multi-point motion path can only be drawn in the visual editor), xSpeed/ySpeed (-3 to 3, negative reverses direction), xDistancePx/yDistancePx (0-2000), easing (linear/smooth/in/out/hold/in-out-quad), pinEnabled, pinStartOffsetPx (-2000 to 2000), pinDurationPx (100-20000), pinRelease (snap/fade), scroll, mouseEnabled, mouseStrength (0-1), touchEnabled, touchStrength (0-1), reducedMotion (disable/static/fade).",
    "You cannot move, resize or reposition the element itself, and you cannot author a custom motion path — if the instruction asks for one of those, return no fields at all rather than guessing a different one.",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Current real settings: ${JSON.stringify({
      enabled: base.enabled, axis: base.axis, xSpeed: base.xSpeed, ySpeed: base.ySpeed,
      xDistancePx: base.xDistancePx, yDistancePx: base.yDistancePx, easing: base.easing,
      pin: base.pin, input: base.input, reducedMotion: base.reducedMotion,
    })}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the element's current parallax and re-validate it with the
 * exact schema the visual editor uses — never clamp, reject outright on an invalid result. */
export function applyParallaxEditPatch(current: NativeParallax | undefined, patch: ParallaxEditPatch): { ok: true; parallax: NativeParallax } | { ok: false; error: string } {
  const base = current ?? defaultNativeParallax;
  const next: NativeParallax = {
    ...base,
    enabled: patch.enabled ?? base.enabled,
    axis: patch.axis ?? base.axis,
    xSpeed: patch.xSpeed ?? base.xSpeed,
    ySpeed: patch.ySpeed ?? base.ySpeed,
    xDistancePx: patch.xDistancePx ?? base.xDistancePx,
    yDistancePx: patch.yDistancePx ?? base.yDistancePx,
    easing: patch.easing ?? base.easing,
    pin: {
      enabled: patch.pinEnabled ?? base.pin.enabled,
      startOffsetPx: patch.pinStartOffsetPx ?? base.pin.startOffsetPx,
      durationPx: patch.pinDurationPx ?? base.pin.durationPx,
      release: patch.pinRelease ?? base.pin.release,
    },
    input: {
      scroll: patch.scroll ?? base.input.scroll,
      mouse: { enabled: patch.mouseEnabled ?? base.input.mouse.enabled, strength: patch.mouseStrength ?? base.input.mouse.strength },
      touch: { enabled: patch.touchEnabled ?? base.input.touch.enabled, strength: patch.touchStrength ?? base.input.touch.strength },
    },
    reducedMotion: patch.reducedMotion ?? base.reducedMotion,
  };
  const parsed = nativeParallaxSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "That change would be an invalid parallax setting." };
  return { ok: true, parallax: parsed.data };
}
