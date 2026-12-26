/**
 * Yandé conversational access to the Segmentation and Matting Engine (ledger D36) — the D32
 * "mandatory tool access" wiring for this capability, mirroring `parallax-edit.ts`'s established
 * pattern: a bounded patch schema, a system prompt stating the real current inputs, a merge-and-
 * re-validate step through the exact same schema the API route itself enforces.
 *
 * An HONEST, explicitly-stated boundary, not glossed over: Yandé can choose WHICH real
 * segmentation tool a described intent calls for (a portrait → MODNet; "cut out just the vase,
 * not the flowers behind it" at an already-known click point → SlimSAM's point mode; a described
 * complex single subject with no point given → BiRefNet's slower salient pass) — it CANNOT invent
 * a pixel coordinate from a text description alone. Locating "the vase" inside a photo the model
 * has never visually analysed needs real image-understanding/grounding, a separate, unbuilt
 * capability (no vision-capable call is configured in this environment regardless). When no
 * `candidatePoint` is supplied and the instruction clearly names one distinct object other than
 * the shot's main subject, this tool's own system prompt instructs the model to say so plainly
 * (`needsPoint: true`) rather than guess a coordinate — exactly the "an empty/honest answer
 * instead of a forced guess" rule the other Yandé edit tools already follow.
 */
import { z } from "zod";
import { yandeStructured } from "./gateway";

export const segmentModeSchema = z.enum(["portrait", "point", "salient"]);
export type SegmentMode = z.infer<typeof segmentModeSchema>;

export const segmentSelectionSchema = z.object({
  mode: segmentModeSchema.optional(),
  /** True when the instruction names a specific object the model cannot locate without a real
   * click point it wasn't given — the honest "can't do this yet" answer, not a guess. */
  needsPoint: z.boolean().optional(),
  reason: z.string().max(240).optional(),
});
export type SegmentSelection = z.infer<typeof segmentSelectionSchema>;

export function buildSegmentSelectSystemPrompt(opts: { instruction: string; hasCandidatePoint: boolean; mainSubjectIsPerson: boolean }): string {
  return [
    "You choose which ONE real automatic photo-segmentation tool best matches a plain-language instruction for a photo cutout. You do not look at the photo yourself — you only have the instruction and these two facts about it:",
    `- A candidate click point ${opts.hasCandidatePoint ? "WAS" : "was NOT"} already supplied by the customer or UI (a real pixel coordinate they clicked, never one you invent).`,
    `- The shot's main subject ${opts.mainSubjectIsPerson ? "is" : "is not"} a person.`,
    "",
    "Choose exactly one `mode`:",
    "- \"portrait\": the instruction is about removing the background behind a person (a headshot, a model, someone in the photo) and no other specific object is named.",
    "- \"point\": a candidate point WAS supplied, or the instruction clearly means \"the thing at this spot\" where a point is implied to already exist.",
    "- \"salient\": the instruction describes one specific non-person object/product/garment as the main subject, with no candidate point available, and no architecture/scene-with-no-single-subject is implied.",
    "",
    "If the instruction names a DIFFERENT, more specific object than the shot's own main subject (e.g. \"just the vase, not the flowers\", \"only her necklace\") and no candidate point was supplied, you cannot locate that specific object yourself — return `needsPoint: true` and no `mode`, with a short honest `reason`, rather than guessing which tool might work. Never invent a pixel coordinate.",
    `Instruction: "${opts.instruction}"`,
  ].join("\n");
}

/** Real Yandé call — mirrors parallax-edit.ts's own `yandeStructured` usage exactly. Throws the
 * same "Yande is not configured" error when no AI credential is present (unconditional, no
 * fallback, no mocked substitute — see gateway.ts's own guard). */
export async function selectSegmentationMode(opts: {
  userId: string | null;
  instruction: string;
  hasCandidatePoint: boolean;
  mainSubjectIsPerson: boolean;
}): Promise<SegmentSelection> {
  const systemPrompt = buildSegmentSelectSystemPrompt(opts);
  const { output } = await yandeStructured({
    feature: "segment_select",
    userId: opts.userId,
    systemPrompt,
    schema: segmentSelectionSchema,
    data: { instruction: opts.instruction, hasCandidatePoint: opts.hasCandidatePoint, mainSubjectIsPerson: opts.mainSubjectIsPerson },
    maxTokens: 150,
  });
  return output;
}
