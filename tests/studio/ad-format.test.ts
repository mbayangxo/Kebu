import { describe, expect, it } from "vitest";
import {
  AD_FORMATS,
  AD_PLATFORM_KEYS,
  AD_PLATFORM_SPECS,
  platformSpec,
  platformsForFormat,
  safeZoneRectFor,
} from "@/lib/studio/ad-format";
import { artboardSize } from "@/lib/studio/canvas-document";

describe("Advertising & Campaign Studio — ad format taxonomy", () => {
  it("names exactly the roadmap's ad-format list (§4)", () => {
    expect([...AD_FORMATS].sort()).toEqual(
      ["static", "carousel", "video", "motion", "interactive", "3d", "ugc", "print", "outdoor"].sort(),
    );
  });

  it("every platform's designType is a real Studio artboard size", () => {
    for (const key of AD_PLATFORM_KEYS) {
      const spec = platformSpec(key);
      const size = artboardSize(spec.designType);
      expect(size.width).toBeGreaterThan(0);
      expect(size.height).toBeGreaterThan(0);
    }
  });

  it("platformsForFormat only returns platforms that genuinely declare that format", () => {
    for (const format of AD_FORMATS) {
      const platforms = platformsForFormat(format);
      for (const p of platforms) {
        expect(AD_PLATFORM_SPECS[p].formats).toContain(format);
      }
    }
    expect(platformsForFormat("outdoor")).toEqual(["billboard"]);
    expect(platformsForFormat("print").sort()).toEqual(["print_flyer", "print_poster"].sort());
  });

  it("safeZoneRectFor computes a real inset rectangle strictly inside the artboard", () => {
    for (const key of AD_PLATFORM_KEYS) {
      const spec = platformSpec(key);
      const size = artboardSize(spec.designType);
      const rect = safeZoneRectFor(key);
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(size.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(size.height);
      expect(rect.width).toBeGreaterThan(0);
      expect(rect.height).toBeGreaterThan(0);
    }
  });

  it("instagram_story's safe zone is measurably tighter than a plain feed post (real chrome, not a flat default)", () => {
    const story = safeZoneRectFor("instagram_story");
    const storySize = artboardSize(platformSpec("instagram_story").designType);
    const feed = safeZoneRectFor("instagram_feed");
    const feedSize = artboardSize(platformSpec("instagram_feed").designType);
    const storyShare = (story.width * story.height) / (storySize.width * storySize.height);
    const feedShare = (feed.width * feed.height) / (feedSize.width * feedSize.height);
    expect(storyShare).toBeLessThan(feedShare);
  });
});
