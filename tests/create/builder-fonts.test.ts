import { describe, expect, it } from "vitest";
import { BUILDER_FONT_OPTIONS, BUILDER_FONT_WEIGHT_OPTIONS, BUILDER_FONT_GROUPS } from "@/lib/create/builder-fonts";
import {
  BUILDER_FONT_OPTIONS as CORE_FONT_OPTIONS,
  BUILDER_FONT_WEIGHT_OPTIONS as CORE_FONT_WEIGHT_OPTIONS,
  BUILDER_FONT_GROUPS as CORE_FONT_GROUPS,
} from "@/lib/creative-core/font-catalog";

// Regression test for a real boundary violation: lib/creative-core/primitives.ts (the native
// `text` primitive's fontFamily/fontWeight props) used to import this font catalog directly
// from lib/create/builder-fonts.ts, which lib/creative-core/import-boundary.test.ts forbids
// (Creative Core must never import outward from lib/create — 3C DESIGN FREEZE §13). The
// canonical data now lives in lib/creative-core/font-catalog.ts and lib/create/builder-fonts.ts
// only re-exports it, so every existing `@/lib/create/builder-fonts` import keeps working.
// This test guards that re-export: a change to one without the other would silently desync
// the Builder's font picker (lib/create side) from the native text primitive (creative-core
// side) without any import-boundary test catching it.
describe("lib/create/builder-fonts re-exports lib/creative-core/font-catalog exactly", () => {
  it("has the identical font option list", () => {
    expect(BUILDER_FONT_OPTIONS).toEqual(CORE_FONT_OPTIONS);
  });

  it("has the identical font weight list", () => {
    expect(BUILDER_FONT_WEIGHT_OPTIONS).toEqual(CORE_FONT_WEIGHT_OPTIONS);
  });

  it("has the identical font group list, and every grouped font is a real option", () => {
    expect(BUILDER_FONT_GROUPS).toEqual(CORE_FONT_GROUPS);
    const grouped = BUILDER_FONT_GROUPS.flatMap((g) => g.fonts);
    for (const font of grouped) expect(BUILDER_FONT_OPTIONS).toContain(font);
  });
});
