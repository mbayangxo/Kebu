import { describe, expect, it } from "vitest";
import { expectFor, interactionActionSchema, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";
import { prepareBuilderTransaction } from "@/lib/create/kcd-write-boundary";
import { documentToRows, rowsToDocument } from "@/lib/create/kcd-adapter";
import { content, emptyDocument, node, PAGE_A, uuidFor } from "./helpers";

const trigger = uuidFor(1, 0xb1) as NodeId;
const target = uuidFor(1, 0xb2) as NodeId;

function fixture() {
  const doc = emptyDocument([PAGE_A]); doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[trigger] = node({ id: trigger, type: "section", pageId: PAGE_A, orderKey: "V" });
  doc.nodes[target] = node({ id: target, type: "section", pageId: PAGE_A, orderKey: "W" });
  return doc;
}

function apply(doc: KcdDocument, ops: Op[]) {
  const result = prepareBuilderTransaction(doc, { txId: uuidFor(1, 0xb3), origin: "user", label: "Click action", ops, expect: expectFor(doc, ops) });
  if (!result.ok) throw new Error(result.error.message);
  return result.prediction;
}

describe("interactionActionSchema", () => {
  it("requires a target for scroll-to / toggle-visibility", () => {
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "scroll-to" }).success).toBe(false);
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "toggle-visibility" }).success).toBe(false);
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "scroll-to", targetNodeId: "x" }).success).toBe(true);
  });

  it("requires a safe destination for open-url", () => {
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "open-url" }).success).toBe(false);
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "open-url", url: "javascript:alert(1)" }).success).toBe(false);
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "open-url", url: "https://example.com" }).success).toBe(true);
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "open-url", url: "/pricing" }).success).toBe(true);
    expect(interactionActionSchema.safeParse({ version: 1, trigger: "click", action: "open-url", url: "#section" }).success).toBe(true);
  });
});

describe("native interaction-action document commands", () => {
  it("saves, reloads through real storage, and reverses exactly", () => {
    const doc = fixture();
    const action = { version: 1 as const, trigger: "click" as const, action: "scroll-to" as const, targetNodeId: target as string };
    const saved = apply(doc, [{ op: "setInteractionAction", id: trigger, value: action }]);
    expect(saved.document.nodes[trigger].version).toBe(doc.nodes[trigger].version + 1);
    expect(rowsToDocument(documentToRows(saved.document)).document.nodes[trigger]).toMatchObject({ interactionAction: action });
    expect(content(apply(saved.document, saved.inverse).document)).toEqual(content(doc));
    expect(doc.nodes[trigger].interactionAction).toBeUndefined();
  });

  it("refuses native commands on legacy sections before persistence", () => {
    const doc = fixture(); doc.nodes[trigger].type = "legacy-section:text"; doc.nodes[trigger].props = { heading: "Legacy", body: "Preserved" };
    const action = { version: 1, trigger: "click", action: "open-url", url: "https://example.com" };
    expect(() => apply(doc, [{ op: "setInteractionAction", id: trigger, value: action }])).toThrow(/Native effects require/);
  });

  it("rejects an invalid action atomically", () => {
    const doc = fixture(), before = content(doc);
    expect(() => apply(doc, [{ op: "setProp", id: trigger, path: "paddingY", value: "lg" }, { op: "setInteractionAction", id: trigger, value: { version: 1, trigger: "click", action: "scroll-to" } }])).toThrow();
    expect(content(doc)).toEqual(before);
  });

  it("is independent per element: one node's click action never affects a sibling's", () => {
    const doc = fixture();
    const action = { version: 1 as const, trigger: "click" as const, action: "toggle-visibility" as const, targetNodeId: target as string };
    const saved = apply(doc, [{ op: "setInteractionAction", id: trigger, value: action }]);
    expect(saved.document.nodes[trigger].interactionAction).toEqual(action);
    expect(saved.document.nodes[target].interactionAction).toBeUndefined();
  });
});
