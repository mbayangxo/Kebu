import { describe, expect, it } from "vitest";
import { buildInspirationBoardAnalysisPrompt, taarReferenceSchema } from "@/lib/studio/taar-import";
import { appendBoardItem, boardDraftSchema, countByKind, type CreativeDirectorBoard } from "@/lib/studio/creative-director";

describe("TAAR receiving side — reference vs Asset, source attribution", () => {
  it("a direct upload needs no attribution (it's the creator's own media)", () => {
    const parsed = taarReferenceSchema.safeParse({ kind: "reference", source: "upload", mediaUrl: "/x.jpg", mediaType: "image" });
    expect(parsed.success).toBe(true);
  });

  it("a TAAR-sourced reference must carry real attribution — never silently dropped", () => {
    const missing = taarReferenceSchema.safeParse({ kind: "reference", source: "taar", mediaUrl: "https://taar.example/x.jpg", mediaType: "image" });
    expect(missing.success).toBe(false);
    const withAttribution = taarReferenceSchema.safeParse({ kind: "reference", source: "taar", mediaUrl: "https://taar.example/x.jpg", mediaType: "image", attribution: "Board 'Harbour moods', pinned by @director" });
    expect(withAttribution.success).toBe(true);
  });

  it("a licensed Asset requires real licensing info, distinct from a mood-only reference", () => {
    const noLicense = taarReferenceSchema.safeParse({ kind: "asset", source: "upload", mediaUrl: "/x.jpg", mediaType: "image", license: "" });
    expect(noLicense.success).toBe(false);
    const licensed = taarReferenceSchema.safeParse({ kind: "asset", source: "upload", mediaUrl: "/x.jpg", mediaType: "image", license: "CC-BY-4.0, photographer credited" });
    expect(licensed.success).toBe(true);
  });

  it("the analysis prompt carries the hard 'do not simply reproduce' requirement and names whether a real Brand Brain exists", () => {
    const withBrand = buildInspirationBoardAnalysisPrompt({ itemCount: 5, hasBrandBrain: true });
    expect(withBrand).toMatch(/do NOT simply reproduce/);
    expect(withBrand).toMatch(/real Brand Brain profile/);
    const withoutBrand = buildInspirationBoardAnalysisPrompt({ itemCount: 5, hasBrandBrain: false });
    expect(withoutBrand).toMatch(/No Brand Brain profile is available/);
  });
});

describe("Creative Director board — items, append, counts", () => {
  const board: CreativeDirectorBoard = { id: "b1", ownerId: "o1", businessId: null, title: "Harbour film board", items: [] };

  it("boardDraftSchema accepts a real mixed set of item kinds", () => {
    const parsed = boardDraftSchema.safeParse({
      title: "Harbour film board",
      items: [
        { kind: "reference", source: "upload", mediaUrl: "/x.jpg", mediaType: "image" },
        { kind: "concept", title: "Golden-hour harbour", description: "Warm, desaturated, working-class cinema" },
        { kind: "palette", colors: ["#B84126", "#1A2E35"] },
        { kind: "note", text: "Check real tide times before the dusk shoot." },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("appendBoardItem adds the real item without disturbing what was already there", () => {
    const withOne = { ...board, items: appendBoardItem(board, { kind: "note", text: "First note" }) };
    const withTwo = { ...withOne, items: appendBoardItem(withOne, { kind: "note", text: "Second note" }) };
    expect(withTwo.items).toHaveLength(2);
    expect(withTwo.items[0]).toEqual({ kind: "note", text: "First note" });
    expect(withTwo.items[1]).toEqual({ kind: "note", text: "Second note" });
  });

  it("countByKind reports the real per-kind counts, not a fabricated summary", () => {
    const items = appendBoardItem({ ...board, items: [{ kind: "note", text: "a" }, { kind: "note", text: "b" }] }, { kind: "concept", title: "x", description: "" });
    expect(countByKind(items)).toEqual({ note: 2, concept: 1 });
  });
});
