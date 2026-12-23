import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { contrastRatio, parseColor, readableTextOn } from "@/lib/create/color-contrast";
import { mayjorGoodWebsiteDefinition } from "@/lib/create/mayjor-good-site";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";

const ratio = (bg: string) => contrastRatio(parseColor(bg)!, parseColor(readableTextOn(bg))!);

describe("readable text on brand accents", () => {
  test("light accents get dark text that passes WCAG AA for button text", () => {
    for (const bg of ["#FFE14D", "#F5F5F5", "#FFF", "#9BE7C4", "#FFC0CB", "rgb(250, 220, 120)"]) {
      expect(readableTextOn(bg), bg).toBe("#111111");
      expect(ratio(bg), bg).toBeGreaterThanOrEqual(4.5);
    }
  });
  test("dark and saturated accents keep white text", () => {
    for (const bg of ["#E9006B", "#0A0A0A", "#1A0F14", "#2B3A8C", "#B91C1C"]) {
      expect(readableTextOn(bg), bg).toBe("#FFFFFF");
      expect(ratio(bg), bg).toBeGreaterThanOrEqual(3); // ≥3:1 for large/bold button labels
    }
  });
  test("whichever colour is chosen is always the higher-contrast option", () => {
    for (let v = 0; v <= 255; v += 15) {
      const bg = `rgb(${v}, ${255 - v}, ${(v * 7) % 256})`;
      const chosen = ratio(bg);
      const other = contrastRatio(parseColor(bg)!, parseColor(readableTextOn(bg) === "#FFFFFF" ? "#111111" : "#FFFFFF")!);
      expect(chosen).toBeGreaterThanOrEqual(other);
    }
  });
  test("Kebu orange gets dark text: white on #FF5500 is about 3.2:1 and fails WCAG AA (4.5:1) for this button size", () => {
    expect(contrastRatio(parseColor("#FF5500")!, [255, 255, 255])).toBeLessThan(4.5);
    expect(readableTextOn("#FF5500")).toBe("#111111");
    expect(ratio("#FF5500")).toBeGreaterThanOrEqual(4.5);
  });
  test("unparseable colours keep the previous white text", () => {
    expect(readableTextOn("var(--brand)")).toBe("#FFFFFF");
    expect(readableTextOn(undefined)).toBe("#FFFFFF");
    expect(parseColor("#12345")).toBeNull();
    expect(parseColor("rgb(300, 0, 0)")).toBeNull();
  });
});

describe("newsletter button on a published site", () => {
  const render = (accent: string) => {
    const def = mayjorGoodWebsiteDefinition();
    def.theme.accent = accent;
    const v = validateWebsiteDefinition(def);
    if (!v.ok) throw new Error(v.error);
    return renderToStaticMarkup(createElement(SiteRenderer, { definition: v.data, mode: "live", pageSlug: "updates", siteBase: "" }));
  };
  test("uses the site accent with dark text on a light accent", () => {
    const html = render("#FFE14D");
    expect(html).toContain("--kebu-on-accent:#111111");
    expect(html).toMatch(/background:var\(--kebu-accent, #FF5500\);color:var\(--kebu-on-accent, #FFFFFF\)/);
  });
  test("keeps white text on a dark accent", () => {
    expect(render("#E9006B")).toContain("--kebu-on-accent:#FFFFFF");
  });
});
