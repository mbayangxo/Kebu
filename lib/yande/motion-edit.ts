import { z } from "zod";
import { defaultNativeMotion, nativeMotionSchema, type NativeMotion } from "@/lib/creative-core";

/**
 * Yandé conversational motion/animation edits — the next D32 slice, chosen deliberately after
 * Creative Director's board-creation workflow reached an honestly-scoped stopping point. Kebu
 * Code's `motion` is a genuinely different system from everything already wired through the
 * shared interface: not Builder's parallax/scroll-choreography (`lib/yande/parallax-edit.ts`),
 * not its click interaction (`lib/yande/interaction-action-edit.ts`), but the element's own
 * entrance/ambient animation — the real, already-shipped `nativeMotionSchema`
 * (`lib/creative-core/motion.ts`), read before writing anything here, mounted in the real
 * Builder inspector panel (`app/components/create/kcd/motion-controls.tsx`'s `KcdMotionControls`,
 * itself mounted in `primitive-panel.tsx` — the same real estate `KcdInteractionActionControls`
 * and `KcdParallaxControls` already use). Client-held document state, exactly like parallax and
 * interaction-action — no project/board row, no `authorize` needed.
 *
 * Bounded to `motion`'s own CORE fields this first slice — every field read, each decision
 * explicit:
 * - `preset` (8-value enum, entrance + ambient families), `trigger` (load/enter), `duration`
 *   (50-20000ms), `delay` (0-5000ms), `distance` (0-200px), `easing` (5-value enum), `enabled` —
 *   every one of these is a fully bounded enum or numeric range with NO cross-reference, no
 *   external id, no file or node-type dependency. Exactly parallax-edit.ts's risk class.
 * - `devices` (per-device `{tablet?, mobile?}` enablement overrides) left out this round — not
 *   evaluated as unsafe, simply not yet scoped; a bounded, low-risk natural next addition.
 * - `nativeInteractionSchema` (the same file's separate hover/focus effect — `lift`/`grow`/`dim`)
 *   is a DIFFERENT real feature with its own `setInteraction` op, not `motion`'s own `setMotion`
 *   op — left for a slice of its own rather than conflated into this one just because the two
 *   schemas happen to live in the same file and the same inspector `<details>`.
 *
 * **`kinetic`/`stagger` (word/letter-by-word kinetic typography — ledger D58's narrow, bounded
 * reading) now included, closing the real reason they were originally excluded**: the native
 * schema itself doesn't encode that `kinetic` is only meaningful on a text node — that constraint
 * lived only in `KcdMotionControls`'s own UI condition (`node.type === "text"`), not in
 * `nativeMotionSchema`, and Yandé's state here didn't carry the node's type, so a naive
 * merge+revalidate would have passed schema validation yet silently done nothing visible on a
 * non-text node — a correct-looking-but-inert result, not a caught error. Fixed the same way
 * `interaction-action-edit.ts` grounds `targetNodeId` against `availableTargets` (a check the
 * native schema itself cannot do, layered on top of it, never instead of it): `MotionEditState`
 * now carries the selected node's real `nodeType`, and `applyMotionEditPatch` rejects a
 * kinetic/stagger patch outright — `{ok:false}`, never a silent no-op — when `nodeType !== "text"`.
 *
 * This closes D58's own *narrow* interpretation for real: Yandé can now set the existing,
 * whole-element, UNIFORM `kinetic` (none/words/letters) and `stagger` (one ms value applied to
 * every word/letter alike) fields conversationally, exactly as the manual `KcdMotionControls` UI
 * already does. It deliberately does NOT close, and should not be read as closing, D58's deeper
 * reading: there is still no way — manual or Yandé — to address ONE specific letter/word index
 * within a text node's own content individually (e.g. "make only the third letter spin
 * differently", or a non-uniform per-character stagger curve). That would need a genuine new
 * document-model capability (a per-character/per-word property overlay kept in sync with edits
 * to the text content itself) before any Yandé capability shape could expose it — a real, bigger
 * design question, named here precisely rather than forced, per the same discipline D32's
 * `section-conversion.tsx` one-shot-shape gap was named rather than forced. See
 * `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` row D58 for the full record of what is and isn't closed.
 */
export const motionEditPatchSchema = z.object({
  preset: z.enum(["fade", "rise", "slide-left", "slide-right", "zoom", "spin", "float", "bob"]).optional(),
  trigger: z.enum(["load", "enter"]).optional(),
  duration: z.number().int().min(50).max(20000).optional(),
  delay: z.number().int().min(0).max(5000).optional(),
  distance: z.number().finite().min(0).max(200).optional(),
  easing: z.enum(["linear", "ease", "ease-in", "ease-out", "ease-in-out"]).optional(),
  enabled: z.boolean().optional(),
  /** Only accepted by applyMotionEditPatch when the element's real nodeType is "text" — see the
   * file-level comment above. */
  kinetic: z.enum(["none", "words", "letters"]).optional(),
  stagger: z.number().int().min(0).max(200).optional(),
});
export type MotionEditPatch = z.infer<typeof motionEditPatchSchema>;

/** The shared interface's `TState` for this capability: the element's own real current motion
 * settings, plus its real native node type — needed only to ground the kinetic/stagger fields
 * (see the file-level comment on why `nodeType` is required at all). */
export type MotionEditState = { motion: NativeMotion | undefined; nodeType: string };

export function buildMotionEditSystemPrompt(state: MotionEditState, instruction: string): string {
  const base = state.motion ?? { ...defaultNativeMotion, enabled: false };
  const isText = state.nodeType === "text";
  return [
    "You translate one plain-language instruction into a small, bounded entrance/ambient-animation patch for ONE already-selected element in a Kebu Builder page.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    "You may only set: preset (fade/rise/slide-left/slide-right/zoom — play once on entrance; or spin/float/bob — loop continuously, no end state), trigger (load/enter), duration (50-20000 milliseconds), delay (0-5000 milliseconds), distance (0-200 pixels — only meaningful for rise/slide-left/slide-right/float/bob), easing (linear/ease/ease-in/ease-out/ease-in-out), enabled (true/false)." +
      (isText ? " This element is a text element, so you may also set: kinetic (none/words/letters — whether the WHOLE text animates together, or word-by-word/letter-by-letter), stagger (0-200 milliseconds — the delay applied uniformly between each word or letter; only meaningful when kinetic is words or letters)." : " This element is NOT a text element, so kinetic typography and stagger do not apply here — never set those fields for this element."),
    "You cannot change per-device animation overrides, or the separate hover/focus interaction effect — if the instruction asks for one of those, leave those fields out rather than guessing a different one.",
    "Kinetic typography and stagger apply the SAME timing to every word or letter uniformly — you cannot make one specific letter or word behave differently from the others; if the instruction asks for that, return an empty patch rather than guessing.",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Current real settings: ${JSON.stringify({ preset: base.preset, trigger: base.trigger, duration: base.duration, delay: base.delay, distance: base.distance, easing: base.easing, enabled: base.enabled, ...(isText ? { kinetic: base.kinetic, stagger: base.stagger } : {}) })}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the element's current motion and re-validate it with the
 * exact schema the visual editor uses — never clamp, reject outright on an invalid result.
 * Mirrors lib/yande/parallax-edit.ts's applyParallaxEditPatch shape, plus one extra grounding
 * check (kinetic/stagger only on a real text node) the native schema itself cannot express —
 * the same layered-check pattern interaction-action-edit.ts uses for `targetNodeId`. */
export function applyMotionEditPatch(state: MotionEditState, patch: MotionEditPatch): { ok: true; motion: NativeMotion } | { ok: false; error: string } {
  if ((patch.kinetic !== undefined || patch.stagger !== undefined) && state.nodeType !== "text") {
    return { ok: false, error: "Kinetic typography and stagger only apply to text elements." };
  }
  const base = state.motion ?? defaultNativeMotion;
  const next: NativeMotion = {
    ...base,
    preset: patch.preset ?? base.preset,
    trigger: patch.trigger ?? base.trigger,
    duration: patch.duration ?? base.duration,
    delay: patch.delay ?? base.delay,
    distance: patch.distance ?? base.distance,
    easing: patch.easing ?? base.easing,
    enabled: patch.enabled ?? base.enabled,
    kinetic: patch.kinetic ?? base.kinetic,
    stagger: patch.stagger ?? base.stagger,
  };
  const parsed = nativeMotionSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "That change would be an invalid animation setting." };
  return { ok: true, motion: parsed.data };
}
