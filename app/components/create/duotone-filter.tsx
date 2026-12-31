"use client";
import { useId, type ReactNode } from "react";
import { duotoneChannelTable, duotoneIsVisible, type DuotoneStyle } from "@/lib/create/duotone-style";

/**
 * Renders the <svg><filter> defs for a real two-color photo-grading effect (the Behance
 * reference's duotone collage look — docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81, Stage A
 * item 4) and returns the `filter: url(#id)` value for whatever `<img>` it decorates.
 *
 * Technique: feColorMatrix reduces the source to luminance (standard Rec. 601 weights), then
 * feComponentTransfer maps that luminance to the shadow/highlight color pair via a per-channel
 * two-stop `type="table"` lookup (R/G/B each independently mapped from the same luminance value
 * since the matrix step makes R=G=B). `intensity` crossfades the duotone result back toward the
 * untouched SourceGraphic via a feComposite arithmetic blend, so 100 is a full two-color map and
 * 0 is visually identical to the original photo — never an all-or-nothing toggle. Alpha is left
 * untouched throughout (no feFuncA, matrix row 4 passes alpha through), so a cutout's transparent
 * background stays transparent.
 *
 * Composable with useSilhouetteOutlineFilter: CSS `filter: url(#duotone) url(#outline)` chains
 * filters left to right, each one's output feeding the next — see outlineFilterStyle's own
 * comment for why the two stay separate SVG <filter> elements rather than one combined filter.
 */
export function useDuotoneFilter(style: DuotoneStyle | undefined | null): { filterId: string; defs: ReactNode } {
  const reactId = useId();
  const filterId = `kebu-duotone-${reactId.replace(/[:]/g, "")}`;
  if (!duotoneIsVisible(style)) return { filterId: "", defs: null };
  const amount = style.intensity / 100;
  const defs = (
    <svg aria-hidden focusable="false" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      <defs>
        <filter id={filterId} colorInterpolationFilters="sRGB">
          <feColorMatrix
            in="SourceGraphic"
            type="matrix"
            values="0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0.2126 0.7152 0.0722 0 0  0 0 0 1 0"
            result="luminance"
          />
          <feComponentTransfer in="luminance" result="duotoneColor">
            <feFuncR type="table" tableValues={duotoneChannelTable(style, 0)} />
            <feFuncG type="table" tableValues={duotoneChannelTable(style, 1)} />
            <feFuncB type="table" tableValues={duotoneChannelTable(style, 2)} />
          </feComponentTransfer>
          <feComposite in="duotoneColor" in2="SourceGraphic" operator="arithmetic" k1="0" k2={amount} k3={1 - amount} k4="0" />
        </filter>
      </defs>
    </svg>
  );
  return { filterId, defs };
}

/** `filter: url(#id)` css value, or undefined when there's no visible duotone — safe to spread. */
export function duotoneFilterStyle(filterId: string): { filter?: string } {
  return filterId ? { filter: `url(#${filterId})` } : {};
}

/** Combines an optional duotone filter and an optional outline filter into one CSS `filter`
 * value, duotone first so the outline's own flood color is never re-graded by it. */
export function combinedCutoutFilterStyle(duotoneFilterId: string, outlineFilterId: string): { filter?: string } {
  const parts = [duotoneFilterId ? `url(#${duotoneFilterId})` : "", outlineFilterId ? `url(#${outlineFilterId})` : ""].filter(Boolean);
  return parts.length ? { filter: parts.join(" ") } : {};
}
