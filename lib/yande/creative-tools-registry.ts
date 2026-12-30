import "server-only";
import { timelinePatch, suggestFrames, type TimelineState } from "./timeline-edit";
import type { NativeParallax } from "@/lib/creative-core";
import type { CanvasLayer } from "@/lib/studio/canvas-document";
import type { ImmersiveSpace } from "@/lib/create/immersive-space";
import type { CreativeDirectorBoard } from "@/lib/studio/creative-director";
import { registerYandeCreativeTool, type YandeCreativeEditResult } from "./creative-tools";
import { parallaxEditPatchSchema, buildParallaxEditSystemPrompt, applyParallaxEditPatch } from "./parallax-edit";
import { motionEditPatchSchema, buildMotionEditSystemPrompt, applyMotionEditPatch, type MotionEditState } from "./motion-edit";
import { richTextEditPatchSchema, buildRichTextEditSystemPrompt, applyRichTextEditPatch, type RichTextEditState } from "./rich-text-edit";
import { presetSelectPatchSchema, buildPresetSelectSystemPrompt, applyPresetSelectPatch, type PresetSelectState } from "./creative-preset-select";
import { brandBrainSelectPatchSchema, buildBrandBrainSelectSystemPrompt, applyBrandBrainSelectPatch, type BrandBrainSelectState } from "./brand-brain-select";
import type { ExperienceDna } from "@/lib/create/experience-dna";
import { experienceDnaEditPatchSchema, buildExperienceDnaEditSystemPrompt, applyExperienceDnaEditPatch } from "./experience-dna-edit";
import { canvasEditPatchSchema, buildCanvasEditSystemPrompt, applyCanvasEditPatch } from "./canvas-edit";
import { interactionActionEditPatchSchema, buildInteractionActionEditSystemPrompt, applyInteractionActionEditPatch, type InteractionActionEditState } from "./interaction-action-edit";
import {
  immersiveSpaceEditPatchSchema,
  buildImmersiveSpaceEditSystemPrompt,
  applyImmersiveSpaceEditPatch,
  authorizeImmersiveSpaceEdit,
} from "./immersive-space-edit";
import {
  creativeDirectorConceptPatchSchema,
  buildCreativeDirectorConceptSystemPrompt,
  applyCreativeDirectorConceptPatch,
  creativeDirectorAnnotationPatchSchema,
  buildCreativeDirectorAnnotationSystemPrompt,
  applyCreativeDirectorAnnotationPatch,
  authorizeCreativeDirectorBoardEdit,
} from "./creative-director-board-edit";

/**
 * Registers this slice's two real, already-shipped Yandé creative tools
 * with the shared interface (lib/yande/creative-tools.ts) — reusing their
 * existing schemas, prompt builders and merge/revalidate functions
 * unchanged, never re-implementing them. Importing this module (once,
 * from each capability's own API route) is what makes a capability show
 * up in `listYandeCreativeTools()`'s real inventory.
 *
 * Each capability's own `applyXEditPatch` already returns `{ok, <its own
 * field name>}` rather than the shared interface's generic `{ok, state}` —
 * a thin adapter here maps one onto the other, so neither capability's
 * own, already-tested function needs to change shape just to fit this
 * registry.
 */
registerYandeCreativeTool<NativeParallax | undefined, typeof parallaxEditPatchSchema>({
  capability: "parallax",
  patchSchema: parallaxEditPatchSchema,
  buildPrompt: buildParallaxEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<NativeParallax | undefined> => {
    const result = applyParallaxEditPatch(state, patch);
    return result.ok ? { ok: true, state: result.parallax } : result;
  },
});

// "canvas" (not "canvas_layer" or "canvas_edit") so that, once
// suggestYandeCreativeEdit appends its own "_edit_suggestion" suffix, the
// recorded AI-usage feature tag stays byte-for-byte "canvas_edit_suggestion"
// — exactly what this route already recorded before this refactor. A real
// off-by-one found by this file's own test: "canvas_edit" would have
// produced "canvas_edit_edit_suggestion" (the suffix already starts with
// "_edit"), a silent rename this test caught instead of letting ship.
registerYandeCreativeTool<CanvasLayer, typeof canvasEditPatchSchema>({
  capability: "canvas",
  patchSchema: canvasEditPatchSchema,
  buildPrompt: buildCanvasEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<CanvasLayer> => {
    const result = applyCanvasEditPatch(state, patch);
    return result.ok ? { ok: true, state: result.layer } : result;
  },
});

// The first genuinely NEW capability wired through the shared interface —
// proving it generalizes beyond the two that already existed and already
// worked (docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §12).
registerYandeCreativeTool<InteractionActionEditState, typeof interactionActionEditPatchSchema>({
  capability: "interaction_action",
  patchSchema: interactionActionEditPatchSchema,
  buildPrompt: buildInteractionActionEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<InteractionActionEditState> => {
    const result = applyInteractionActionEditPatch(state, patch);
    return result.ok ? { ok: true, state: { ...state, current: result.action } } : result;
  },
});

// Closes the D32 audit's single largest confirmed gap: 3D had zero Yandé access across every
// dimension except manual availability and persistence. The first capability wired through
// this interface whose real state is a specific project's row (not client-held) — the first to
// genuinely need, and use, `authorize`.
registerYandeCreativeTool<ImmersiveSpace, typeof immersiveSpaceEditPatchSchema>({
  capability: "immersive_space",
  patchSchema: immersiveSpaceEditPatchSchema,
  buildPrompt: buildImmersiveSpaceEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<ImmersiveSpace> => {
    const result = applyImmersiveSpaceEditPatch(state, patch);
    return result.ok ? { ok: true, state: result.space } : result;
  },
  authorize: authorizeImmersiveSpaceEdit,
});

registerYandeCreativeTool<TimelineState, typeof timelinePatch>({
  capability: "timeline",
  patchSchema: timelinePatch,
  maxTokens: 1400,
  buildPrompt: () => "Suggest 1-16 keyframes for the selected Studio clip. Use clip-local milliseconds from 0 to base.durationMs. Include a starting frame for movement. Existing frames (first 64 shown) remain unless replaced at the same property and time. Never duplicate a property and time. Use x/y in pixels ±4000, rotation in degrees ±360, scale 0.05–8, volume 0–2, opacity 0–1. Easing applies to the incoming segment.",
  applyPatch: suggestFrames,
});

// The first CREATION-shaped capability on this interface (every prior one patches an existing
// bounded value; this one appends a new item to a real list) — closing the gap D45 itself named
// still open: "no AI-driven board creation yet, only human CRUD + a read-only analyze call".
// The second capability to genuinely need `authorize`, after 3D — a board is a real,
// workspace-scoped row, not client-held.
registerYandeCreativeTool<CreativeDirectorBoard, typeof creativeDirectorConceptPatchSchema>({
  capability: "creative_director_concept",
  patchSchema: creativeDirectorConceptPatchSchema,
  buildPrompt: buildCreativeDirectorConceptSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<CreativeDirectorBoard> => {
    const result = applyCreativeDirectorConceptPatch(state, patch);
    return result.ok ? { ok: true, state: result.board } : result;
  },
  authorize: authorizeCreativeDirectorBoardEdit,
});

// Second item kind on the same board, same authorize — the hallucinated-`targetItemId`
// rejection guard flagged above as the prerequisite for exposing `annotation` at all.
registerYandeCreativeTool<CreativeDirectorBoard, typeof creativeDirectorAnnotationPatchSchema>({
  capability: "creative_director_annotation",
  patchSchema: creativeDirectorAnnotationPatchSchema,
  buildPrompt: buildCreativeDirectorAnnotationSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<CreativeDirectorBoard> => {
    const result = applyCreativeDirectorAnnotationPatch(state, patch);
    return result.ok ? { ok: true, state: result.board } : result;
  },
  authorize: authorizeCreativeDirectorBoardEdit,
});

// Broadening to a different D32 system at zero Yandé access (Creative Director's own
// board-creation workflow reached an honestly-scoped stopping point first). Kebu Code's native
// entrance/ambient animation — client-held document state, same risk class as parallax, no
// authorize needed. State widened (ledger D58) from the bare `NativeMotion | undefined` to also
// carry the element's real `nodeType`, so kinetic/stagger can be safely grounded — see
// motion-edit.ts's own file-level comment for why.
registerYandeCreativeTool<MotionEditState, typeof motionEditPatchSchema>({
  capability: "motion",
  patchSchema: motionEditPatchSchema,
  buildPrompt: buildMotionEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<MotionEditState> => {
    const result = applyMotionEditPatch(state, patch);
    return result.ok ? { ok: true, state: { ...state, motion: result.motion } } : result;
  },
});

// Kebu Code's native rich-text FORMATTING — a third, zero-authorize, client-held-state Builder
// capability, same risk class as parallax/motion, but a genuinely new patch SHAPE (substring-
// found range operations, not a single-object field merge) because text content, unlike every
// prior capability's settings object, can never be allowed to drift from what's really there.
registerYandeCreativeTool<RichTextEditState, typeof richTextEditPatchSchema>({
  capability: "rich_text",
  patchSchema: richTextEditPatchSchema,
  buildPrompt: buildRichTextEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<RichTextEditState> => {
    const result = applyRichTextEditPatch(state, patch);
    return result.ok ? { ok: true, state: { text: state.text, runs: result.runs } } : result;
  },
});

// A third capability SHAPE: selection from a real list, not a value patch or an appended
// creation. Yandé never authors a preset's own effect values — only which real, already-saved
// one to apply.
registerYandeCreativeTool<PresetSelectState, typeof presetSelectPatchSchema>({
  capability: "preset_apply",
  patchSchema: presetSelectPatchSchema,
  buildPrompt: buildPresetSelectSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<PresetSelectState> => applyPresetSelectPatch(state, patch),
});

// A second instance of the same selection shape as preset_apply, reinforcing it as a stable
// pattern. Excludes brand-brain's own project-level "attach to site" binding — human-only.
registerYandeCreativeTool<BrandBrainSelectState, typeof brandBrainSelectPatchSchema>({
  capability: "brand_brain_apply",
  patchSchema: brandBrainSelectPatchSchema,
  buildPrompt: buildBrandBrainSelectSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<BrandBrainSelectState> => applyBrandBrainSelectPatch(state, patch),
});

// Experience DNA's real architecture is draft-then-explicit-save (see lib/yande/
// experience-dna-edit.ts's own doc comment) — this capability only ever proposes a patch to the
// in-memory draft, through the exact same change() path a manual edit already uses. No new
// authorize hook or persisting route: the existing "Save site direction" button, completely
// unchanged, is the one real write path, with its own real authorization and concurrency intact.
registerYandeCreativeTool<ExperienceDna, typeof experienceDnaEditPatchSchema>({
  capability: "experience_dna",
  patchSchema: experienceDnaEditPatchSchema,
  buildPrompt: buildExperienceDnaEditSystemPrompt,
  applyPatch: (state, patch): YandeCreativeEditResult<ExperienceDna> => {
    const result = applyExperienceDnaEditPatch(state, patch);
    return result.ok ? { ok: true, state: result.dna } : result;
  },
});
