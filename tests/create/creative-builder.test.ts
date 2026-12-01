import { describe, expect, it } from "vitest";
import { defaultSectionProps } from "@/lib/create/section-defaults";
import { sectionPropsSchemas, websiteSectionSchema } from "@/lib/create/website-schema";
import { BUILDER_SECTION_CATALOG } from "@/lib/create/builder-section-catalog";

describe("creative sections", () => {
  it.each(["crt-screen", "direction-grid", "editorial-cover"] as const)("can add, validate and hide %s", (type) => {
    expect(BUILDER_SECTION_CATALOG.some((section) => section.type === type)).toBe(true);
    const props = sectionPropsSchemas[type].parse({ ...defaultSectionProps(type), hidden: true, sectionPaddingY: "tight" });
    expect(websiteSectionSchema.parse({ type, props }).props).toEqual(props);
  });

  it.each(["//example.com", "javascript:alert(1)", "/../private"])("rejects non-site destination %s", (entryHref) => {
    expect(sectionPropsSchemas["crt-screen"].safeParse({ ...defaultSectionProps("crt-screen"), entryHref }).success).toBe(false);
  });

  it("accepts generic Builder presentation metadata on top of the content schema instead of rejecting it", () => {
    // sectionPropsForSave (lib/create/section-props-boundary.ts) re-parses a section's full stored
    // props — which can carry Builder-owned keys like minHeightPx/maxWidthPx/builderMotion that are
    // shared by every section type and are not part of this schema's own fields. A strict object here
    // would make any save that also carries one of those fail outright with "Invalid props."
    const withGenericMetadata = {
      ...defaultSectionProps("editorial-cover"),
      minHeightPx: 480,
      maxWidthPx: 960,
      overflow: "hidden",
      builderMotion: { preset: "fade-up", durationMs: 400, delayMs: 0, trigger: "scroll" },
    };
    expect(sectionPropsSchemas["editorial-cover"].safeParse(withGenericMetadata).success).toBe(true);
  });
});
