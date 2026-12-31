"use client";
import { useId, type ReactNode } from "react";
import { outlineIsVisible, outlineStrokeRadii, type OutlineStyle } from "@/lib/create/outline-style";

/**
 * Renders the <svg><filter> defs for a real silhouette-following decorative outline
 * (and/or drop shadow) and returns the `filter: url(#id)` value to put on whatever
 * element it decorates — a photo cutout's <img>, a <h2> of text, or a shape. Works
 * on any element because SVG filters operate on the element's own rendered alpha
 * (anti-aliased glyph coverage for text, the PNG alpha channel for a cutout), not a
 * bounding box, so the stroke genuinely follows hair/fingers/fabric edges rather
 * than drawing a rectangle around them.
 *
 * Technique: feMorphology dilate (outside) or erode (inside) the source alpha by
 * each stroke's radius, then feComposite operator="arithmetic" (k1=0 k2=1 k3=-1 k4=0,
 * i.e. `in - in2` clamped) against the un-morphed alpha to get a ring-shaped mask,
 * flood-fill that ring with the outline color, and feMerge it with the source in the
 * correct order (outside rings under the source so the source still reads on top;
 * inside rings over the source since they sit within the visible silhouette).
 */
export function useSilhouetteOutlineFilter(style: OutlineStyle | undefined | null): { filterId: string; defs: ReactNode } {
  const reactId = useId();
  const filterId = `kebu-outline-${reactId.replace(/[:]/g, "")}`;
  if (!outlineIsVisible(style)) return { filterId: "", defs: null };
  const radii = outlineStrokeRadii(style);
  const maxRadius = Math.max(...radii, style.shadow.enabled ? style.shadow.blur + Math.max(Math.abs(style.shadow.offsetX), Math.abs(style.shadow.offsetY)) : 0);
  const pad = Math.ceil(maxRadius * 1.6 + 8);

  const alphaSource = style.smoothing > 0 ? "smoothedAlpha" : "SourceAlpha";
  const prelim: ReactNode[] = [];
  if (style.smoothing > 0) {
    prelim.push(<feGaussianBlur key="smooth" in="SourceAlpha" stdDeviation={style.smoothing} result="smoothedAlpha" />);
  }
  // Harden alpha before deriving the ring: a source image's own anti-aliased/feathered
  // edge (hair matting, text glyph AA) is a soft gradient, and dilating/subtracting a soft
  // gradient produces a ring that is itself soft on both boundaries — a halo, not a band.
  // The decorative ring must read as solid and evenly thick regardless of how soft the
  // underlying subject's edge is, so ring derivation always works from a near-binary
  // alpha step (a steep but not fully discrete ramp, to avoid jagged aliasing on curves).
  // This does not affect SourceGraphic itself — the subject keeps its own natural edge.
  prelim.push(
    <feComponentTransfer key="harden" in={alphaSource} result="hardAlpha">
      <feFuncA type="linear" slope={18} intercept={-8} />
    </feComponentTransfer>,
  );
  const ringAlphaSource = "hardAlpha";

  const ringLayers: ReactNode[] = [];
  const ringResultNames: string[] = [];
  radii.forEach((radius, i) => {
    const morphIn = `morph${i}`;
    const ringMask = `ring${i}`;
    const ringColored = `ringColored${i}`;
    if (style.placement === "inside") {
      prelim.push(<feMorphology key={`erode-${i}`} in={ringAlphaSource} operator="erode" radius={radius} result={morphIn} />);
      // ring = original alpha - eroded alpha (the band just inside the edge)
      prelim.push(<feComposite key={`diff-${i}`} in={ringAlphaSource} in2={morphIn} operator="arithmetic" k1="0" k2="1" k3="-1" k4="0" result={ringMask} />);
    } else {
      // "outside" and "center" both start from a dilate; center is approximated as a thinner outside ring
      const effectiveRadius = style.placement === "center" ? radius / 2 : radius;
      prelim.push(<feMorphology key={`dilate-${i}`} in={ringAlphaSource} operator="dilate" radius={effectiveRadius} result={morphIn} />);
      // ring = dilated alpha - original alpha (the band just outside the edge)
      prelim.push(<feComposite key={`diff-${i}`} in={morphIn} in2={ringAlphaSource} operator="arithmetic" k1="0" k2="1" k3="-1" k4="0" result={ringMask} />);
    }
    prelim.push(<feFlood key={`flood-${i}`} floodColor={style.color} result={`flood${i}`} />);
    prelim.push(<feComposite key={`color-${i}`} in={`flood${i}`} in2={ringMask} operator="in" result={ringColored} />);
    ringLayers.push(ringColored);
    ringResultNames.push(ringColored);
  });

  const shadowLayers: string[] = [];
  if (style.shadow.enabled) {
    prelim.push(<feGaussianBlur key="shadow-blur" in="SourceAlpha" stdDeviation={style.shadow.blur / 2} result="shadowBlur" />);
    prelim.push(<feOffset key="shadow-offset" in="shadowBlur" dx={style.shadow.offsetX} dy={style.shadow.offsetY} result="shadowOffset" />);
    prelim.push(<feFlood key="shadow-flood" floodColor={style.shadow.color} floodOpacity={style.shadow.opacity} result="shadowFloodColor" />);
    prelim.push(<feComposite key="shadow-color" in="shadowFloodColor" in2="shadowOffset" operator="in" result="shadowFinal" />);
    shadowLayers.push("shadowFinal");
  }

  // Paint order, bottom to top: shadow, outside rings, the source graphic itself, inside rings.
  const mergeOrder: string[] =
    style.placement === "inside"
      ? [...shadowLayers, "SourceGraphic", ...ringResultNames]
      : [...shadowLayers, ...ringResultNames, "SourceGraphic"];

  const defs = (
    <svg aria-hidden focusable="false" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      <defs>
        <filter id={filterId} x={`-${pad}%`} y={`-${pad}%`} width={`${100 + pad * 2}%`} height={`${100 + pad * 2}%`} colorInterpolationFilters="sRGB">
          {prelim}
          <feMerge>
            {mergeOrder.map((name) => (
              <feMergeNode key={name} in={name} />
            ))}
          </feMerge>
        </filter>
      </defs>
    </svg>
  );
  return { filterId, defs };
}

/** `filter: url(#id)` css value, or undefined when there's no visible outline (so callers can spread it safely). */
export function outlineFilterStyle(filterId: string): { filter?: string } {
  return filterId ? { filter: `url(#${filterId})` } : {};
}
