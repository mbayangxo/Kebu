import type { BrandKitRow } from "@/lib/studio/brand-kit";
import type { CanvasLayer, CanvasPage } from "@/lib/studio/canvas-document";

/**
 * Creative Director / Business Creative Hub — "Brand Kit enforcement" (roadmap §3/§4): a real
 * check of a design's actual layers against a business's actual Brand Kit, not a cosmetic
 * palette preview. Pure, in-memory, and self-contained — no dependency on Creative Director's
 * board model, which lives on an unmerged sibling branch; this is the standalone half the
 * roadmap's "Brand Kit" line calls for, buildable now without duplicating that work.
 *
 * Honesty note: this flags layers whose color or font is NOT one of the kit's own approved
 * values. It never guesses taste or aesthetics — a layer using an unapproved color is reported
 * exactly as that, not scored or auto-fixed.
 */

export type BrandComplianceViolation = {
  layerId: string;
  layerName: string;
  field: "fill" | "color" | "stroke" | "fontFamily" | "sourceAsset";
  value: string;
  reason: string;
};

export type BrandComplianceReport = {
  compliant: boolean;
  checkedLayers: number;
  violations: BrandComplianceViolation[];
};

/** Colors every brand kit is assumed to allow regardless of its own palette — pure white/black/
 * transparent are near-universal neutrals (text on a photo, a plain background) and flagging
 * them on every design would make this a noisy toy, not a real enforcement tool. */
const UNIVERSAL_NEUTRALS = new Set(["", "transparent", "#fff", "#ffffff", "#000", "#000000"]);

function normalizeColor(value: string | undefined | null): string {
  return (value ?? "").trim().toLowerCase();
}

/** The kit's own approved color set: its five named roles plus whatever it stored under
 * `colorRoles` (e.g. "cta", "success") — never a guessed or derived palette. */
export function approvedColors(kit: BrandKitRow): Set<string> {
  const set = new Set<string>();
  for (const c of [kit.primary_color, kit.accent_color, kit.background_color, kit.text_color]) {
    set.add(normalizeColor(c));
  }
  for (const c of Object.values(kit.color_roles ?? {})) set.add(normalizeColor(c));
  return set;
}

/** The kit's own approved font set: display + body plus whatever `typography_roles` stored. */
export function approvedFonts(kit: BrandKitRow): Set<string> {
  const set = new Set<string>();
  set.add(kit.font_display.trim().toLowerCase());
  set.add(kit.font_body.trim().toLowerCase());
  for (const f of Object.values(kit.typography_roles ?? {})) set.add(f.trim().toLowerCase());
  return set;
}

function colorViolation(
  layer: CanvasLayer,
  field: "fill" | "color" | "stroke",
  allowed: Set<string>,
): BrandComplianceViolation | null {
  const raw = layer[field];
  if (!raw) return null;
  const normalized = normalizeColor(raw);
  if (UNIVERSAL_NEUTRALS.has(normalized) || allowed.has(normalized)) return null;
  return {
    layerId: layer.id,
    layerName: layer.name,
    field,
    value: raw,
    reason: `"${raw}" is not one of this brand kit's approved colors.`,
  };
}

/**
 * Check one page's layers against one brand kit. `approvedAssetIds` on the kit is only enforced
 * when the kit actually has entries — an empty list means "no asset allowlist configured yet",
 * not "nothing is approved", so an empty kit never falsely flags every photo in the design.
 */
export function checkPageBrandCompliance(page: CanvasPage, kit: BrandKitRow): BrandComplianceReport {
  const colors = approvedColors(kit);
  const fonts = approvedFonts(kit);
  const assetAllowlist = new Set(kit.approved_asset_ids ?? []);
  const violations: BrandComplianceViolation[] = [];

  for (const layer of page.layers) {
    if (layer.opacity <= 0) continue; // an invisible layer can't violate anything a viewer would see

    const fill = colorViolation(layer, "fill", colors);
    if (fill) violations.push(fill);
    const textColor = colorViolation(layer, "color", colors);
    if (textColor) violations.push(textColor);
    const stroke = colorViolation(layer, "stroke", colors);
    if (stroke) violations.push(stroke);

    if (layer.type === "text" && layer.fontFamily) {
      const normalized = layer.fontFamily.trim().toLowerCase();
      if (normalized && !fonts.has(normalized)) {
        violations.push({
          layerId: layer.id,
          layerName: layer.name,
          field: "fontFamily",
          value: layer.fontFamily,
          reason: `"${layer.fontFamily}" is not one of this brand kit's approved fonts.`,
        });
      }
    }

    if ((layer.type === "image" || layer.type === "video") && layer.sourceAssetId && assetAllowlist.size > 0) {
      if (!assetAllowlist.has(layer.sourceAssetId)) {
        violations.push({
          layerId: layer.id,
          layerName: layer.name,
          field: "sourceAsset",
          value: layer.sourceAssetId,
          reason: "This asset is not on the brand kit's approved asset list.",
        });
      }
    }
  }

  return { compliant: violations.length === 0, checkedLayers: page.layers.length, violations };
}
