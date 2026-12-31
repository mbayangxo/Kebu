import { z } from "zod";

/**
 * Real photo-grading for cutout images — the Behance reference's duotone treatment (its whole
 * collage is shot/graded in a two-color duotone, see docs/KEBU_DEFERRED_ITEMS_LEDGER.md
 * D72/D74/D80/D81, Stage A item 4). Image-only; a caller rendering a `kind:"text"` extraCutout
 * must simply not apply it.
 *
 * `intensity` lets a customer dial the effect in rather than forcing an all-or-nothing look —
 * 0 is visually identical to the original photo, 100 is a full two-color map.
 */
export const duotoneStyleSchema = z.object({
  enabled: z.boolean().optional().default(false),
  shadowColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#1a0b14"),
  highlightColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#ffe6c7"),
  intensity: z.number().min(0).max(100).optional().default(100),
});
export type DuotoneStyle = z.infer<typeof duotoneStyleSchema>;
export const DEFAULT_DUOTONE_STYLE: DuotoneStyle = duotoneStyleSchema.parse({});

export function duotoneIsVisible(style: DuotoneStyle | undefined | null): style is DuotoneStyle {
  return Boolean(style?.enabled && style.intensity > 0);
}

function hexToUnit(hex: string): [number, number, number] {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(hex);
  if (!m) return [0, 0, 0];
  return [parseInt(m[1]!, 16) / 255, parseInt(m[2]!, 16) / 255, parseInt(m[3]!, 16) / 255];
}

/** The two-stop `tableValues` for a channel's feFuncR/G/B — maps luminance 0→shadow, 1→highlight. */
export function duotoneChannelTable(style: DuotoneStyle, channel: 0 | 1 | 2): string {
  const shadow = hexToUnit(style.shadowColor)[channel];
  const highlight = hexToUnit(style.highlightColor)[channel];
  return `${shadow} ${highlight}`;
}
