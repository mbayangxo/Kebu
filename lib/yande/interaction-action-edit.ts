import { z } from "zod";
import { interactionActionSchema, type InteractionAction } from "@/lib/creative-core";

/**
 * Yandé conversational edits for the Builder's native click-interaction-
 * action capability (lib/creative-core/interaction-action.ts) — the first
 * genuinely NEW capability wired through the shared Yandé creative-tool
 * interface (lib/yande/creative-tools.ts, ledger D32 / queue #15), proving
 * it generalizes beyond the two pre-existing capabilities (parallax,
 * canvas layer) it started with. Same safety pattern as both of those:
 *
 * - Only a bounded subset of fields can change (action, targetNodeId, url,
 *   newTab) — never the trigger (click-only for this first slice, same as
 *   the manual editor).
 * - The model is given the element's own real current click action AND the
 *   real list of elements it could target, so `targetNodeId` is grounded in
 *   actual page content rather than an invented id — an empty patch is the
 *   honest "can't confidently help" answer, same as every other capability.
 * - `applyInteractionActionEditPatch` merges the patch into the real
 *   current action and re-validates the WHOLE result with the exact same
 *   `interactionActionSchema` the manual editor and the `setInteractionAction`
 *   op already enforce — including its real cross-field constraint
 *   (open-url requires a safe `url`; scroll-to/toggle-visibility require a
 *   `targetNodeId`). Unlike parallax/canvas, this constraint genuinely CAN
 *   fail for a patch that individually looks valid (e.g. only "action" is
 *   set, switching to "open-url" with no `url` carried over) — this
 *   capability is the first real demonstration that the shared interface's
 *   required full-object revalidation step has teeth, not just redundant
 *   defense-in-depth.
 * - On top of the native schema, `targetNodeId` is also checked against the
 *   real `availableTargets` list — a value the native schema itself cannot
 *   check (it has no document context) but which a hallucinated id would
 *   otherwise silently reference a non-existent element.
 */
export const interactionActionEditPatchSchema = z.object({
  action: z.enum(["toggle-visibility", "scroll-to", "open-url"]).optional(),
  targetNodeId: z.string().max(100).optional(),
  url: z.string().max(500).optional(),
  newTab: z.boolean().optional(),
});
export type InteractionActionEditPatch = z.infer<typeof interactionActionEditPatchSchema>;

const DEFAULT_INTERACTION_ACTION: InteractionAction = { version: 1, trigger: "click", action: "scroll-to" };

export type InteractionActionTarget = { id: string; type: string };
/** The shared interface's `TState` for this capability: the element's own real current click
 * action, plus the real elements it could target — both are needed to build a grounded prompt
 * and to fully re-validate a proposed patch. */
export type InteractionActionEditState = { current: InteractionAction | undefined; availableTargets: InteractionActionTarget[] };

export function buildInteractionActionEditSystemPrompt(state: InteractionActionEditState, instruction: string): string {
  const current = state.current;
  return [
    "You translate one plain-language instruction into a small, bounded click-action patch for ONE already-selected element in a Kebu Builder page.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    "You may only set: action (scroll-to / toggle-visibility / open-url), targetNodeId (required for scroll-to and toggle-visibility — choose one of the real element ids listed below; never invent one), url (required for open-url — only a real https:// address, a site-relative path starting with /, or a #fragment), newTab (open-url only, boolean).",
    "If you genuinely cannot tell what the instruction wants changed, or no listed element is a plausible target, return an empty patch rather than guessing.",
    "",
    `Current real click action: ${JSON.stringify(current ? { action: current.action, targetNodeId: current.targetNodeId, url: current.url, newTab: current.newTab } : null)}`,
    `Real elements this click action could target: ${JSON.stringify(state.availableTargets)}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the element's current real click action and re-validate it
 * with the exact schema the visual editor already enforces, plus the one check that schema
 * cannot do on its own (that a chosen target actually exists) — never clamp, reject outright on
 * an invalid result. Mirrors lib/yande/parallax-edit.ts's applyParallaxEditPatch's shape. */
export function applyInteractionActionEditPatch(state: InteractionActionEditState, patch: InteractionActionEditPatch): { ok: true; action: InteractionAction } | { ok: false; error: string } {
  const base = state.current ?? DEFAULT_INTERACTION_ACTION;
  const next: InteractionAction = {
    version: 1,
    trigger: "click",
    action: patch.action ?? base.action,
    targetNodeId: patch.targetNodeId ?? base.targetNodeId,
    url: patch.url ?? base.url,
    newTab: patch.newTab ?? base.newTab,
  };
  const parsed = interactionActionSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "That change would be an invalid click action." };
  if (parsed.data.targetNodeId && !state.availableTargets.some(target => target.id === parsed.data.targetNodeId)) {
    return { ok: false, error: "That target element no longer exists on this page." };
  }
  return { ok: true, action: parsed.data };
}
