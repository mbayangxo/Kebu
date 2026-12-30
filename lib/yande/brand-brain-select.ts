import { z } from "zod";

/**
 * Yandé conversational Brand Brain profile SELECTION — a second instance of the same selection
 * shape `preset_apply` (`lib/yande/creative-preset-select.ts`) already proved, reinforcing it as
 * a stable, reusable pattern rather than a one-off: Yandé's only job is to pick WHICH of a
 * person's own real saved Brand Brain profiles to apply — never to author, edit, or guess the
 * actual brand colors/motion a profile contains (those stay exactly what the person saved via
 * Brand Brain itself), and never the `palette`/`motion` toggles, which stay exactly what the
 * person's own checkboxes already control in `KcdBrandBrainControls`.
 *
 * Read before designing: `app/components/create/kcd/brand-brain-controls.tsx`'s real
 * `KcdBrandBrainControls` has TWO real actions — "Attach profile to site" (a project-level
 * identity binding, with its own real optimistic concurrency via `expectedRevision`) and "Apply
 * to selected subtree" (the real `brandBrainApplication` pure function, applied through the
 * normal transaction pipeline, with its own real freshness re-check against the live server
 * before committing). Only the second is in scope here — the same "exclude the project/site-
 * level structural action, keep the element-level content action" boundary this session has
 * already drawn for 3D's camera `stops`, Creative Director's structural item kinds, and
 * Experience DNA's page create/remove: attaching a profile to the whole site is a bigger,
 * site-identity decision than applying one element's colors, and stays entirely human-only,
 * untouched by this capability.
 *
 * Stateless, client-held, zero server-storage touch — the same shape as `preset_apply`: the
 * capability never reads or writes the real Brand Brain storage, only validates a proposed id
 * against the exact summary list ({id, name}, never a full profile payload) the client already
 * sent. The hallucinated-reference discipline already proven for ids extends cleanly here too.
 */
export interface BrandBrainProfileSummary {
  id: string;
  name: string;
}
export interface BrandBrainSelectState {
  profiles: BrandBrainProfileSummary[];
  chosenId: string | null;
}

export const brandBrainSelectPatchSchema = z.object({
  profileId: z.string().trim().min(1).max(100).optional(),
});
export type BrandBrainSelectPatch = z.infer<typeof brandBrainSelectPatchSchema>;

export function buildBrandBrainSelectSystemPrompt(state: BrandBrainSelectState, instruction: string): string {
  return [
    "You translate one plain-language instruction into the choice of ONE already-saved Brand Brain profile to apply to an already-selected element's subtree in a Kebu Builder page.",
    "You may only set: profileId — the EXACT id of one of the real saved profiles listed below. Never invent an id, never pick one not listed.",
    "If no listed profile confidently matches the instruction, or you genuinely cannot tell which one is meant, return an empty object (no profileId) rather than guessing.",
    "",
    `This person's real saved Brand Brain profiles: ${JSON.stringify(state.profiles)}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Validates the proposed profileId against the REAL list it was given — the hallucinated-
 * reference rejection every prior id-based capability already uses — and records the choice.
 * Never resolves or applies the profile itself; the caller does that through the exact same
 * `brandBrainApplication`/`apply()` path a manual selection already uses. */
export function applyBrandBrainSelectPatch(state: BrandBrainSelectState, patch: BrandBrainSelectPatch): { ok: true; state: BrandBrainSelectState } | { ok: false; error: string } {
  if (!patch.profileId) return { ok: true, state };
  if (!state.profiles.some((profile) => profile.id === patch.profileId)) {
    return { ok: false, error: "Yandé tried to apply a profile that isn't among your real saved Brand Brain profiles." };
  }
  return { ok: true, state: { ...state, chosenId: patch.profileId } };
}
