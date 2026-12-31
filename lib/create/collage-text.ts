import { z } from "zod";
import { outlineStyleSchema, type OutlineStyle } from "./outline-style";
import { duotoneStyleSchema, type DuotoneStyle } from "./duotone-style";

/** Text lives in the existing extraCutouts collection and uses the same save authority. */
export const collageTextFields = z.object({
  kind: z.enum(["image", "text"]).optional(),
  text: z.string().max(2000).optional(),
  fontFamily: z.enum(["editorial", "serif", "sans", "handwriting"]).optional(),
  fontSize: z.number().min(12).max(240).optional(),
  textColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  /** Legacy simple center-placed single stroke, kept for older saved projects. Superseded by `outline`. */
  outlineColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  outlineWidth: z.number().min(0).max(12).optional(),
  /** The real outline/shadow capability — inner/outer/center placement, multiple strokes, smoothing, shadow. */
  outline: outlineStyleSchema.optional(),
  /** Real two-color photo grading (Behance reference's duotone collage look). Image-only — a
   * renderer must simply skip this for a `kind:"text"` entry; see duotone-style.ts. */
  duotone: duotoneStyleSchema.optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  /** Real non-rectangular cutout-sticker frame shape (owner, 2026-12-31: "make the edges able
   * to be different shapes so it looks nice and artistic" — not a flat rectangular crop line).
   * Image-only, like `duotone` above; a renderer must skip this for a `kind:"text"` entry. */
  frameShape: z.enum(["rect", "torn", "scallop", "blob"]).optional(),
});
export type CollageText = z.infer<typeof collageTextFields> & {
  id: string; src: string; topPct: number; leftPct: number; widthPct: number;
  alt?: string; href?: string; rotate?: number; zIndex?: number; outline?: OutlineStyle; duotone?: DuotoneStyle;
};
export const COLLAGE_TEXT_FONTS = {
  editorial: "Steelfish, 'Arial Narrow', Impact, sans-serif",
  serif: "Georgia, serif",
  sans: "Arial, sans-serif",
  handwriting: "'Brush Script MT', cursive",
} as const;
