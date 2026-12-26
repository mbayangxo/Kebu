import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  parseImmersiveSpace,
  MATERIAL_KEYS,
  TIMES_OF_DAY,
  hex,
  type ImmersiveSpace,
  type MaterialKey,
} from "@/lib/create/immersive-space";

const materialPatchSchema = z.object({
  color: hex.optional(),
  roughness: z.number().min(0).max(1).optional(),
  metalness: z.number().min(0).max(1).optional(),
  pattern: z.enum(["none", "quilted", "grain", "carpet", "panel", "terrazzo"]).optional(),
});

// A plain object keyed by the 8 real, known material keys — not z.record(z.enum(...), ...),
// which in this Zod version both requires every enum key present at runtime AND infers a
// fully-required Record<Key, Value> type, neither of which fits a genuinely partial patch.
// Built from the real exported MATERIAL_KEYS constant rather than a second hardcoded list, so
// the two can never drift apart.
const materialsPatchShape = Object.fromEntries(
  MATERIAL_KEYS.map((key) => [key, materialPatchSchema.optional()]),
) as Record<MaterialKey, z.ZodOptional<typeof materialPatchSchema>>;
import { assertProjectEditorAccess } from "@/lib/create/project-access";

/**
 * Yandé conversational edits for the Builder's native 3D immersive-space capability
 * (lib/create/immersive-space.ts) — closing the single largest, cleanest gap the D32 audit
 * found (docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §4): "Zero Yandé access across every
 * dimension except manual availability and persistence." Not blocked on any unmerged branch —
 * `immersive-space.ts` and its real `ImmersiveSpaceInspector` are already present and reachable
 * on this branch (confirmed by this same session's own D33 acceptance work, which selected a
 * real 3D gallery layout through the ordinary Builder UI).
 *
 * Same safety pattern as every other capability on this interface, plus one this is the first
 * to genuinely need: a project-scoped authorize() check (see below).
 *
 * - Only a small, bounded, high-value subset of the real schema can change: `time`
 *   (day/sunset/night), `lighting` (interior/daylight/sun direction+elevation/exposure — all
 *   already-bounded numeric ranges in the real schema), and per-material appearance
 *   (color/roughness/metalness/pattern) for the 8 real material keys. This is deliberately the
 *   "mood and material palette" layer of a request like "make it feel warmer" or "switch to
 *   night and darken the floor" — never `shell` (room dimensions), `layout` (seat/table
 *   structure), `objects` (3D positions, keyframed animation, camera-pose stops) or `stills`.
 *   Those stay visual-editor-only for this first slice, the same reasoning parallax-edit
 *   excludes a custom motion path and interaction-action-edit excludes a non-click trigger.
 * - `applyImmersiveSpaceEditPatch` merges the patch into the real current space and
 *   re-validates the WHOLE result with the exact same `immersiveSpaceSchema` the visual editor
 *   and native persistence already enforce — reject outright, never clamp, an invalid merge.
 * - Unlike every other capability wired through this interface so far, a space's real state is
 *   NOT client-held: it is one specific project's one specific section row
 *   (`project_sections.props.space`), read and written back server-side by its own API route.
 *   That is exactly the condition the shared interface's `authorize` extension point was named
 *   for and left untested until a capability that actually needed it existed — this is that
 *   capability. `authorizeImmersiveSpaceEdit` below delegates to the same real,
 *   already-battle-tested `assertProjectEditorAccess` every other project-scoped Builder route
 *   uses (app/api/projects/[id]/sections/route.ts among them) — not a new, parallel permission
 *   mechanism, the same one.
 */
export const immersiveSpaceEditPatchSchema = z.object({
  time: z.enum(TIMES_OF_DAY).optional(),
  lighting: z
    .object({
      interior: z.number().min(0).max(3).optional(),
      daylight: z.number().min(0).max(3).optional(),
      sunDirection: z.number().min(-180).max(180).optional(),
      sunElevation: z.number().min(5).max(85).optional(),
      exposure: z.number().min(0.3).max(2.5).optional(),
    })
    .optional(),
  // A patch may name any subset of the 8 real material keys — unlike the native
  // immersiveSpaceSchema's own `materials` field, which (correctly, for a complete saved
  // space) requires all 8.
  materials: z.object(materialsPatchShape).optional(),
});
export type ImmersiveSpaceEditPatch = z.infer<typeof immersiveSpaceEditPatchSchema>;

export function buildImmersiveSpaceEditSystemPrompt(state: ImmersiveSpace, instruction: string): string {
  return [
    "You translate one plain-language instruction into a small, bounded mood/material patch for ONE already-built 3D space in a Kebu Builder page.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    `You may only set: time (${TIMES_OF_DAY.join("/")}), lighting.interior (0-3), lighting.daylight (0-3), lighting.sunDirection (-180 to 180), lighting.sunElevation (5-85), lighting.exposure (0.3-2.5), and materials.<key> for any of these real material keys: ${MATERIAL_KEYS.join(", ")} — each as color (hex like #a37b4f), roughness (0-1), metalness (0-1), pattern (none/quilted/grain/carpet/panel/terrazzo).`,
    "You cannot change the room's shape or size, its seat/table layout, any 3D object's position or animation, or camera/chapter stops — if the instruction asks for one of those, return no fields at all rather than guessing a different one.",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Current real settings: ${JSON.stringify({ time: state.time, lighting: state.lighting, materials: state.materials })}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the space's current real settings and re-validate the
 * WHOLE result with the exact schema native persistence already enforces — never clamp, reject
 * outright on an invalid result. Mirrors every other capability's applyXEditPatch shape. */
export function applyImmersiveSpaceEditPatch(
  state: ImmersiveSpace,
  patch: ImmersiveSpaceEditPatch,
): { ok: true; space: ImmersiveSpace } | { ok: false; error: string } {
  const next: ImmersiveSpace = {
    ...state,
    time: patch.time ?? state.time,
    lighting: { ...state.lighting, ...(patch.lighting ?? {}) },
    materials: patch.materials
      ? Object.fromEntries(
          Object.entries(state.materials).map(([key, material]) => [
            key,
            patch.materials?.[key as keyof typeof patch.materials] ? { ...material, ...patch.materials[key as keyof typeof patch.materials] } : material,
          ]),
        ) as ImmersiveSpace["materials"]
      : state.materials,
  };
  // The generic section-save boundary (lib/create/website-schema.ts) only validates a gallery
  // section's `space` field as `z.unknown()` — real structural validation for 3D space content
  // happens client-side in the visual editor before it ever calls the section PATCH route.
  // This Yandé-edit route is the first SERVER-SIDE strict validator for this content, so it
  // uses the same full real validator (parseImmersiveSpace — schema plus its cross-field
  // invariants: unique object ids, drop-height bounds, hotspot references, interactivity
  // lint), not a narrower bare-schema check that would let a structurally-broken merge through
  // silently.
  const parsed = parseImmersiveSpace(next);
  if (!parsed.ok) return { ok: false, error: "That change would be an invalid 3D space setting." };
  return { ok: true, space: parsed.space };
}

/**
 * The real project-scoped authorization check this capability needs and the shared interface's
 * `authorize` extension point was built for. Delegates to the same `assertProjectEditorAccess`
 * every other project-scoped Builder route already uses — not a new, parallel permission
 * mechanism. Returns the same honest, non-leaking message the Builder's own project-load path
 * already uses for "not found or not yours", rather than a distinct wording that would itself
 * leak which case applies.
 */
export async function authorizeImmersiveSpaceEdit(ctx: {
  supabase: SupabaseClient;
  userId: string;
  projectId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await assertProjectEditorAccess(ctx.supabase, {
    userId: ctx.userId,
    projectId: ctx.projectId,
    action: "immersive_space_edit_suggestion",
  });
  if (!access) return { ok: false, error: "Project not found — or you do not have access." };
  return { ok: true };
}
