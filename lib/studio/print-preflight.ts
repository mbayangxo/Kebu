import { studioLayerBounds, type CanvasPage } from "@/lib/studio/canvas-document";

/**
 * Publishing/Print Studio (roadmap §11) — print preflight: a real check of a page's actual
 * layers against the real geometric hazards print production cares about, before it goes to a
 * print shop. Pure and self-contained — no dependency on any image's actual pixel resolution
 * (not available outside a browser), so this checks what the document model CAN honestly know:
 * layer position relative to the trim edge, and whether the page has an opaque background.
 *
 * Deliberately not attempted: true DPI/resolution warnings (would need to load and measure
 * every source image, not just read the document), ICC color-profile/CMYK gamut checks (no
 * color-management library here) — both disclosed, not faked with a made-up "looks fine" result.
 */

export type PreflightIssue = {
  layerId?: string;
  layerName?: string;
  kind: "too_close_to_trim" | "transparent_background";
  message: string;
};

export type PreflightReport = {
  clean: boolean;
  issues: PreflightIssue[];
};

/** Conventional print safety margin — 0.125in at a 96dpi working canvas (~12px) is the same
 * order of magnitude professional layout tools warn at; exposed so a caller can use a
 * different convention for a different page's real working resolution. */
export const DEFAULT_SAFETY_MARGIN_PX = 12;

/**
 * Checks every visible layer's real footprint (via `studioLayerBounds`, the same function the
 * rest of Studio's layer-geometry tooling already trusts) against the page's trim edges, and
 * flags the page's own background if it would print as transparent (print has no "transparent
 * ink" — an unset/transparent background on a print job almost always means missing art, not
 * an intentional choice).
 */
export function checkPrintPreflight(page: CanvasPage, safetyMarginPx = DEFAULT_SAFETY_MARGIN_PX): PreflightReport {
  const issues: PreflightIssue[] = [];

  for (const layer of page.layers) {
    if (layer.opacity <= 0) continue;
    const bounds = studioLayerBounds(layer);
    const tooCloseLeft = bounds.left < safetyMarginPx;
    const tooCloseTop = bounds.top < safetyMarginPx;
    const tooCloseRight = bounds.right > page.width - safetyMarginPx;
    const tooCloseBottom = bounds.bottom > page.height - safetyMarginPx;
    if (tooCloseLeft || tooCloseTop || tooCloseRight || tooCloseBottom) {
      const edges = [
        tooCloseLeft && "left",
        tooCloseTop && "top",
        tooCloseRight && "right",
        tooCloseBottom && "bottom",
      ].filter(Boolean) as string[];
      issues.push({
        layerId: layer.id,
        layerName: layer.name,
        kind: "too_close_to_trim",
        message: `"${layer.name}" is within ${safetyMarginPx}px of the ${edges.join("/")} edge — move it in, or it risks being cut off at print.`,
      });
    }
  }

  if (isTransparentBackground(page.backgroundColor)) {
    issues.push({
      kind: "transparent_background",
      message: "This page's background is transparent — print has no transparent ink. Set an opaque background before sending to print.",
    });
  }

  return { clean: issues.length === 0, issues };
}

function isTransparentBackground(color: string): boolean {
  const normalized = color.trim().toLowerCase();
  if (!normalized || normalized === "transparent") return true;
  // #RRGGBBAA / #RGBA with a fully (or near-fully) zero alpha channel.
  const rgbaHex = normalized.match(/^#([0-9a-f]{8})$/);
  if (rgbaHex) return parseInt(rgbaHex[1]!.slice(6, 8), 16) === 0;
  const shortRgbaHex = normalized.match(/^#([0-9a-f]{4})$/);
  if (shortRgbaHex) return shortRgbaHex[1]![3] === "0";
  const rgba = normalized.match(/^rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)$/);
  if (rgba) return Number(rgba[1]) === 0;
  return false;
}

/** Convenience: true only when every visible layer on every page, and every page's own
 * background, are print-clean. */
export function isPrintReady(pages: CanvasPage[], safetyMarginPx = DEFAULT_SAFETY_MARGIN_PX): boolean {
  return pages.every((p) => checkPrintPreflight(p, safetyMarginPx).clean);
}
