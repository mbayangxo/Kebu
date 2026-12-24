import { describe, expect, it } from "vitest";
import {
  fallbackStudioVideoPack,
  studioVideoBriefSchema,
} from "@/lib/studio/ai-video";
import { studioCompositionSchema } from "@/lib/studio/composition";

describe("Studio AI-generated video projects (H5) — brief + fallback storyboard", () => {
  it("validates video briefs", () => {
    expect(studioVideoBriefSchema.safeParse({ prompt: "short" }).success).toBe(false);
    const parsed = studioVideoBriefSchema.safeParse({
      prompt: "A short promo for my Dakar skincare brand's new oil",
      businessName: "Baobab Glow",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.sceneCount).toBe(5);
      expect(parsed.data.aspect).toBe("9:16");
    }
    expect(studioVideoBriefSchema.safeParse({ prompt: "Launch my brand", sceneCount: 2 }).success).toBe(false);
    expect(studioVideoBriefSchema.safeParse({ prompt: "Launch my brand", sceneCount: 11 }).success).toBe(false);
    expect(studioVideoBriefSchema.safeParse({ prompt: "Launch my brand", aspect: "not-a-real-aspect" }).success).toBe(false);
  });

  it("builds a real, editable multi-scene storyboard composition — never a generated video file", () => {
    const pack = fallbackStudioVideoPack(
      studioVideoBriefSchema.parse({
        prompt: "I run a Senegalese skincare company and want a short promo for our new oil",
        businessName: "Baobab Glow",
      }),
    );
    expect(pack.usedAi).toBe(false);
    expect(pack.fallback).toBe(true);
    expect(studioCompositionSchema.safeParse(pack.composition).success).toBe(true);
    expect(pack.composition.editMode).toBe("storyboard");
    // One real scene per storyboard entry, each with a real background clip and a real caption clip.
    expect(pack.composition.storyboard.length).toBeGreaterThanOrEqual(4);
    expect(pack.composition.clips.length).toBe(pack.composition.storyboard.length * 2);
    // No fabricated media: every clip is a native designLayer, never a sourceUrl.
    for (const clip of pack.composition.clips) {
      expect(clip.sourceUrl).toBe("");
    }
    // Every scene has a real caption clip with real text, linked back to its scene.
    const captionClips = pack.composition.clips.filter((c) => c.designLayer?.type === "text");
    expect(captionClips).toHaveLength(pack.composition.storyboard.length);
    for (const clip of captionClips) {
      expect(clip.captionText).toBeTruthy();
      expect(clip.designLayer?.text).toBe(clip.captionText);
      expect(clip.sceneId).toBeTruthy();
    }
    // Scenes are laid out sequentially on the timeline with no gaps or overlaps.
    const videoClips = pack.composition.clips.filter((c) => c.designLayer?.type === "rect").sort((a, b) => a.startMs - b.startMs);
    let expectedStart = 0;
    for (const clip of videoClips) {
      expect(clip.startMs).toBe(expectedStart);
      expectedStart += clip.durationMs;
    }
  });

  it("never fabricates specific facts in the fallback — only generic, honest copy plus the owner's own words", () => {
    const pack = fallbackStudioVideoPack(
      studioVideoBriefSchema.parse({
        prompt: "We sell handwoven baskets from artisans in Thies",
        businessName: "Thies Baskets",
      }),
    );
    const allText = pack.composition.clips.map((c) => c.captionText ?? "").join(" ");
    expect(allText).toContain("Thies");
    expect(allText).not.toMatch(/\b\d{2,}%|\$\d|testimonial|client:/i);
  });

  it("gives every clip and scene a distinct, stable id", () => {
    const pack = fallbackStudioVideoPack(
      studioVideoBriefSchema.parse({ prompt: "A generic test brief for id uniqueness checking" }),
    );
    const sceneIds = pack.composition.storyboard.map((s) => s.id);
    expect(new Set(sceneIds).size).toBe(sceneIds.length);
    const clipIds = pack.composition.clips.map((c) => c.id);
    expect(new Set(clipIds).size).toBe(clipIds.length);
  });

  it("sizes the composition to the requested aspect preset", () => {
    const pack = fallbackStudioVideoPack(
      studioVideoBriefSchema.parse({ prompt: "A generic test brief for aspect sizing", aspect: "16:9" }),
    );
    expect(pack.composition.width).toBeGreaterThan(pack.composition.height);
  });
});
