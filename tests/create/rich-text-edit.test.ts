import { describe, expect, it } from "vitest";
import { richTextValue } from "@/lib/creative-core";
import { applyRichTextEditPatch, buildRichTextEditSystemPrompt, richTextEditPatchSchema } from "@/lib/yande/rich-text-edit";

describe("richTextEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(richTextEditPatchSchema.safeParse({}).success).toBe(true);
    expect(richTextEditPatchSchema.safeParse({ formats: [] }).success).toBe(true);
  });

  it("accepts a bounded, real-shaped formatting patch", () => {
    expect(richTextEditPatchSchema.safeParse({ formats: [{ match: "free shipping", mark: "bold", value: true }] }).success).toBe(true);
  });

  it("rejects more than 5 operations in one patch", () => {
    const formats = Array.from({ length: 6 }, (_, i) => ({ match: `word${i}`, mark: "bold" as const, value: true }));
    expect(richTextEditPatchSchema.safeParse({ formats }).success).toBe(false);
  });

  it("rejects an unsupported mark — href stays human-only for this slice", () => {
    expect(richTextEditPatchSchema.safeParse({ formats: [{ match: "free", mark: "href", value: "https://example.com" }] }).success).toBe(false);
  });

  it("rejects an empty or oversized match string", () => {
    expect(richTextEditPatchSchema.safeParse({ formats: [{ match: "", mark: "bold", value: true }] }).success).toBe(false);
    expect(richTextEditPatchSchema.safeParse({ formats: [{ match: "x".repeat(201), mark: "bold", value: true }] }).success).toBe(false);
  });
});

describe("applyRichTextEditPatch", () => {
  it("no-ops cleanly on an empty/omitted formats list, leaving runs exactly as they were", () => {
    const state = { text: "Free shipping today", runs: [{ text: "Free shipping today" }] };
    expect(applyRichTextEditPatch(state, {})).toEqual({ ok: true, runs: state.runs });
    expect(applyRichTextEditPatch(state, { formats: [] })).toEqual({ ok: true, runs: state.runs });
  });

  it("formats a real, exact substring it finds itself — the model is never asked for character offsets", () => {
    const state = { text: "Free shipping today", runs: undefined };
    const result = applyRichTextEditPatch(state, { formats: [{ match: "shipping", mark: "bold", value: true }] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(richTextValue(result.runs ?? [])).toBe("Free shipping today");
      expect(result.runs).toEqual([{ text: "Free " }, { text: "shipping", bold: true }, { text: " today" }]);
    }
  });

  it("applies multiple operations in order, compounding marks on overlapping ranges", () => {
    const state = { text: "Free shipping today", runs: undefined };
    const result = applyRichTextEditPatch(state, { formats: [{ match: "shipping", mark: "bold", value: true }, { match: "shipping today", mark: "italic", value: true }] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(richTextValue(result.runs ?? [])).toBe("Free shipping today");
      expect(result.runs).toEqual([{ text: "Free " }, { text: "shipping", bold: true, italic: true }, { text: " today", italic: true }]);
    }
  });

  it("the hallucinated-reference guard: rejects a match that doesn't appear verbatim in the real text, never formatting the nearest guess", () => {
    const state = { text: "Free shipping today", runs: undefined };
    const result = applyRichTextEditPatch(state, { formats: [{ match: "free trial", mark: "bold", value: true }] });
    expect(result).toEqual({ ok: false, error: 'Yandé tried to format "free trial", which doesn\'t appear in this element\'s real text.' });
  });

  it("rejects the WHOLE patch — never partially applies — when a later operation in the list is invalid", () => {
    const state = { text: "Free shipping today", runs: undefined };
    const result = applyRichTextEditPatch(state, { formats: [{ match: "shipping", mark: "bold", value: true }, { match: "nonexistent", mark: "italic", value: true }] });
    expect(result.ok).toBe(false);
  });

  it("removing a mark (value: false) works the same real way", () => {
    const state = { text: "Free shipping today", runs: [{ text: "Free " }, { text: "shipping", bold: true }, { text: " today" }] };
    const result = applyRichTextEditPatch(state, { formats: [{ match: "shipping", mark: "bold", value: false }] });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.runs).toEqual([{ text: "Free shipping today" }]);
  });
});

describe("buildRichTextEditSystemPrompt", () => {
  it("includes the real current text verbatim and the real instruction, and forbids changing the text or setting a link", () => {
    const prompt = buildRichTextEditSystemPrompt({ text: "Free shipping today" }, "make 'shipping' bold");
    expect(prompt).toContain('"Free shipping today"');
    expect(prompt).toContain("Instruction: \"make 'shipping' bold\"");
    expect(prompt).toMatch(/cannot change the text itself/i);
    expect(prompt).toMatch(/cannot set a link/i);
  });
});
