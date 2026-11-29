import { describe, expect, it, vi } from "vitest";
import { defaultSectionProps } from "@/lib/create/section-defaults";
import { sectionPropsSchemas, websiteSectionSchema } from "@/lib/create/website-schema";
import { BUILDER_SECTION_CATALOG } from "@/lib/create/builder-section-catalog";
import { ConfirmedDraftSaves } from "@/lib/create/confirmed-draft-saves";

describe("creative sections", () => {
  it.each(["crt-screen", "direction-grid", "editorial-cover"] as const)("can add, validate and hide %s", (type) => {
    expect(BUILDER_SECTION_CATALOG.some((section) => section.type === type)).toBe(true);
    const props = sectionPropsSchemas[type].parse({ ...defaultSectionProps(type), hidden: true, sectionPaddingY: "tight" });
    expect(websiteSectionSchema.parse({ type, props }).props).toEqual(props);
  });

  it.each(["//example.com", "javascript:alert(1)", "/../private"])("rejects non-site destination %s", (entryHref) => {
    expect(sectionPropsSchemas["crt-screen"].safeParse({ ...defaultSectionProps("crt-screen"), entryHref }).success).toBe(false);
  });
});

describe("confirmed draft writes", () => {
  it("serializes writes and never lets an older acknowledgement clear a newer draft", async () => {
    const saves = new ConfirmedDraftSaves<string>();
    let release!: () => void;
    const oldWrite = vi.fn(async (_value: string, current: () => boolean) => {
      await new Promise<void>((resolve) => { release = resolve; });
      expect(current()).toBe(false);
      return true;
    });
    const latest = vi.fn(async (value: string) => value === "new");
    saves.edit("section", "old");
    const first = saves.save("section", oldWrite);
    await vi.waitFor(() => expect(oldWrite).toHaveBeenCalledOnce());
    saves.edit("section", "new");
    const flush = saves.flush((_key, value) => latest(value));
    expect(latest).not.toHaveBeenCalled();
    release();
    await first;
    expect(await flush).toBe(true);
    expect(latest).toHaveBeenCalledWith("new");
  });

  it("keeps a failed save pending until a confirmed retry", async () => {
    const saves = new ConfirmedDraftSaves<string>();
    saves.edit("section", "draft");
    expect(await saves.flush(async () => false)).toBe(false);
    expect(saves.value("section")).toBe("draft");
    expect(await saves.flush(async () => true)).toBe(true);
  });
});
