import "server-only";
import type { NativeParallax } from "@/lib/creative-core";
import { registerYandeCreativeTool } from "./creative-tools";
import { parallaxEditPatchSchema, buildParallaxEditSystemPrompt } from "./parallax-edit";
import { canvasEditPatchSchema, buildCanvasEditSystemPrompt, type CanvasEditableLayer } from "./canvas-edit";

/**
 * Registers this slice's two real, already-shipped Yandé creative tools
 * with the shared interface (lib/yande/creative-tools.ts) — reusing their
 * existing schemas and prompt builders unchanged, never re-implementing
 * them. Importing this module (once, from each capability's own API
 * route) is what makes a capability show up in
 * `listYandeCreativeTools()`'s real inventory.
 */
registerYandeCreativeTool<NativeParallax | undefined, typeof parallaxEditPatchSchema>({
  capability: "parallax",
  patchSchema: parallaxEditPatchSchema,
  buildPrompt: buildParallaxEditSystemPrompt,
});

// "canvas_edit" (not "canvas_layer") so the recorded AI-usage feature tag
// stays byte-for-byte "canvas_edit_suggestion", exactly what this route
// already recorded before this refactor — a deliberate choice to avoid a
// silent rename in usage accounting, not an accident.
registerYandeCreativeTool<CanvasEditableLayer, typeof canvasEditPatchSchema>({
  capability: "canvas_edit",
  patchSchema: canvasEditPatchSchema,
  buildPrompt: buildCanvasEditSystemPrompt,
});
