import { describe, expect, it } from "vitest";
import type { CreativeDirectorBoard } from "@/lib/studio/creative-director";
import {
  creativeDirectorConceptPatchSchema,
  buildCreativeDirectorConceptSystemPrompt,
  applyCreativeDirectorConceptPatch,
  creativeDirectorAnnotationPatchSchema,
  buildCreativeDirectorAnnotationSystemPrompt,
  applyCreativeDirectorAnnotationPatch,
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

// D32/D45 second slice: `annotation` — the item kind the concept slice's own doc comment
// flagged as needing a hallucinated-reference-id guard first. Board items have no id of their
// own, so `targetItemId` addresses an item by its real, currently-stable array index — see
// lib/yande/creative-director-board-edit.ts's own doc comment above
// applyCreativeDirectorAnnotationPatch for why that's real today, not an assumption.
describe("creativeDirectorAnnotationPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently proposable' answer", () => {
    expect(creativeDirectorAnnotationPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped annotation patch", () => {
    expect(creativeDirectorAnnotationPatchSchema.safeParse({ targetItemId: "0", text: "This collage reads a little too literal next to the palette." }).success).toBe(true);
  });

  it("rejects a text outside its real bounded length", () => {
    expect(creativeDirectorAnnotationPatchSchema.safeParse({ targetItemId: "0", text: "x".repeat(2001) }).success).toBe(false);
  });

  it("has no field at all for concept/storyboard/shot/palette/note or a TAAR reference/asset — only targetItemId/text, this slice", () => {
    const result = creativeDirectorAnnotationPatchSchema.safeParse({ targetItemId: "0", text: "fine", title: "a concept title", mediaUrl: "https://example.com/x.jpg", colors: ["#fff"] });
    expect(result.success && !("title" in result.data) && !("mediaUrl" in result.data) && !("colors" in result.data)).toBe(true);
  });
});

describe("buildCreativeDirectorAnnotationSystemPrompt", () => {
  it("includes the board's real title, each real existing item keyed by its real index, and the real instruction", () => {
    const prompt = buildCreativeDirectorAnnotationSystemPrompt(board, "point out anything that clashes");
    expect(prompt).toContain('Board title: "May Lècor launch board"');
    expect(prompt).toContain('"targetItemId":"0"');
    expect(prompt).toContain('"targetItemId":"1"');
    expect(prompt).toContain('"targetItemId":"2"');
    expect(prompt).toContain("Editorial collage");
    expect(prompt).toContain('Instruction: "point out anything that clashes"');
  });

  it("instructs Yandé to never invent a targetItemId that isn't listed", () => {
    const prompt = buildCreativeDirectorAnnotationSystemPrompt(board, "anything");
    expect(prompt).toMatch(/never invent one/i);
    expect(prompt).toMatch(/never target an item that isn't listed/i);
  });
});

describe("applyCreativeDirectorAnnotationPatch", () => {
  it("appends a real new annotation item pointing at a real existing item", () => {
    const result = applyCreativeDirectorAnnotationPatch(board, { targetItemId: "1", text: "Make sure this stays true to the artist's own words." });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.board.items).toHaveLength(4);
      expect(result.board.items[3]).toEqual({ kind: "annotation", targetItemId: "1", text: "Make sure this stays true to the artist's own words." });
    }
  });

  it("leaves every existing item untouched — appends only, never edits or removes", () => {
    const result = applyCreativeDirectorAnnotationPatch(board, { targetItemId: "0", text: "Noted." });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.board.items.slice(0, 3)).toEqual(board.items);
    }
  });

  it("rejects — an honest 'nothing worth annotating' — when the patch has no targetItemId or no text", () => {
    expect(applyCreativeDirectorAnnotationPatch(board, {})).toEqual({ ok: false, error: "Yandé could not find a real item on this board worth annotating." });
    expect(applyCreativeDirectorAnnotationPatch(board, { targetItemId: "0" })).toEqual({ ok: false, error: "Yandé could not find a real item on this board worth annotating." });
    expect(applyCreativeDirectorAnnotationPatch(board, { text: "Noted." })).toEqual({ ok: false, error: "Yandé could not find a real item on this board worth annotating." });
  });

  it("rejects a whitespace-only text the same way", () => {
    const result = applyCreativeDirectorAnnotationPatch(board, { targetItemId: "0", text: "   " });
    expect(result.ok).toBe(false);
  });

  it("the hallucinated-reference guard: rejects a targetItemId that names no real item on this board — too large, negative, or non-numeric", () => {
    for (const bad of ["3", "99", "-1", "not-a-real-id", "1.5", ""]) {
      const result = applyCreativeDirectorAnnotationPatch(board, { targetItemId: bad || undefined, text: "Noted." });
      expect(result).toEqual({ ok: false, error: bad ? "That item no longer exists on this board." : "Yandé could not find a real item on this board worth annotating." });
    }
  });

  it("accepts every real existing index on this board, including the last one", () => {
    for (const index of [0, 1, 2]) {
      const result = applyCreativeDirectorAnnotationPatch(board, { targetItemId: String(index), text: `Comment on item ${index}.` });
      expect(result.ok).toBe(true);
    }
  });

  it("runs the full real validator (boardDraftSchema) against the WHOLE board — rejects a merge that would push the board over its real 500-item cap", () => {
    const fullBoard: CreativeDirectorBoard = { ...board, items: Array.from({ length: 500 }, (_, i) => ({ kind: "note" as const, text: `note ${i}` })) };
    const result = applyCreativeDirectorAnnotationPatch(fullBoard, { targetItemId: "0", text: "Noted." });
    expect(result).toEqual({ ok: false, error: "That annotation would make this board invalid." });
  });
});
