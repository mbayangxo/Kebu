import { describe, expect, it } from "vitest";
import {
  STICKER_ANIMATIONS,
  stickerAnimationCss,
  stickerAnimationClassName,
} from "@/lib/studio/sticker-animation";

describe("stickerAnimationClassName", () => {
  it("is empty for 'none' and a stable, CSS-safe class name for every other preset", () => {
    expect(stickerAnimationClassName("none")).toBe("");
    for (const anim of STICKER_ANIMATIONS) {
      if (anim === "none") continue;
      expect(stickerAnimationClassName(anim)).toMatch(/^kebu-sticker-anim-[a-z]+$/);
    }
  });
});

describe("stickerAnimationCss", () => {
  it("is empty for 'none'", () => {
    expect(stickerAnimationCss("none")).toBe("");
  });

  it("wraps every real preset in a reduced-motion media query, so motion is off by default when requested", () => {
    for (const anim of STICKER_ANIMATIONS) {
      if (anim === "none") continue;
      const css = stickerAnimationCss(anim);
      expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)/);
      expect(css).toContain("@keyframes");
      expect(css).toContain(stickerAnimationClassName(anim));
    }
  });

  it("clamps an unreasonable duration into a sane range", () => {
    expect(stickerAnimationCss("bounce", { durationMs: 50 })).toMatch(/200ms/);
    expect(stickerAnimationCss("bounce", { durationMs: 50000 })).toMatch(/3000ms/);
  });

  it("loops by default except for 'pop', which plays once", () => {
    expect(stickerAnimationCss("pulse")).toMatch(/infinite/);
    expect(stickerAnimationCss("pop")).not.toMatch(/infinite/);
  });

  it("lets the caller override looping either way", () => {
    expect(stickerAnimationCss("pop", { loop: true })).toMatch(/infinite/);
    expect(stickerAnimationCss("pulse", { loop: false })).not.toMatch(/infinite/);
  });
});
