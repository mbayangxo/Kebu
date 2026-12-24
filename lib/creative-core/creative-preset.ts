import { z } from "zod";
import { nativeInteractionSchema, nativeMotionSchema } from "./motion";
import { nativeParallaxSchema } from "./parallax";
import type { KcdNode } from "./model";
import type { Op } from "./ops";

/**
 * Reusable custom effects / animation presets (item 12) — the underlying save/apply mechanism in
 * Builder's document model, reusing the real, already-tested `setMotion`/`setInteraction`/
 * `setParallax` ops rather than inventing a new "applyPreset" op or a parallel apply path: saving
 * a preset just reads a node's own real fields, and applying one just produces the exact same ops
 * every manual inspector edit already produces, so undo/save/versioning are never bypassed.
 *
 * Deliberately narrow for this first slice, same discipline as `lib/yande/canvas-edit.ts`:
 * captures only the three capabilities this session's own work already made fully native and
 * reusable across all five primitives (motion, interaction, parallax) — not every property of
 * the source element (never position/size/content, so applying a preset to an unrelated element
 * can never move, resize or overwrite its content). A marketplace/listing layer (discovery,
 * categorisation, cross-project storage) is explicitly a separate concern this module does not
 * decide; it defines the payload shape and the pure extract/apply functions a storage layer can
 * be built around.
 */
export const creativePresetPayloadSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().trim().min(1).max(80),
  /** The node type this was captured from, for the UI's own "works best on..." hint — applying
   * to a different eligible type is still allowed; the capability system already gates it. */
  sourceType: z.string(),
  motion: z.unknown().optional(),
  interaction: z.unknown().optional(),
  parallax: z.unknown().optional(),
}).refine((p) => p.motion !== undefined || p.interaction !== undefined || p.parallax !== undefined, {
  message: "A preset needs at least one saved effect (motion, interaction or parallax).",
});

export type CreativePresetPayload = z.infer<typeof creativePresetPayloadSchema>;

/** The native primitives presets can be captured from or applied to — the same five
 * `motion`/`interaction`/`parallax` already support (kept in sync deliberately; creative-core
 * cannot import from the registry's capability list without a cycle risk here). */
const ELIGIBLE_TYPES: ReadonlySet<string> = new Set(["section", "group", "text", "image", "video"]);

export function isPresetEligible(type: string): boolean {
  return ELIGIBLE_TYPES.has(type);
}

/** Capture the selected node's own current motion/interaction/parallax as a named, reusable
 * preset. Only ever reads real, already-validated node fields — never invents or guesses one. */
export function extractCreativePreset(node: KcdNode, name: string): { ok: true; preset: CreativePresetPayload } | { ok: false; error: string } {
  if (!isPresetEligible(node.type)) return { ok: false, error: `"${node.type}" elements cannot be saved as a preset.` };
  const trimmed = name.trim();
  if (!trimmed) return { ok: false, error: "Name this preset before saving it." };
  if (node.motion === undefined && node.interaction === undefined && node.parallax === undefined) {
    return { ok: false, error: "This element has no motion, interaction or parallax set — nothing to save yet." };
  }
  // Re-validate with the real schemas (never trust the node's stored shape blindly, even though
  // it should already be valid — the same defense-in-depth this session's other work keeps).
  if (node.motion !== undefined && !nativeMotionSchema.safeParse(node.motion).success) return { ok: false, error: "This element's saved motion is invalid; fix it before saving a preset." };
  if (node.interaction !== undefined && !nativeInteractionSchema.safeParse(node.interaction).success) return { ok: false, error: "This element's saved interaction is invalid; fix it before saving a preset." };
  if (node.parallax !== undefined && !nativeParallaxSchema.safeParse(node.parallax).success) return { ok: false, error: "This element's saved parallax is invalid; fix it before saving a preset." };
  const preset: CreativePresetPayload = {
    version: 1,
    name: trimmed,
    sourceType: node.type,
    ...(node.motion !== undefined ? { motion: node.motion } : {}),
    ...(node.interaction !== undefined ? { interaction: node.interaction } : {}),
    ...(node.parallax !== undefined ? { parallax: node.parallax } : {}),
  };
  return { ok: true, preset };
}

/**
 * The exact ops that apply a saved preset to a (possibly different) target node — only the
 * fields the preset actually captured; a motion-only preset never touches the target's existing
 * interaction or parallax. The caller submits these through the normal transaction pipeline, so
 * they are undo-able, versioned and validated exactly like a manual inspector edit.
 */
export function applyCreativePresetOps(target: KcdNode, preset: CreativePresetPayload): { ok: true; ops: Op[] } | { ok: false; error: string } {
  const parsed = creativePresetPayloadSchema.safeParse(preset);
  if (!parsed.success) return { ok: false, error: "This preset is invalid and cannot be applied." };
  if (parsed.data.motion !== undefined && !nativeMotionSchema.safeParse(parsed.data.motion).success) return { ok: false, error: "This preset is invalid and cannot be applied." };
  if (parsed.data.interaction !== undefined && !nativeInteractionSchema.safeParse(parsed.data.interaction).success) return { ok: false, error: "This preset is invalid and cannot be applied." };
  if (parsed.data.parallax !== undefined && !nativeParallaxSchema.safeParse(parsed.data.parallax).success) return { ok: false, error: "This preset is invalid and cannot be applied." };
  if (!isPresetEligible(target.type)) return { ok: false, error: `Presets cannot be applied to "${target.type}" elements.` };
  const ops: Op[] = [];
  if (parsed.data.motion !== undefined) ops.push({ op: "setMotion", id: target.id, value: parsed.data.motion });
  if (parsed.data.interaction !== undefined) ops.push({ op: "setInteraction", id: target.id, value: parsed.data.interaction });
  if (parsed.data.parallax !== undefined) ops.push({ op: "setParallax", id: target.id, value: parsed.data.parallax });
  if (!ops.length) return { ok: false, error: "This preset has nothing to apply." };
  return { ok: true, ops };
}
