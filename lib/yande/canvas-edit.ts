import { z } from "zod";
import { canvasLayerSchema, type CanvasLayer } from "@/lib/studio/canvas-document";

/**
 * Yande conversational mutations — the first real slice. Translates one
 * plain-language instruction ("make this bigger and orange") into a
 * small, bounded patch for the one layer the person already has selected
 * in the Studio canvas editor. Deliberately narrow and safe:
 *
 * - Only text/typography/color/opacity/rotation can change — never
 *   position or size (x/y/width/height), so a misread instruction can
 *   never fling a layer off-canvas or shrink it to nothing.
 * - Every field is independently bounded by the exact same range the
 *   real canvasLayerSchema already enforces (lib/studio/canvas-document.ts),
 *   validated again here — a hallucinated out-of-range value is rejected,
 *   not clamped or silently accepted.
 * - The model is given the layer's own real current values and told to
 *   change only what the instruction actually asks for; returning an
 *   empty patch when it can't confidently help is the honest answer, not
 *   a forced guess.
 * - `applyCanvasEditPatch` merges the patch into the layer's own full real
 *   object and re-validates it with the exact same `canvasLayerSchema` the
 *   visual editor already enforces — the same safety discipline
 *   `lib/yande/parallax-edit.ts`'s `applyParallaxEditPatch` already has,
 *   closing a real asymmetry this file used to have (see
 *   docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1). The result is
 *   applied through the exact same getPage()/updatePage() commit path
 *   (lib/studio/canvas-document.ts's patchLayerInPage()) every other
 *   UI-driven edit already uses — no separate mutation path, no bypass of
 *   undo/save.
 */

export const canvasEditPatchSchema = z.object({
  text: z.string().max(500).optional(),
  fontSize: z.number().min(8).max(200).optional(),
  color: z.string().trim().max(40).optional(),
  fill: z.string().trim().max(40).optional(),
  opacity: z.number().min(0).max(1).optional(),
  rotation: z.number().min(-360).max(360).optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
});

export type CanvasEditPatch = z.infer<typeof canvasEditPatchSchema>;

export function buildCanvasEditSystemPrompt(layer: CanvasLayer, instruction: string): string {
  return [
    "You translate one plain-language editing instruction into a small, bounded property patch for ONE already-selected layer in a Kebu Studio design.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable. Never invent new text content unless the instruction explicitly asks to change the text itself (e.g. 'change the text to ...', not 'make it bold').",
    "You may only set these fields, each within its real range: text (any string), fontSize (8-200), color (a real CSS color name or hex code), fill (a real CSS color name or hex code), opacity (0-1), rotation in degrees (-360 to 360), textAlign (left/center/right). You cannot move, resize, duplicate, delete, or swap the image/video of this layer — if the instruction asks for one of those, return no fields at all rather than guessing a different one.",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Layer type: ${layer.type} ("${layer.name}")`,
    `Current real values: ${JSON.stringify({
      text: layer.text,
      fontSize: layer.fontSize,
      color: layer.color,
      fill: layer.fill,
      opacity: layer.opacity,
      rotation: layer.rotation,
      textAlign: layer.textAlign,
    })}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the layer's current full real object and re-validate it with
 * the exact schema the visual editor uses — never clamp, reject outright on an invalid result.
 * Mirrors lib/yande/parallax-edit.ts's applyParallaxEditPatch exactly, closing the real asymmetry
 * this file used to have (see docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1). */
export function applyCanvasEditPatch(current: CanvasLayer, patch: CanvasEditPatch): { ok: true; layer: CanvasLayer } | { ok: false; error: string } {
  const next: CanvasLayer = {
    ...current,
    text: patch.text ?? current.text,
    fontSize: patch.fontSize ?? current.fontSize,
    color: patch.color ?? current.color,
    fill: patch.fill ?? current.fill,
    opacity: patch.opacity ?? current.opacity,
    rotation: patch.rotation ?? current.rotation,
    textAlign: patch.textAlign ?? current.textAlign,
  };
  const parsed = canvasLayerSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "That change would be an invalid layer setting." };
  return { ok: true, layer: parsed.data };
}
