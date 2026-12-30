import { z } from "zod";

/**
 * Yandé conversational preset SELECTION — a third distinct capability SHAPE on this interface,
 * read before designing: every prior capability either patches a bounded VALUE (parallax/motion/
 * canvas/interaction_action) or CREATES a new bounded item (Creative Director's `concept`/
 * `annotation`). This one does neither — `lib/creative-core/creative-preset.ts`'s real save/apply
 * mechanism (mounted in the real production inspector via
 * `app/components/create/kcd/creative-preset-controls.tsx`'s `KcdCreativePresetControls`) lets a
 * person SELECT one of their own real saved presets to apply to the selected element. Yandé's job
 * here is purely to pick WHICH one, from the real list — never to author, edit or delete a preset,
 * and never to invent the motion/interaction/parallax values a preset actually applies (those stay
 * exactly what the person saved, via the real, unchanged `applyCreativePresetOps`).
 *
 * Deliberately simple and low-risk: this is the first thing read while auditing the three
 * remaining real, zero-Yandé-access Kebu Code systems this round (`brand-brain-controls.tsx`,
 * `creative-preset-controls.tsx`, `experience-dna-controls.tsx`) and the only one picked up —
 * the other two carry real project-scoped optimistic-concurrency and cross-resource state
 * (a saved Brand Brain binding; a full project-level planning brief with ordered reference/page
 * lists) that each deserve their own dedicated audit-and-design round, not to be rushed through
 * here. Flagged, not built, this round.
 *
 * The hallucinated-reference discipline already proven for ids (3D's object ids, interaction-
 * action's `targetNodeId`) extends cleanly here: a `presetId` Yandé proposes that isn't among the
 * real list it was actually given is rejected outright, never applied as "the nearest guess."
 * Client-held, stateless — this capability never touches the server's preset STORAGE (that stays
 * the existing `/api/create/presets` GET/POST, untouched); the client already holds its own real
 * presets list from that route and sends only {id, name, sourceType} here, never full payloads.
 */
export interface PresetSummary {
  id: string;
  name: string;
  sourceType: string;
}
export interface PresetSelectState {
  presets: PresetSummary[];
  chosenId: string | null;
}

export const presetSelectPatchSchema = z.object({
  presetId: z.string().trim().min(1).max(100).optional(),
});
export type PresetSelectPatch = z.infer<typeof presetSelectPatchSchema>;

export function buildPresetSelectSystemPrompt(state: PresetSelectState, instruction: string): string {
  return [
    "You translate one plain-language instruction into the choice of ONE already-saved reusable effect preset to apply to an already-selected element in a Kebu Builder page.",
    "You may only set: presetId — the EXACT id of one of the real saved presets listed below. Never invent an id, never pick one not listed.",
    "If no listed preset confidently matches the instruction, or you genuinely cannot tell which one is meant, return an empty object (no presetId) rather than guessing.",
    "",
    `This person's real saved presets: ${JSON.stringify(state.presets)}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Validates the proposed presetId against the REAL list it was given — the hallucinated-
 * reference rejection every prior id-based capability already uses — and records the choice.
 * Never resolves or applies the preset itself; the caller does that through the exact same
 * `applyCreativePresetOps` a manual selection already uses. */
export function applyPresetSelectPatch(state: PresetSelectState, patch: PresetSelectPatch): { ok: true; state: PresetSelectState } | { ok: false; error: string } {
  if (!patch.presetId) return { ok: true, state };
  if (!state.presets.some((preset) => preset.id === patch.presetId)) {
    return { ok: false, error: "Yandé tried to apply a preset that isn't among your real saved presets." };
  }
  return { ok: true, state: { ...state, chosenId: patch.presetId } };
}
