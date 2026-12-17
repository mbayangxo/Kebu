/** WCAG 2.x contrast helpers for text on owner-chosen brand colours. */

/** Parses #rgb, #rrggbb, #rrggbbaa and rgb()/rgba(); returns null for anything else. */
export function parseColor(input: string | undefined | null): [number, number, number] | null {
  const v = (input ?? "").trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return m[1].split("").map((c) => parseInt(c + c, 16)) as [number, number, number];
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(v);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as [number, number, number];
  m = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})/.exec(v);
  if (m) {
    const rgb = [m[1], m[2], m[3]].map(Number);
    return rgb.every((n) => n <= 255) ? (rgb as [number, number, number]) : null;
  }
  return null;
}

export function relativeLuminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const [x, y] = [relativeLuminance(a), relativeLuminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export const LIGHT_TEXT = "#FFFFFF";
export const DARK_TEXT = "#111111";

/**
 * Text colour for a button or badge filled with `background`: white or near-black,
 * whichever reads better. Unparseable colours (CSS variables, names) keep white,
 * which was the previous behaviour.
 */
export function readableTextOn(background: string | undefined | null): string {
  const rgb = parseColor(background);
  if (!rgb) return LIGHT_TEXT;
  return contrastRatio(rgb, [255, 255, 255]) >= contrastRatio(rgb, [17, 17, 17]) ? LIGHT_TEXT : DARK_TEXT;
}
