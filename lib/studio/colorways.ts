import { z } from "zod";
import { duplicateCanvasPage, mirrorPageToDocument, canvasDocumentSchema, duplicateLayers, newPageId, type CanvasDocument, type CanvasLayer, type CanvasPage } from "@/lib/studio/canvas-document";

/**
 * Product & Fashion Studio (roadmap §7) — colorways: generate one page per color variant of a
 * design, each a real duplicate of the source page with the chosen layer(s)' fill/text-color
 * recolored to that swatch, appended to the same document as new pages. Reuses the existing
 * multi-page canvas model and `duplicateLayers` rather than inventing a parallel "variant"
 * concept — a colorway page is just an ordinary page a designer could have made by hand.
 *
 * Honesty note: this recolors the exact layers named in `layerIds` to the exact swatch color —
 * it does not attempt fabric-aware recoloring (preserving shading/texture/weave), which would
 * need real image processing or AI generation, neither of which this does. For a flat-fill
 * graphic (the common packaging/apparel-flat case) that is already a faithful colorway; for a
 * photographic garment it is a flat recolor of the chosen layer only, not a texture-preserving
 * relight — a real, disclosed limit, not a claim this does more than it does.
 */

export const colorwaySwatchSchema = z.object({
  name: z.string().trim().min(1).max(40),
  color: z.string().trim().min(1).max(40),
});
export type ColorwaySwatch = z.infer<typeof colorwaySwatchSchema>;

export const colorwayRequestSchema = z.object({
  pageId: z.string().trim().min(1).max(60),
  layerIds: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
  swatches: z.array(colorwaySwatchSchema).min(1).max(12),
});
export type ColorwayRequest = z.infer<typeof colorwayRequestSchema>;

function recolorLayer(layer: CanvasLayer, color: string): CanvasLayer {
  const next = { ...layer };
  if (next.fill !== undefined) next.fill = color;
  if (next.type === "text" && next.color !== undefined) next.color = color;
  return next;
}

/**
 * Build one new page per swatch, each a duplicate of `sourcePage` with every layer whose id is
 * in `layerIds` recolored to that swatch. Layer ids not found on the page are silently ignored
 * (a stale id from a page that changed shape since the request was built) rather than erroring
 * the whole batch.
 */
export function generateColorwayPages(sourcePage: CanvasPage, layerIds: readonly string[], swatches: readonly ColorwaySwatch[]): CanvasPage[] {
  const targetIds = new Set(layerIds);
  return swatches.map((swatch) => {
    const clonedLayers = duplicateLayers(sourcePage.layers).map((cloned, i) => {
      const original = sourcePage.layers[i]!;
      // Keep the duplicate's position identical to the source (a colorway is a palette
      // variant, not a relocated copy) — duplicateLayers nudges position by +24/+24 for the
      // ordinary "duplicate layer" tool, which isn't wanted here.
      const positioned = { ...cloned, x: original.x, y: original.y };
      return targetIds.has(original.id) ? recolorLayer(positioned, swatch.color) : positioned;
    });
    return {
      ...sourcePage,
      id: newPageId(),
      name: `${sourcePage.name} — ${swatch.name}`.slice(0, 80),
      layers: clonedLayers,
    };
  });
}

/** Appends the generated colorway pages to the document (capped at the document's own 20-page
 * limit — returns how many were actually appended so a caller can tell the creator the rest
 * didn't fit, rather than silently dropping them with no signal). */
export function appendColorwayPages(doc: CanvasDocument, newPages: CanvasPage[]): { doc: CanvasDocument; appended: number } {
  const room = Math.max(0, 20 - doc.pages.length);
  const toAdd = newPages.slice(0, room);
  return { doc: canvasDocumentSchema.parse({ ...doc, pages: [...doc.pages, ...toAdd] }), appended: toAdd.length };
}

// Keep the approved photograph on its original page. A new page is editable
// independently and carries the uploaded transparent image into normal exports.
export function garmentCutout(doc: CanvasDocument, pageId: string, layerId: string, source: string, url: string, selection?: CanvasLayer["editableCutout"]) {
  if (doc.pages.length >= 20 || !source || !url.trim()) return null;
  const page = doc.pages.find(p => p.id === pageId);
  const index = page?.layers.findIndex(l => l.id === layerId && l.type === "image" &&
    !l.locked && l.imageUrl === source) ?? -1;
  if (index < 0 || !page) return null;
  const previous = page.layers[index]!.editableCutout;
  const original = previous?.output === source ? previous.original : source;
  if (selection && (selection.original !== original || selection.output !== url)) return null;
  const copy = duplicateCanvasPage(doc, pageId);
  if (!copy) return null;
  const variant = copy.doc.pages.find(p => p.id === copy.pageId)!;
  const layers = variant.layers.map((l,i) => i === index ? {...l, imageUrl:url, editableCutout:selection} : l);
  return mirrorPageToDocument(copy.doc, {...variant, name:page.name.slice(0,70) + " — Cutout", layers});
}
