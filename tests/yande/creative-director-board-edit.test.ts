import { describe, expect, it } from "vitest";
import type { CreativeDirectorBoard } from "@/lib/studio/creative-director";
import {
  creativeDirectorConceptPatchSchema,
  buildCreativeDirectorConceptSystemPrompt,
  applyCreativeDirectorConceptPatch,
} from "@/lib/yande/creative-director-board-edit";

const board: CreativeDirectorBoard = {
  id: "11111111-1111-1111-1111-111111111111",
  ownerId: "owner-1",
  businessId: null,
  title: "May Lècor launch board",
  items: [
    { kind: "concept", title: "Editorial collage", description: "Torn-paper biography transitions." },
    { kind: "note", text: "Keep the artist's real photography central." },
    { kind: "palette", colors: ["#1a1a1a", "#f4e9dc"] },
  ],
};

describe("creativeDirectorConceptPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently proposable' answer", () => {
    expect(creativeDirectorConceptPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped concept patch", () => {
    expect(creativeDirectorConceptPatchSchema.safeParse({ title: "Kinetic portraiture", description: "Independently animated cutouts." }).success).toBe(true);
  });

  it("rejects a title or description outside their real bounded lengths", () => {
    expect(creativeDirectorConceptPatchSchema.safeParse({ title: "x".repeat(161) }).success).toBe(false);
    expect(creativeDirectorConceptPatchSchema.safeParse({ title: "Fine", description: "x".repeat(2001) }).success).toBe(false);
  });

  it("has no field at all for annotation/storyboard/shot/palette/note or a TAAR reference/asset — only a new concept, this first slice", () => {
    const result = creativeDirectorConceptPatchSchema.safeParse({ title: "Fine", targetItemId: "some-item", mediaUrl: "https://example.com/x.jpg", license: "CC0" });
    expect(result.success && !("targetItemId" in result.data) && !("mediaUrl" in result.data) && !("license" in result.data)).toBe(true);
  });
});

describe("buildCreativeDirectorConceptSystemPrompt", () => {
  it("includes the board's real title, its real existing items (summarized) and the real instruction", () => {
    const prompt = buildCreativeDirectorConceptSystemPrompt(board, "propose a direction for the album reveal");
    expect(prompt).toContain('Board title: "May Lècor launch board"');
    expect(prompt).toContain("Editorial collage");
    expect(prompt).toContain("#1a1a1a, #f4e9dc");
    expect(prompt).toContain('Instruction: "propose a direction for the album reveal"');
    expect(prompt).toMatch(/never a close copy/i);
  });

  it("names the real bounded fields (title, description) and nothing else", () => {
    const prompt = buildCreativeDirectorConceptSystemPrompt(board, "anything");
    expect(prompt).toContain("title (1-160 characters)");
    expect(prompt).toContain("description (up to 2000 characters");
  });
});

describe("applyCreativeDirectorConceptPatch", () => {
  it("appends a real new concept item to the board's real item list", () => {
    const result = applyCreativeDirectorConceptPatch(board, { title: "Kinetic portraiture", description: "Independently animated cutouts." });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.board.items).toHaveLength(4);
      expect(result.board.items[3]).toEqual({ kind: "concept", title: "Kinetic portraiture", description: "Independently animated cutouts." });
    }
  });

  it("leaves every existing item untouched — this capability only ever appends, never edits or removes", () => {
    const result = applyCreativeDirectorConceptPatch(board, { title: "New direction", description: "" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.board.items.slice(0, 3)).toEqual(board.items);
    }
  });

  it("defaults an omitted description to an empty string, never undefined, matching the real native schema", () => {
    const result = applyCreativeDirectorConceptPatch(board, { title: "Title only" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.board.items[3]).toEqual({ kind: "concept", title: "Title only", description: "" });
    }
  });

  it("rejects — an honest 'could not propose a confident concept' — when the patch has no title at all", () => {
    const result = applyCreativeDirectorConceptPatch(board, {});
    expect(result).toEqual({ ok: false, error: "Yandé could not propose a confident concept for this board." });
  });

  it("rejects the same way for a whitespace-only title", () => {
    const result = applyCreativeDirectorConceptPatch(board, { title: "   " });
    expect(result.ok).toBe(false);
  });

  it("runs the full real validator (boardDraftSchema) against the WHOLE board, not just the new item — rejects a merge that would push the board over its real 500-item cap", () => {
    const fullBoard: CreativeDirectorBoard = { ...board, items: Array.from({ length: 500 }, (_, i) => ({ kind: "note" as const, text: `note ${i}` })) };
    const result = applyCreativeDirectorConceptPatch(fullBoard, { title: "One too many" });
    expect(result).toEqual({ ok: false, error: "That concept would make this board invalid." });
  });
});
