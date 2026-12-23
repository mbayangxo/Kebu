/**
 * Pure windowing math for long Studio lists (the layers panel, and any other
 * fixed-row-height list) -- COS22's "long asset/layer lists virtualized"
 * requirement. Kept dependency-free (no react-window/react-virtual) and
 * framework-agnostic so it is directly unit-testable without a DOM: a
 * component only needs its scroll position, viewport height, row height and
 * item count to know which rows to actually mount.
 */
export type VirtualWindow = {
  /** First index to render, inclusive. */
  startIndex: number;
  /** Last index to render, inclusive. */
  endIndex: number;
  /** Empty space, in px, to reserve above the rendered rows so the scrollbar/scroll height stays correct. */
  topPadding: number;
  /** Empty space, in px, to reserve below the rendered rows. */
  bottomPadding: number;
  /** Total scrollable height, in px, for the list's inner content. */
  totalHeight: number;
};

export function computeVirtualWindow({
  scrollTop,
  viewportHeight,
  itemHeight,
  itemCount,
  overscan = 4,
}: {
  scrollTop: number;
  viewportHeight: number;
  itemHeight: number;
  itemCount: number;
  overscan?: number;
}): VirtualWindow {
  const totalHeight = Math.max(0, itemCount) * Math.max(1, itemHeight);
  if (itemCount <= 0 || itemHeight <= 0) {
    return { startIndex: 0, endIndex: -1, topPadding: 0, bottomPadding: 0, totalHeight };
  }
  const safeScrollTop = Math.max(0, scrollTop);
  const safeViewport = Math.max(0, viewportHeight);
  const firstVisible = Math.floor(safeScrollTop / itemHeight);
  const visibleCount = Math.ceil(safeViewport / itemHeight) + 1;
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(itemCount - 1, firstVisible + visibleCount + overscan);
  return {
    startIndex,
    endIndex,
    topPadding: startIndex * itemHeight,
    bottomPadding: Math.max(0, (itemCount - 1 - endIndex) * itemHeight),
    totalHeight,
  };
}

/** Slices an array to the rows a VirtualWindow says to render, pairing each with its real index. */
export function sliceForVirtualWindow<T>(items: readonly T[], win: VirtualWindow): { item: T; index: number }[] {
  if (win.endIndex < win.startIndex) return [];
  const out: { item: T; index: number }[] = [];
  for (let i = win.startIndex; i <= win.endIndex && i < items.length; i++) out.push({ item: items[i]!, index: i });
  return out;
}
