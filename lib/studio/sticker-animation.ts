/**
 * Reduced-motion-safe animated reactions for a Sticker Studio sticker. Every preset is
 * wrapped in `@media (prefers-reduced-motion: no-preference)`, so a visitor who has
 * asked for less motion always sees the sticker's plain, final pose — same convention
 * the rest of this codebase already uses for scroll/scene motion (lib/create/motion-core.ts,
 * SceneStudio's reduced-motion handling), applied here to a standalone sticker.
 */

export const STICKER_ANIMATIONS = ["none", "bounce", "wiggle", "pulse", "pop", "spin", "wave"] as const;
export type StickerAnimation = (typeof STICKER_ANIMATIONS)[number];

const KEYFRAMES: Record<Exclude<StickerAnimation, "none">, string> = {
  bounce: `0%,100%{transform:translateY(0)}30%{transform:translateY(-14%)}50%{transform:translateY(0)}65%{transform:translateY(-6%)}80%{transform:translateY(0)}`,
  wiggle: `0%,100%{transform:rotate(0deg)}20%{transform:rotate(-8deg)}40%{transform:rotate(7deg)}60%{transform:rotate(-5deg)}80%{transform:rotate(4deg)}`,
  pulse: `0%,100%{transform:scale(1)}50%{transform:scale(1.12)}`,
  pop: `0%{transform:scale(0.4);opacity:0}60%{transform:scale(1.08);opacity:1}100%{transform:scale(1);opacity:1}`,
  spin: `0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}`,
  wave: `0%,100%{transform:rotate(0deg)}15%{transform:rotate(14deg)}30%{transform:rotate(-10deg)}45%{transform:rotate(12deg)}60%{transform:rotate(-6deg)}75%{transform:rotate(4deg)}`,
};

const DEFAULT_DURATION_MS: Record<Exclude<StickerAnimation, "none">, number> = {
  bounce: 900,
  wiggle: 700,
  pulse: 1100,
  pop: 420,
  spin: 1400,
  wave: 900,
};

export function stickerAnimationClassName(animation: StickerAnimation): string {
  return animation === "none" ? "" : `kebu-sticker-anim-${animation}`;
}

/**
 * A `<style>`-safe CSS block (one @keyframes + one class), or "" for "none". `durationMs`
 * is clamped to a sane, non-jarring range; `loop` controls whether it repeats or plays once
 * (e.g. "pop" reads better once, "pulse"/"spin" read better looping).
 */
export function stickerAnimationCss(animation: StickerAnimation, options: { durationMs?: number; loop?: boolean } = {}): string {
  if (animation === "none") return "";
  const durationMs = Math.min(3000, Math.max(200, options.durationMs ?? DEFAULT_DURATION_MS[animation]));
  const shouldLoop = options.loop ?? (animation !== "pop");
  const iteration = shouldLoop ? "infinite" : "1";
  const className = stickerAnimationClassName(animation);
  return `@media (prefers-reduced-motion: no-preference) {
  @keyframes ${className} { ${KEYFRAMES[animation]} }
  .${className} { animation: ${className} ${durationMs}ms ease-in-out ${iteration}; transform-origin: 50% 50%; }
}`;
}
