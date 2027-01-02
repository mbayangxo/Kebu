/**
 * Reusable site layout scale: spacing steps, modular type roles, and a
 * responsive column grid. Theme tokens stay enum-bounded; this module is the
 * only place those enums become CSS values, so published sites and the Builder
 * canvas share one source of truth.
 *
 * Spacing steps match `docs/product/DESIGN_SYSTEM.md` (4·8·12·16·24·32·48·64).
 * Existing `--kebu-section-pad` / `--kebu-heading-scale` / `--kebu-body-size`
 * mappings stay in `themeToCssVars` so already-published sites keep their
 * current section padding and heading multiplier.
 */

import type { ThemeTokens } from "./website-schema";

export const SPACE_STEPS_PX = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 24,
  6: 32,
  7: 48,
  8: 64,
} as const;

export type SpaceStep = keyof typeof SPACE_STEPS_PX;

export const GRID_COLUMN_CHOICES = [8, 12, 16] as const;
export type GridColumns = (typeof GRID_COLUMN_CHOICES)[number];

export const GRID_GUTTER_CHOICES = ["tight", "normal", "loose"] as const;
export type GridGutter = (typeof GRID_GUTTER_CHOICES)[number];

export const TYPE_RATIO_CHOICES = ["compact", "balanced", "dramatic"] as const;
export type TypeRatio = (typeof TYPE_RATIO_CHOICES)[number];

export const TYPE_ROLES = ["caption", "body", "lead", "h3", "h2", "h1", "display"] as const;
export type TypeRole = (typeof TYPE_ROLES)[number];

const TYPE_RATIO_VALUE: Record<TypeRatio, number> = {
  compact: 1.2,
  balanced: 1.25,
  dramatic: 4 / 3,
};

const HEADING_SCALE_MUL: Record<NonNullable<ThemeTokens["headingScale"]> | "md", number> = {
  sm: 0.9,
  md: 1,
  lg: 1.15,
  xl: 1.35,
};

const BODY_SIZE_REM: Record<NonNullable<ThemeTokens["bodySize"]> | "md", number> = {
  sm: 0.9375,
  md: 1,
  lg: 1.125,
};

const GUTTER_PX: Record<GridGutter, number> = {
  tight: SPACE_STEPS_PX[4],
  normal: SPACE_STEPS_PX[5],
  loose: SPACE_STEPS_PX[6],
};

export type ResolvedSiteLayoutScale = {
  spacePx: typeof SPACE_STEPS_PX;
  gridColumns: GridColumns;
  gridColumnsTablet: number;
  gridColumnsMobile: number;
  gridGutter: GridGutter;
  gridGutterPx: number;
  gridMarginPx: number;
  stackGapPx: number;
  typeRatio: TypeRatio;
  typeRatioValue: number;
  typeRem: Record<TypeRole, number>;
  typeLineHeight: Record<TypeRole, number>;
};

function pxToRem(px: number): string {
  return `${px / 16}rem`;
}

function roundRem(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function defaultGutter(theme: ThemeTokens): GridGutter {
  if (theme.gridGutter) return theme.gridGutter;
  if (theme.spacing === "compact") return "tight";
  if (theme.spacing === "airy") return "loose";
  return "normal";
}

export function resolveSiteLayoutScale(theme: ThemeTokens): ResolvedSiteLayoutScale {
  const gridColumns = (theme.gridColumns ?? 12) as GridColumns;
  const gridGutter = defaultGutter(theme);
  const typeRatio = theme.typeRatio ?? "balanced";
  const typeRatioValue = TYPE_RATIO_VALUE[typeRatio];
  const headingMul = HEADING_SCALE_MUL[theme.headingScale ?? "md"];
  const bodyRem = BODY_SIZE_REM[theme.bodySize ?? "md"];

  const typeRem: Record<TypeRole, number> = {
    caption: roundRem((bodyRem / typeRatioValue) * headingMul),
    body: roundRem(bodyRem),
    lead: roundRem(bodyRem * typeRatioValue),
    h3: roundRem(bodyRem * typeRatioValue ** 2 * headingMul),
    h2: roundRem(bodyRem * typeRatioValue ** 3 * headingMul),
    h1: roundRem(bodyRem * typeRatioValue ** 4 * headingMul),
    display: roundRem(bodyRem * typeRatioValue ** 5 * headingMul),
  };

  return {
    spacePx: SPACE_STEPS_PX,
    gridColumns,
    gridColumnsTablet: Math.min(8, gridColumns),
    gridColumnsMobile: 4,
    gridGutter,
    gridGutterPx: GUTTER_PX[gridGutter],
    gridMarginPx: theme.spacing === "compact" ? SPACE_STEPS_PX[4] : theme.spacing === "airy" ? SPACE_STEPS_PX[6] : SPACE_STEPS_PX[5],
    stackGapPx: theme.spacing === "compact" ? SPACE_STEPS_PX[3] : theme.spacing === "airy" ? SPACE_STEPS_PX[5] : SPACE_STEPS_PX[4],
    typeRatio,
    typeRatioValue,
    typeRem,
    typeLineHeight: {
      caption: 1.4,
      body: 1.6,
      lead: 1.5,
      h3: 1.3,
      h2: 1.2,
      h1: 1.15,
      display: 1.05,
    },
  };
}

/** CSS custom properties derived only from validated theme enums. */
export function layoutScaleToCssVars(theme: ThemeTokens): Record<string, string> {
  const scale = resolveSiteLayoutScale(theme);
  const vars: Record<string, string> = {
    "--kebu-grid-columns": String(scale.gridColumns),
    "--kebu-grid-columns-tablet": String(scale.gridColumnsTablet),
    "--kebu-grid-columns-mobile": String(scale.gridColumnsMobile),
    "--kebu-grid-gutter": pxToRem(scale.gridGutterPx),
    "--kebu-grid-margin": pxToRem(scale.gridMarginPx),
    "--kebu-stack-gap": pxToRem(scale.stackGapPx),
    "--kebu-type-ratio": String(scale.typeRatioValue),
  };
  for (const step of [1, 2, 3, 4, 5, 6, 7, 8] as const) {
    vars[`--kebu-space-${step}`] = pxToRem(SPACE_STEPS_PX[step]);
  }
  for (const role of TYPE_ROLES) {
    vars[`--kebu-type-${role}`] = `${scale.typeRem[role]}rem`;
    vars[`--kebu-leading-${role}`] = String(scale.typeLineHeight[role]);
  }
  return vars;
}

function spanClass(span: number): string {
  return `kebu-span-${Math.min(Math.max(1, span), 16)}`;
}

/** Map a 2/3/4-up card row onto the site's column grid. */
export function layoutItemSpanClass(theme: ThemeTokens, itemColumns: 1 | 2 | 3 | 4): string {
  if (itemColumns === 1) return "kebu-span-full";
  const columns = theme.gridColumns ?? 12;
  return spanClass(Math.round(columns / itemColumns));
}

/** Featured cards occupy two item columns on the same site grid. */
export function layoutFeaturedSpanClass(theme: ThemeTokens, itemColumns: 2 | 3 | 4): string {
  const columns = theme.gridColumns ?? 12;
  return spanClass(Math.round(columns / itemColumns) * 2);
}

/** Reject a raw CSS value that did not come from this module's enum tables. */
export function isSafeLayoutCssValue(value: string): boolean {
  return /^(?:[0-9]+(?:\.[0-9]+)?(?:rem|px)?|[0-9]+)$/.test(value);
}
