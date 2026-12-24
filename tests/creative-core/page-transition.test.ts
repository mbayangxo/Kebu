import { describe, expect, it } from "vitest";
import { defaultPageTransition, pageTransitionCss, pageTransitionSchema, expectFor, type KcdDocument, type Op } from "@/lib/creative-core";
import { prepareBuilderTransaction } from "@/lib/create/kcd-write-boundary";
import { documentToRows, rowsToDocument } from "@/lib/create/kcd-adapter";
import { content, emptyDocument, PAGE_A, uuidFor } from "./helpers";

function apply(doc: KcdDocument, ops: Op[]) {
  const result = prepareBuilderTransaction(doc, { txId: uuidFor(1, 0xf1), origin: "user", label: "Page transition", ops, expect: expectFor(doc, ops) });
  if (!result.ok) throw new Error(result.error.message);
  return result.prediction;
}

describe("page transitions", () => {
  it("saves, reloads through real storage, and reverses exactly", () => {
    const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1";
    const transition = { ...defaultPageTransition, kind: "slide-left" as const, durationMs: 600 };
    const saved = apply(doc, [{ op: "updatePage", pageId: PAGE_A, pageTransition: transition }]);
    expect(saved.document.pages[0].pageTransition).toEqual(transition);
    expect(saved.document.pages[0].layoutVersion).toBe(doc.pages[0].layoutVersion + 1);
    const reloaded = rowsToDocument(documentToRows(saved.document)).document;
    expect(reloaded.pages[0].pageTransition).toEqual(transition);
    const undone = apply(saved.document, saved.inverse);
    expect(content(undone.document)).toEqual(content(doc));
    expect(doc.pages[0].pageTransition).toBeUndefined();
  });

  it("round-trips through storage alongside other foreign page data (kcd_unknown bag), without clobbering it", () => {
    const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1";
    doc.pages[0] = { ...doc.pages[0], unknown: { somethingElse: "preserved" } };
    const transition = { ...defaultPageTransition, kind: "fade" as const };
    const saved = apply(doc, [{ op: "updatePage", pageId: PAGE_A, pageTransition: transition }]);
    const reloaded = rowsToDocument(documentToRows(saved.document)).document;
    expect(reloaded.pages[0].pageTransition).toEqual(transition);
    expect(reloaded.pages[0].unknown).toMatchObject({ somethingElse: "preserved" });
  });

  it("clearing (null) removes it, and it round-trips as absent", () => {
    const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1";
    const withIt = apply(doc, [{ op: "updatePage", pageId: PAGE_A, pageTransition: { ...defaultPageTransition, kind: "dissolve" as const } }]);
    const cleared = apply(withIt.document, [{ op: "updatePage", pageId: PAGE_A, pageTransition: null }]);
    expect(cleared.document.pages[0].pageTransition).toBeUndefined();
    const reloaded = rowsToDocument(documentToRows(cleared.document)).document;
    expect(reloaded.pages[0].pageTransition).toBeUndefined();
  });

  it.each([
    { ...defaultPageTransition, kind: "spin" },
    { ...defaultPageTransition, durationMs: 50 },
    { ...defaultPageTransition, durationMs: 5000 },
    { ...defaultPageTransition, version: 2 },
    { ...defaultPageTransition, script: "alert(1)" },
  ])("rejects invalid page transitions atomically: %j", (value) => {
    const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1";
    const before = content(doc);
    expect(() => apply(doc, [{ op: "updatePage", pageId: PAGE_A, title: "Still valid", pageTransition: value }])).toThrow();
    expect(content(doc)).toEqual(before);
  });

  it("the schema accepts the default (none) transition", () => {
    expect(pageTransitionSchema.safeParse(defaultPageTransition).success).toBe(true);
  });
});

describe("pageTransitionCss", () => {
  it("emits nothing at all for \"none\" — a true no-op, not a zero-duration animation", () => {
    expect(pageTransitionCss(defaultPageTransition)).toBe("");
  });

  it("emits real view-transition pseudo-element rules scoped to :root for every other kind", () => {
    for (const kind of ["fade", "slide-left", "slide-right", "dissolve"] as const) {
      const css = pageTransitionCss({ version: 1, kind, durationMs: 777 });
      expect(css).toContain("::view-transition-old(root)");
      expect(css).toContain("::view-transition-new(root)");
      expect(css).toContain("777ms");
    }
  });

  it("slide-left and slide-right move in opposite directions", () => {
    const left = pageTransitionCss({ version: 1, kind: "slide-left", durationMs: 400 });
    const right = pageTransitionCss({ version: 1, kind: "slide-right", durationMs: 400 });
    expect(left).toContain("translateX(-48px)");
    expect(right).toContain("translateX(48px)");
  });
});
