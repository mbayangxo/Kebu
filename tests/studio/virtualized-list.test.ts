import { describe, expect, it } from "vitest";
import { computeVirtualWindow, sliceForVirtualWindow } from "@/lib/studio/virtualized-list";

describe("computeVirtualWindow (COS22: long layer/asset lists virtualized)", () => {
  it("renders only the visible window plus overscan, not the whole list, for a long layer panel", () => {
    const win = computeVirtualWindow({ scrollTop: 0, viewportHeight: 300, itemHeight: 36, itemCount: 5000, overscan: 2 });
    expect(win.startIndex).toBe(0);
    // firstVisible 0, ceil(300/36)+1 = 10 visible rows, +2 overscan past the end
    expect(win.endIndex).toBe(12);
    expect(win.endIndex - win.startIndex + 1).toBeLessThan(20);
    expect(win.totalHeight).toBe(5000 * 36);
    expect(win.topPadding).toBe(0);
    expect(win.bottomPadding).toBe((5000 - 1 - 12) * 36);
  });

  it("moves the window forward as the list scrolls, never re-rendering the full 5000-row list", () => {
    const win = computeVirtualWindow({ scrollTop: 3600, viewportHeight: 300, itemHeight: 36, itemCount: 5000, overscan: 2 });
    // firstVisible = floor(3600/36) = 100, visibleCount = 10, overscan 2 each side
    expect(win.startIndex).toBe(98);
    expect(win.endIndex).toBe(112);
    expect(win.topPadding).toBe(98 * 36);
  });

  it("reaches the end of the list exactly, never asking for an index past itemCount", () => {
    const win = computeVirtualWindow({ scrollTop: 1_000_000, viewportHeight: 300, itemHeight: 36, itemCount: 50, overscan: 3 });
    expect(win.endIndex).toBe(49);
    expect(win.bottomPadding).toBe(0);
  });

  it("degrades to an empty, zero-height window for an empty list instead of throwing", () => {
    const win = computeVirtualWindow({ scrollTop: 0, viewportHeight: 300, itemHeight: 36, itemCount: 0 });
    expect(win).toEqual({ startIndex: 0, endIndex: -1, topPadding: 0, bottomPadding: 0, totalHeight: 0 });
    expect(sliceForVirtualWindow([], win)).toEqual([]);
  });

  it("tolerates a negative scrollTop (overscroll/bounce) without producing a negative index", () => {
    const win = computeVirtualWindow({ scrollTop: -80, viewportHeight: 300, itemHeight: 36, itemCount: 200 });
    expect(win.startIndex).toBeGreaterThanOrEqual(0);
  });

  it("short lists (fewer rows than fit the viewport) render everything, with no wasted padding", () => {
    const win = computeVirtualWindow({ scrollTop: 0, viewportHeight: 600, itemHeight: 36, itemCount: 8 });
    expect(win.startIndex).toBe(0);
    expect(win.endIndex).toBe(7);
    expect(win.topPadding).toBe(0);
    expect(win.bottomPadding).toBe(0);
  });
});

describe("sliceForVirtualWindow", () => {
  it("pairs each rendered row with its real index into the full list, for stable keys/selection", () => {
    const items = Array.from({ length: 20 }, (_, i) => `layer-${i}`);
    const win = computeVirtualWindow({ scrollTop: 72, viewportHeight: 72, itemHeight: 36, itemCount: 20, overscan: 1 });
    const slice = sliceForVirtualWindow(items, win);
    expect(slice.length).toBeGreaterThan(0);
    for (const { item, index } of slice) expect(item).toBe(items[index]);
  });

  it("never slices past the real array even if the window says otherwise", () => {
    const items = ["a", "b", "c"];
    const win = computeVirtualWindow({ scrollTop: 0, viewportHeight: 10_000, itemHeight: 36, itemCount: 999, overscan: 0 });
    const slice = sliceForVirtualWindow(items, win);
    expect(slice).toEqual([{ item: "a", index: 0 }, { item: "b", index: 1 }, { item: "c", index: 2 }]);
  });
});
