import { describe, expect, it } from "vitest";
import { cursorTrackOffsetAt, defaultNativeCursorTrack, nativeCursorTrackEnabled, nativeCursorTrackSchema, expectFor, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";
import { prepareBuilderTransaction } from "@/lib/create/kcd-write-boundary";
import { documentToRows, rowsToDocument } from "@/lib/create/kcd-adapter";
import { primitiveDuplicateOperation } from "@/lib/create/kcd-primitive-operations";
import { content, emptyDocument, idSource, node, PAGE_A, uuidFor } from "./helpers";

const id = uuidFor(1, 0xf3) as NodeId;
const container = uuidFor(1, 0xf7) as NodeId;
/** cursorTrack is image/video-only — a different default fixture type than most native-field
 * tests. An image must be nested inside another element and have a real src. */
function fixture() {
  const doc = emptyDocument([PAGE_A]);
  doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[container] = node({ id: container, type: "section", pageId: PAGE_A, orderKey: "U" });
  doc.nodes[id] = node({ id, type: "image", pageId: PAGE_A, parentId: container, orderKey: "V", props: { src: "/a.jpg" } });
  return doc;
}
function apply(doc: KcdDocument, ops: Op[]) { const result = prepareBuilderTransaction(doc, { txId: uuidFor(1, 0xf4), origin: "user", label: "Cursor track", ops, expect: expectFor(doc, ops) }); if (!result.ok) throw new Error(result.error.message); return result.prediction; }

describe("native cursor-tracking ('eyes') document commands", () => {
  it("saves, reloads through storage, and reverses exactly", () => {
    const doc = fixture();
    const saved = apply(doc, [{ op: "setCursorTrack", id, value: defaultNativeCursorTrack }]);
    expect(saved.document.nodes[id].version).toBe(doc.nodes[id].version + 1);
    expect(rowsToDocument(documentToRows(saved.document)).document.nodes[id]).toMatchObject({ cursorTrack: defaultNativeCursorTrack });
    expect(content(apply(saved.document, saved.inverse).document)).toEqual(content(doc));
    expect(doc.nodes[id].cursorTrack).toBeUndefined();
  });

  it("clear and duplicate preserve full device settings and undo", () => {
    const doc = fixture();
    doc.nodes[id].cursorTrack = { ...defaultNativeCursorTrack, devices: { tablet: { enabled: false }, mobile: { enabled: true } } };
    const copied = apply(doc, [primitiveDuplicateOperation(doc, id, idSource(0xf5))]);
    const copy = Object.values(copied.document.nodes).find(n => n.id !== id && n.id !== container)!;
    expect(copy.cursorTrack).toEqual(doc.nodes[id].cursorTrack);
    const cleared = apply(doc, [{ op: "setCursorTrack", id, value: null }]);
    expect(cleared.document.nodes[id].cursorTrack).toBeUndefined();
    expect(content(apply(cleared.document, cleared.inverse).document)).toEqual(content(doc));
  });

  it.each([
    { ...defaultNativeCursorTrack, maxOffsetPx: 0 },
    { ...defaultNativeCursorTrack, maxOffsetPx: 61 },
    { ...defaultNativeCursorTrack, strength: 1.5 },
    { ...defaultNativeCursorTrack, reachPx: 5 },
    { ...defaultNativeCursorTrack, version: 2 },
    { ...defaultNativeCursorTrack, reducedMotion: "fade" },
    { ...defaultNativeCursorTrack, script: "alert(1)" },
  ])("rejects invalid cursor-tracking settings atomically: %j", (value) => {
    const doc = fixture(), before = content(doc);
    expect(() => apply(doc, [{ op: "setProp", id, path: "src", value: "https://example.test/a.png" }, { op: "setCursorTrack", id, value }])).toThrow();
    expect(content(doc)).toEqual(before);
  });

  it("is only available on image and video elements, not section/group/text", () => {
    const doc = fixture();
    doc.nodes[id].type = "section";
    expect(() => apply(doc, [{ op: "setCursorTrack", id, value: defaultNativeCursorTrack }])).toThrow(/image, video/);
  });

  it("refuses native commands on legacy sections before persistence", () => {
    const doc = fixture(); doc.nodes[id].type = "legacy-section:text"; doc.nodes[id].props = { heading: "Legacy", body: "Preserved" };
    expect(() => apply(doc, [{ op: "setCursorTrack", id, value: defaultNativeCursorTrack }])).toThrow(/image, video/);
  });

  it("inherits desktop enablement independently for each device", () => {
    const track = nativeCursorTrackSchema.parse({ ...defaultNativeCursorTrack, enabled: true, devices: { mobile: { enabled: false } } });
    expect(["desktop", "tablet", "mobile"].map((d) => nativeCursorTrackEnabled(track, d as "desktop" | "tablet" | "mobile"))).toEqual([true, true, false]);
  });

  it("computes a vector toward the cursor, clamped to maxOffsetPx and scaled by distance/reach/strength", () => {
    const track = nativeCursorTrackSchema.parse({ ...defaultNativeCursorTrack, maxOffsetPx: 10, strength: 1, reachPx: 100 });
    // Cursor exactly at center: no offset at all.
    expect(cursorTrackOffsetAt(track, 500, 500, 500, 500)).toEqual({ x: 0, y: 0 });
    // Cursor directly to the right, within reach but not saturated: proportional, not maxed.
    const partial = cursorTrackOffsetAt(track, 500, 500, 550, 500); // 50px away, reach=100 -> 50% reach
    expect(partial.y).toBe(0);
    expect(partial.x).toBeCloseTo(5, 5); // 50% of maxOffsetPx=10
    // Cursor far beyond reach: saturates at maxOffsetPx, never beyond it.
    const saturated = cursorTrackOffsetAt(track, 500, 500, 5000, 500);
    expect(saturated.x).toBeCloseTo(10, 5);
    expect(saturated.y).toBe(0);
    // Diagonal cursor position: offset direction matches the real angle, magnitude still capped.
    const diagonal = cursorTrackOffsetAt(track, 0, 0, 10000, 10000);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(10, 5);
    expect(diagonal.x).toBeCloseTo(diagonal.y, 5); // equal 45° components
  });

  it("strength 0 means the element never moves, no matter how close the cursor gets", () => {
    const track = nativeCursorTrackSchema.parse({ ...defaultNativeCursorTrack, strength: 0 });
    expect(cursorTrackOffsetAt(track, 0, 0, 1, 1)).toEqual({ x: 0, y: 0 });
    expect(cursorTrackOffsetAt(track, 0, 0, 9999, 9999)).toEqual({ x: 0, y: 0 });
  });

  it("is independently configurable per element: one node's cursor tracking never affects a sibling's", () => {
    const doc = fixture();
    const sibling = uuidFor(1, 0xf6) as NodeId;
    doc.nodes[sibling] = node({ id: sibling, type: "image", pageId: PAGE_A, parentId: container, orderKey: "W", props: { src: "/b.jpg" } });
    const saved = apply(doc, [{ op: "setCursorTrack", id, value: defaultNativeCursorTrack }]);
    expect(saved.document.nodes[id].cursorTrack).toEqual(defaultNativeCursorTrack);
    expect(saved.document.nodes[sibling].cursorTrack).toBeUndefined();
  });
});
