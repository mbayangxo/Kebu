// This file exists for its existing lib/create / app/components/create call sites. The
// canonical data now lives in lib/creative-core/font-catalog.ts: the Creative Core's `text`
// primitive (lib/creative-core/primitives.ts) needs the same font list for its fontFamily/
// fontWeight props, and Creative Core must never import outward from lib/create (3C DESIGN
// FREEZE §13, enforced by tests/creative-core/import-boundary.test.ts). Re-exporting here
// keeps every existing import (`@/lib/create/builder-fonts`) working unchanged.
export {
  BUILDER_FONT_OPTIONS,
  BUILDER_FONT_WEIGHT_OPTIONS,
  BUILDER_FONT_GROUPS,
  type BuilderFontFamily,
} from "@/lib/creative-core/font-catalog";
