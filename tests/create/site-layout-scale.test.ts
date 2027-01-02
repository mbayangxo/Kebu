import { describe, expect, it } from "vitest";
import { themeSchema } from "@/lib/create/website-schema";
import { themeToCssVars } from "@/lib/create/site-aesthetics";
import {
  SPACE_STEPS_PX,
  isSafeLayoutCssValue,
  layoutFeaturedSpanClass,
  layoutItemSpanClass,
  layoutScaleToCssVars,
  resolveSiteLayoutScale,
} from "@/lib/create/site-layout-scale";

const baseTheme = themeSchema.parse({
  primary: "#0F0D33",
  accent: "#E9006B",
  background: "#FAFAF8",
  text: "#0F0D33",
  fontDisplay: "Fraunces",
  fontBody: "system-ui",
  spacing: "comfortable",
});

describe("site layout scale", () => {
  it("uses the design-system spacing steps and a 12-column default grid", () => {
    expect(Object.values(SPACE_STEPS_PX)).toEqual([4, 8, 12, 16, 24, 32, 48, 64]);
    const scale = resolveSiteLayoutScale(baseTheme);
    expect(scale.gridColumns).toBe(12);
    expect(scale.gridColumnsTablet).toBe(8);
    expect(scale.gridColumnsMobile).toBe(4);
    expect(scale.gridGutterPx).toBe(24);
    expect(scale.typeRatio).toBe("balanced");
  });

  it("derives gutter from section spacing until the customer overrides it", () => {
    expect(resolveSiteLayoutScale({ ...baseTheme, spacing: "compact" }).gridGutter).toBe("tight");
    expect(resolveSiteLayoutScale({ ...baseTheme, spacing: "airy" }).gridGutter).toBe("loose");
    expect(resolveSiteLayoutScale({ ...baseTheme, spacing: "airy", gridGutter: "tight" }).gridGutterPx).toBe(16);
  });

  it("builds a modular type scale whose roles stay strictly increasing", () => {
    const { typeRem } = resolveSiteLayoutScale(baseTheme);
    expect(typeRem.caption).toBeLessThan(typeRem.body);
    expect(typeRem.body).toBeLessThan(typeRem.lead);
    expect(typeRem.lead).toBeLessThan(typeRem.h3);
    expect(typeRem.h3).toBeLessThan(typeRem.h2);
    expect(typeRem.h2).toBeLessThan(typeRem.h1);
    expect(typeRem.h1).toBeLessThan(typeRem.display);
  });

  it("makes a dramatic ratio larger than a compact ratio at the same heading size", () => {
    const compact = resolveSiteLayoutScale({ ...baseTheme, typeRatio: "compact" });
    const dramatic = resolveSiteLayoutScale({ ...baseTheme, typeRatio: "dramatic" });
    expect(dramatic.typeRem.h1).toBeGreaterThan(compact.typeRem.h1);
    expect(dramatic.typeRem.display).toBeGreaterThan(compact.typeRem.display);
  });

  it("emits only bounded CSS values and keeps the existing heading/body vars", () => {
    const theme = themeSchema.parse({
      ...baseTheme,
      headingScale: "xl",
      bodySize: "lg",
      letterSpacing: "wide",
      spacing: "airy",
      gridColumns: 16,
      gridGutter: "loose",
      typeRatio: "dramatic",
    });
    const vars = themeToCssVars(theme);
    expect(vars["--kebu-heading-scale"]).toBe("1.35");
    expect(vars["--kebu-body-size"]).toBe("1.125rem");
    expect(vars["--kebu-grid-columns"]).toBe("16");
    expect(vars["--kebu-grid-columns-tablet"]).toBe("8");
    expect(vars["--kebu-space-1"]).toBe("0.25rem");
    expect(vars["--kebu-space-8"]).toBe("4rem");
    expect(vars["--kebu-type-h1"]).toMatch(/rem$/);
    for (const value of Object.values(layoutScaleToCssVars(theme))) {
      expect(isSafeLayoutCssValue(value), value).toBe(true);
    }
  });

  it("rejects unbounded grid and type tokens at the schema boundary", () => {
    expect(themeSchema.safeParse({ ...baseTheme, gridColumns: 7 }).success).toBe(false);
    expect(themeSchema.safeParse({ ...baseTheme, gridColumns: 24 }).success).toBe(false);
    expect(themeSchema.safeParse({ ...baseTheme, gridGutter: "huge" }).success).toBe(false);
    expect(themeSchema.safeParse({ ...baseTheme, typeRatio: "1.618" }).success).toBe(false);
    expect(themeSchema.safeParse({ ...baseTheme, gridColumns: 8, typeRatio: "compact" }).success).toBe(true);
  });

  it("rejects CSS-injection strings in layout tokens", () => {
    expect(layoutItemSpanClass(baseTheme, 3)).toBe("kebu-span-4");
    expect(layoutItemSpanClass({ ...baseTheme, gridColumns: 16 }, 4)).toBe("kebu-span-4");
    expect(layoutItemSpanClass(baseTheme, 1)).toBe("kebu-span-full");
    expect(layoutFeaturedSpanClass(baseTheme, 3)).toBe("kebu-span-8");
    expect(themeSchema.safeParse({ ...baseTheme, gridColumns: "12; } body { background: red" }).success).toBe(false);
    expect(themeSchema.safeParse({ ...baseTheme, gridGutter: "normal; } html{" }).success).toBe(false);
    expect(themeSchema.safeParse({ ...baseTheme, typeRatio: "balanced; --x: url(javascript:alert(1))" }).success).toBe(false);
  });
});
