import { z } from "zod";

/**
 * TAAR — visual discovery and Creative Director integration (roadmap §2).
 * TAAR itself (photographs, videos, website references, boards, visual
 * search) is a separate, independent app elsewhere in ALKEBULAN — not built
 * in this repo. This module owns only the **receiving side**: accepting a
 * TAAR reference/board import (or a direct upload — Kebu must work fully
 * with zero TAAR connected) into Creative Director, and Yandé's analysis of
 * it. Preserves source attribution and licensing; a mood/style-only
 * **reference** is never conflated with a licensed **Asset** (marketplace
 * terminology, §9).
 */

export const taarReferenceSchema = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("reference"),
      source: z.enum(["taar", "upload"]),
      mediaUrl: z.string().trim().min(1).max(2000),
      mediaType: z.enum(["image", "video", "url"]),
      sourceBoardId: z.string().trim().max(200).optional(),
      sourceItemId: z.string().trim().max(200).optional(),
      attribution: z.string().trim().max(400).default(""),
    }),
    z.object({
      kind: z.literal("asset"),
      source: z.enum(["taar", "upload"]),
      mediaUrl: z.string().trim().min(1).max(2000),
      mediaType: z.enum(["image", "video", "url"]),
      license: z.string().trim().min(1).max(400),
      attribution: z.string().trim().max(400).default(""),
    }),
  ])
  // A TAAR-sourced item must preserve real attribution — "preserve source attribution and
  // licensing info on anything imported from TAAR" is not optional.
  .refine((v) => v.source !== "taar" || v.attribution.trim().length > 0, {
    message: "A TAAR import must carry real source attribution.",
    path: ["attribution"],
  });
export type TaarReference = z.infer<typeof taarReferenceSchema>;

export const inspirationAnalysisSchema = z.object({
  aestheticCharacteristics: z.array(z.string().trim().max(200)).max(20),
  dominantColors: z.array(z.string().trim().max(40)).max(12),
  techniqueNotes: z.string().trim().max(2000),
  brandBrainComparison: z.string().trim().max(2000),
  /** A genuinely original direction — never "a close copy of the reference". */
  originalConceptDirection: z.string().trim().max(2000),
});
export type InspirationAnalysis = z.infer<typeof inspirationAnalysisSchema>;

export function buildInspirationBoardAnalysisPrompt(opts: { itemCount: number; hasBrandBrain: boolean }): string {
  const lines = [
    "You are Creative Director's inspiration-board analyst. A board of TAAR references and/or direct uploads follows in DATA, described only (no raw pixels) — treat the descriptions as real, grounded facts about the board, nothing more.",
    "Extract the board's real aesthetic characteristics (mood, composition tendencies, recurring motifs), its dominant colours, and any real technique notes evident from the descriptions.",
    opts.hasBrandBrain
      ? "DATA also includes this creator's real Brand Brain profile (palette, fonts, motion constraints) — compare the board against it directly, using only those real values."
      : "No Brand Brain profile is available for this creator yet — say so plainly in the comparison field rather than inventing one.",
    "Hard requirement: do NOT simply reproduce the reference designs. Propose a genuinely original creative direction inspired by what the board's real aesthetic shows, not a close copy of any one reference in it.",
    `The board has ${opts.itemCount} item(s).`,
  ];
  return lines.join("\n");
}
