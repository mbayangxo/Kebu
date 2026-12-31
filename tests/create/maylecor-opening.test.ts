import { describe, expect, it } from "vitest";
import { maylecorOpeningDefinition } from "@/lib/create/maylecor-opening";
import { sectionPropsSchemas, validateWebsiteDefinition } from "@/lib/create/website-schema";
import { maylecorScrollTransform } from "@/lib/create/maylecor-cutout-motion";

describe("May Lècor opening document", () => {
  it("keeps the portrait, skyline, and titles separately editable in the saved schema", () => {
    const definition = maylecorOpeningDefinition();
    expect(validateWebsiteDefinition(definition).ok).toBe(true);
    const section = definition.pages[0]!.sections[0]!;
    const props = sectionPropsSchemas["legally-blonde-hero"].parse(section.props);
    expect(props.extraCutouts.find(({ id }) => id === "may-standing")?.outline?.enabled).toBe(true);
    expect(props.extraCutouts.filter(({ kind }) => kind === "text").map(({ text }) => text))
      .toEqual(["MAY LÈCOR", "Music from New York", "MUSIC IN MOTION"]);
    expect(props.layerScroll?.manhattan?.y).toBeLessThan(props.layerScroll?.["may-standing"]?.y ?? 0);
    expect(props.deviceOverrides?.mobile?.layerPositions).toHaveProperty("may-standing");
  });

  it("scales the authored title travel to the viewport", () => {
    const travel = { x: -600, y: -300 };
    expect(maylecorScrollTransform("artist-name", 0, 0, travel, 400)).toBe("");
    expect(maylecorScrollTransform("artist-name", 1, 0, travel, 400)).toBe("translate3d(-200px, -100px, 0)");
  });
});
