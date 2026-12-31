"use client";

import { useId, type CSSProperties } from "react";

/** Text around a circle (like the Russian spinning logo), using your English name. */
export function CircularBrandRing({
  text,
  color = "#ffffff",
  spinning = true,
  className = "",
}: {
  text: string;
  color?: string;
  spinning?: boolean;
  className?: string;
}) {
  const pathId = useId().replace(/:/g, "");
  const name = (text.trim() || "MAY LECOR").toUpperCase();
  // Repeat so the ring feels full like the original logo.
  const around = `${name}  ·  ${name}  ·  ${name}  ·  `;

  return (
    <svg
      viewBox="0 0 200 200"
      className={`${spinning ? "lb-circular-brand-spin" : ""} ${className}`.trim()}
      role="img"
      aria-label={name}
      style={{ width: "100%", height: "auto", display: "block" }}
    >
      <defs>
        <path
          id={pathId}
          d="M 100,100 m -72,0 a 72,72 0 1,1 144,0 a 72,72 0 1,1 -144,0"
          fill="none"
        />
      </defs>
      <circle cx="100" cy="100" r="88" fill="rgba(233,0,107,0.35)" />
      <circle cx="100" cy="100" r="42" fill={color} />
      <text
        fill="#fff"
        fontSize="12"
        fontWeight="800"
        letterSpacing="0.22em"
        style={{ fontFamily: "Impact, Arial Black, Helvetica, sans-serif" }}
      >
        <textPath href={`#${pathId}`} startOffset="0%">
          {around}
        </textPath>
      </text>
    </svg>
  );
}

export const LAYER_MOTION_OPTIONS = [
  "none",
  "fade",
  "rise",
  "slide-left",
  "slide-right",
  "pop",
  "blur-in",
  "float",
  "bob",
  "pulse",
  "spin",
  "lift",
] as const;
export type LayerMotion = (typeof LAYER_MOTION_OPTIONS)[number];

/** Continuous, looping presets with no end state — played unconditionally once mounted/visible,
 * distinct from the one-shot entrance presets below (kept in sync with this same split in
 * lib/creative-core/motion.ts's `ambientMotionPresets`, a separate newer primitive system that
 * can't share this literal directly — see that file's own import-boundary comment). */
const AMBIENT_LAYER_MOTIONS = ["float", "bob", "pulse", "spin", "lift"] as const;
export function isAmbientLayerMotion(motion: LayerMotion | undefined): boolean {
  return Boolean(motion && (AMBIENT_LAYER_MOTIONS as readonly string[]).includes(motion));
}

export function layerMotionClass(motion: LayerMotion | undefined, enabled: boolean): string {
  if (!enabled || !motion || motion === "none") return "";
  if (motion === "spin") return "kebu-object-motion-spin";
  if (motion === "float") return "kebu-object-motion-float";
  if (motion === "bob") return "kebu-object-motion-bob";
  if (motion === "pulse") return "kebu-object-motion-pulse";
  if (motion === "lift") return "kebu-object-motion-lift";
  if (motion === "fade") return "kebu-object-motion-fade";
  if (motion === "rise") return "kebu-object-motion-rise";
  if (motion === "slide-left") return "kebu-object-motion-slide-left";
  if (motion === "slide-right") return "kebu-object-motion-slide-right";
  if (motion === "pop") return "kebu-object-motion-pop";
  if (motion === "blur-in") return "kebu-object-motion-blur";
  return "";
}

/**
 * The entrance presets' own `from` keyframe, as an inline style — applied before a scroll-gated
 * entrance has actually triggered, so the element starts genuinely off/hidden (not fully visible
 * in its final state, which would make the later animation invisible/redundant). Ambient presets
 * and "none" return undefined (they don't have a hidden rest state). Kept in sync with the literal
 * `from`/`0%` values in kebu-motion-effects.css's own @keyframes by hand — these are static,
 * deliberately simple constants, not derived at runtime from the stylesheet.
 */
export function layerEntranceRestStyle(motion: LayerMotion | undefined): CSSProperties | undefined {
  if (motion === "fade") return { opacity: 0 };
  if (motion === "rise") return { opacity: 0, translate: "0 24px" };
  if (motion === "slide-left") return { opacity: 0, translate: "34px 0" };
  if (motion === "slide-right") return { opacity: 0, translate: "-34px 0" };
  if (motion === "pop") return { opacity: 0, scale: ".86" };
  if (motion === "blur-in") return { opacity: 0, filter: "blur(12px)" };
  return undefined;
}
