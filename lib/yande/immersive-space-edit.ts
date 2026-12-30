import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  parseImmersiveSpace,
  MATERIAL_KEYS,
  TIMES_OF_DAY,
  hex,
  aircraftLayout,
  roomLayout,
  type ImmersiveSpace,
  type MaterialKey,
} from "@/lib/create/immersive-space";
import { assertProjectEditorAccess } from "@/lib/create/project-access";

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

// .partial() on these REUSES the real native layout schemas' own exact bounds (rows 1-8,
// rowPitch 1-2.6, etc.) rather than a second hand-duplicated copy that could drift. `kind` is
// re-required (never left optional) so a patch always states which real layout it means —
// applyImmersiveSpaceEditPatch rejects outright if it doesn't match the space's CURRENT kind;
// switching aircraft<->room is a structural change (a completely different field set, no shared
// geometry) this capability does not attempt, same reasoning that excludes `shell`.
const aircraftLayoutPatchSchema = aircraftLayout.partial().extend({ kind: z.literal("aircraft") });
const roomLayoutPatchSchema = roomLayout.partial().extend({ kind: z.literal("room") });
const layoutPatchSchema = z.discriminatedUnion("kind", [aircraftLayoutPatchSchema, roomLayoutPatchSchema]);

// An existing object's own `material` (one of the 8 real keys) and/or `label` (a plain display
// string) — the one subset of a real spaceObjectSchema object that is purely cosmetic
// (re-skinning/re-labeling something already placed), never its position, rotation, size, type,
// drop physics, model data, animation, or count. `id` must reference a REAL existing object;
// applyImmersiveSpaceEditPatch rejects a hallucinated one, the same check interaction-action-edit
// already does for a hallucinated `targetNodeId`.
const objectEditSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,47}$/i),
  material: z.enum(MATERIAL_KEYS).optional(),
  label: z.string().max(80).optional(),
});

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
 * - First slice (mood/material): `time` (day/sunset/night), `lighting`
 *   (interior/daylight/sun direction+elevation/exposure — all already-bounded numeric ranges in
 *   the real schema), and per-material appearance (color/roughness/metalness/pattern) for the 8
 *   real material keys. "make it feel warmer", "switch to night and darken the floor".
 * - Second slice (layout + object re-skinning, this round): the CURRENT layout kind's own
 *   bounded fields only (seat rows/pitch/facing/windows/consoles/door for an aircraft; table
 *   rows/cols/chairs-per-table/pendants/windows/counter for a room) — never switching which
 *   kind the space uses, a structural change with a completely different field set this
 *   capability does not attempt. And an EXISTING object's own `material`/`label` only — never
 *   its position, rotation, size, type, drop physics, model data, animation or count. "add two
 *   more rows of seats", "make it face forward instead", "retexture the sofa as wood".
 * - Still never touched, any slice: `shell` (room dimensions — this capability edits what's IN
 *   the room, not the room's own size), adding/removing/repositioning objects, model-specific
 *   fields (modelUrl/scale/materialOverrides/hiddenParts/morphTargets/vertexEdits/animationClip/
 *   animationBlend), or camera/chapter `stops` (camera positions, hotspot references to
 *   objects). Those stay visual-editor-only, the same reasoning parallax-edit excludes a custom
 *   motion path and interaction-action-edit excludes a non-click trigger.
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
  layout: layoutPatchSchema.optional(),
  // Any subset of the space's real existing objects, by id — never a new object, never one
  // that doesn't already exist.
  objects: z.array(objectEditSchema).max(120).optional(),
});
export type ImmersiveSpaceEditPatch = z.infer<typeof immersiveSpaceEditPatchSchema>;

export function buildImmersiveSpaceEditSystemPrompt(state: ImmersiveSpace, instruction: string): string {
  const layoutFields =
    state.layout.kind === "aircraft"
      ? "rows (1-8), rowPitch (1-2.6), facing (aft/forward), windowsPerSide (0-12), consoles (true/false), door (true/false)"
      : "tableRows (0-6), tableCols (0-6), chairsPerTable (0-4), pendants (true/false), windowsOnBackWall (0-8), counter (true/false)";
  const realObjects = state.objects.map((o) => ({ id: o.id, type: o.type, material: o.material, label: o.label }));
  return [
    "You translate one plain-language instruction into a small, bounded patch for ONE already-built 3D space in a Kebu Builder page.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    `You may set: time (${TIMES_OF_DAY.join("/")}); lighting.interior (0-3), lighting.daylight (0-3), lighting.sunDirection (-180 to 180), lighting.sunElevation (5-85), lighting.exposure (0.3-2.5); materials.<key> for any of these real material keys: ${MATERIAL_KEYS.join(", ")} — each as color (hex like #a37b4f), roughness (0-1), metalness (0-1), pattern (none/quilted/grain/carpet/panel/terrazzo).`,
    `This space's layout is "${state.layout.kind}" — you may ALSO set layout.kind: "${state.layout.kind}" (always include this, unchanged, alongside whichever of ${layoutFields} the instruction asks for). You cannot switch to the other layout kind.`,
    `You may ALSO set objects: an array of {id, material?, label?} for any of this space's REAL existing objects — never invent an id, never add a new object: ${JSON.stringify(realObjects)}.`,
    "You cannot change the room's own shape or size, any object's position/rotation/size/type/animation, add or remove objects, or camera/chapter stops — if the instruction asks for one of those, return no fields at all rather than guessing a different one.",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Current real settings: ${JSON.stringify({ time: state.time, lighting: state.lighting, materials: state.materials, layout: state.layout })}`,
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
  // Hallucinated-reference checks the native schema itself has no way to perform (it carries no
  // notion of "the space's CURRENT layout kind" or "which object ids already exist") — the same
  // kind of check interaction-action-edit already does for a hallucinated targetNodeId.
  if (patch.layout && patch.layout.kind !== state.layout.kind) {
    return { ok: false, error: `This space's layout is "${state.layout.kind}" — it cannot be switched to "${patch.layout.kind}".` };
  }
  if (patch.objects) {
    const realIds = new Set(state.objects.map((o) => o.id));
    const missing = patch.objects.find((o) => !realIds.has(o.id));
    if (missing) return { ok: false, error: `Object "${missing.id}" does not exist in this space.` };
  }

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
    layout: patch.layout ? ({ ...state.layout, ...patch.layout } as ImmersiveSpace["layout"]) : state.layout,
    objects: patch.objects
      ? state.objects.map((object) => {
          const edit = patch.objects!.find((o) => o.id === object.id);
          return edit ? { ...object, material: edit.material ?? object.material, label: edit.label ?? object.label } : object;
        })
      : state.objects,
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
 * leak which case applies. `ctx.resourceId` is this capability's real project id — the shared
 * interface's `resourceId` is generic (a later capability, e.g. Creative Director's board, is
 * scoped by a different kind of id).
 */
export async function authorizeImmersiveSpaceEdit(ctx: {
  supabase: SupabaseClient;
  userId: string;
  resourceId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const access = await assertProjectEditorAccess(ctx.supabase, {
    userId: ctx.userId,
    projectId: ctx.resourceId,
    action: "immersive_space_edit_suggestion",
  });
  if (!access) return { ok: false, error: "Project not found — or you do not have access." };
  return { ok: true };
}
