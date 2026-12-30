import { z } from "zod";
import { formatRichRange, richTextValue, type RichMark, type RichRun } from "@/lib/creative-core";

/**
 * Yandé conversational rich-text FORMATTING (not editing) — a different real system from
 * everything already wired through the shared interface, read before writing anything here:
 * `lib/creative-core/rich-text.ts`'s real `richRunsSchema`/`formatRichRange`, mounted in the
 * real, production Builder inspector via `app/components/create/kcd/rich-text-controls.tsx`'s
 * `KcdRichTextControls` (confirmed mounted in `primitive-panel.tsx`, unlike
 * `KcdPageTransitionControls`, which this audit round found is mounted ONLY in a QA fixture —
 * `app/qa/builder-appearance/page-transition-fixture.tsx` — not yet wired into the real
 * production page-settings panel, by that component's own doc comment. That's a reachability
 * gap, the same kind of finding that correctly set cinematic sequences aside last round, not a
 * Yandé-access gap — recorded, not picked up here.
 *
 * `spatial` (`lib/creative-core/spatial.ts`) was read too and deliberately NOT picked up this
 * round: its core fields are absolute geometric placement (x/y/elementWidth/elementHeight/
 * rotation/scaleX/scaleY) — exactly the risk class this session has twice already drawn a firm
 * line around (`lib/yande/parallax-edit.ts`'s own prompt: "You cannot move, resize or reposition
 * the element itself"; 3D's `immersive-space-edit.ts` excluding `position`/`rotationY`/`size`
 * for the same "could float an object through a wall" reasoning). Extending that same boundary
 * to `spatial` rather than treating 2D as a special case.
 *
 * THIS capability's own real safety problem, solved deliberately: unlike every prior capability,
 * Yandé here is never asked to compute exact character offsets (LLMs are unreliable at that, and
 * a wrong offset could format the wrong word with no clear signal anything went wrong). Instead
 * it's given the element's real current text VERBATIM and proposes formatting by real SUBSTRING
 * MATCH — "bold the word 'free'" becomes `{match: "free", mark: "bold", value: true}` — and the
 * substring's real position is found deterministically here (`text.indexOf`), never computed by
 * the model. A `match` that doesn't appear verbatim in the real text is rejected outright (the
 * same hallucinated-reference discipline `interaction-action-edit.ts`'s `targetNodeId` and
 * `immersive-space-edit.ts`'s object ids already use), never silently formatting the nearest
 * guess. The text itself can never change through this capability — only `bold`/`italic`/
 * `underline` marks; `href` is deliberately excluded this slice (a link is a real destination
 * claim, the same class of thing TAAR's `reference`/`asset` licensing fields stay human-only
 * for — a natural next slice, not this one).
 *
 * Every actual mark application below runs through the real, already-shipped, already-tested
 * `formatRichRange` pure function unchanged — never a parallel reimplementation of its range-
 * splitting/compaction logic — so a result this capability returns is byte-for-byte what the
 * exact same function already produces for a human's own text-selection formatting click.
 */
export const richTextFormatOpSchema = z.object({
  match: z.string().trim().min(1).max(200),
  mark: z.enum(["bold", "italic", "underline"]),
  value: z.boolean(),
});
export const richTextEditPatchSchema = z.object({
  formats: z.array(richTextFormatOpSchema).max(5).optional(),
});
export type RichTextEditPatch = z.infer<typeof richTextEditPatchSchema>;

export interface RichTextEditState {
  text: string;
  runs?: RichRun[];
}

export function buildRichTextEditSystemPrompt(state: RichTextEditState, instruction: string): string {
  return [
    "You translate one plain-language instruction into a small, bounded set of text-FORMATTING operations for ONE already-selected text element in a Kebu Builder page.",
    "You cannot change the text itself in any way — only propose formatting for EXACT substrings that already appear in the real text below, copied character for character (never paraphrased, never with different spacing or punctuation).",
    "You may only set: formats — up to 5 operations, each {match: an exact verbatim substring of the real text below (1-200 characters), mark: bold/italic/underline, value: true to apply, false to remove}.",
    "You cannot set a link (href) — that stays a human-only action.",
    "If a word or phrase the instruction refers to doesn't appear verbatim in the real text, or you genuinely cannot tell what the instruction wants formatted, return an empty formats list rather than guessing the nearest match.",
    "",
    `The real current text, verbatim: ${JSON.stringify(state.text)}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Applies each real, found-by-exact-substring-match formatting operation through the exact
 * same `formatRichRange` pure function the visual editor's own format buttons already use —
 * never clamp, reject the WHOLE patch outright if any one operation names a substring that
 * doesn't exist verbatim in the real current text, or would otherwise be invalid. */
export function applyRichTextEditPatch(state: RichTextEditState, patch: RichTextEditPatch): { ok: true; runs: RichRun[] | undefined } | { ok: false; error: string } {
  const formats = patch.formats ?? [];
  if (formats.length === 0) return { ok: true, runs: state.runs };
  let runs: RichRun[] | undefined = state.runs;
  for (const { match, mark, value } of formats) {
    const start = state.text.indexOf(match);
    if (start === -1) {
      return { ok: false, error: `Yandé tried to format "${match.slice(0, 60)}", which doesn't appear in this element's real text.` };
    }
    try {
      runs = formatRichRange(state.text, runs, start, start + match.length, mark as RichMark, value);
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "That formatting change would be invalid." };
    }
  }
  // Defensive, not a second source of truth: formatRichRange's own final richRunsSchema.parse()
  // already guarantees this invariant — re-checking costs nothing and catches a future change to
  // that function's contract rather than trusting it silently forever.
  if (richTextValue(runs ?? []) !== state.text) {
    return { ok: false, error: "That formatting change would alter the real text, which this capability can never do." };
  }
  return { ok: true, runs };
}
