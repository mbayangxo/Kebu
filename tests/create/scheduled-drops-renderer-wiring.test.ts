/**
 * Proves the "scheduled-drops" section type (ledger D29 — the universal recurring-launch /
 * content-drop mechanism) actually renders on the live site through the real SiteRenderer, with
 * real status badges computed from real dates — not just that its schema/catalog entry exists in
 * isolation (the same class of gap `countdown-social-proof-reviews-renderer-wiring.test.ts` named
 * for its own three section types).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { buildEditorPreviewDefinition } from "@/lib/create/editor-definition";
import { defaultSectionProps } from "@/lib/create/section-defaults";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const SECTION_ID = "cccccccc-0000-4000-8000-000000000001";

function render(propsPatch: Record<string, unknown> = {}) {
  const definition = buildEditorPreviewDefinition(
    { title: "Scheduled drops fixture" },
    [{ id: PAGE_ID, slug: "home", title: "Home", sort_order: 0 }],
    [{ id: SECTION_ID, page_id: PAGE_ID, section_type: "scheduled-drops", sort_order: 0, props: { ...defaultSectionProps("scheduled-drops"), ...propsPatch } }],
    null,
  );
  return renderToStaticMarkup(createElement(SiteRenderer, { definition, mode: "preview", pageSlug: "home" }));
}

describe("scheduled-drops — SiteRenderer wiring", () => {
  it("does not fall through to the old default:null behavior", () => {
    expect(render().trim().length).toBeGreaterThan(0);
  });

  it("renders the saved heading and the default drop's title", () => {
    const html = render({ heading: "Artist launches" });
    expect(html).toContain("Artist launches");
    expect(html).toContain("Next drop");
  });

  it("badges a future one-off drop as upcoming, not live", () => {
    const html = render({
      items: [{ id: "a", title: "Future single", revealAt: new Date(Date.now() + 5 * 86400000).toISOString(), recurrence: "none" }],
      upcomingLabel: "Soon",
    });
    expect(html).toContain("Future single");
    expect(html).toContain("Soon");
    expect(html).not.toContain("Out now");
  });

  it("badges a just-passed one-off drop as live", () => {
    const html = render({
      items: [{ id: "a", title: "Fresh release", revealAt: new Date(Date.now() - 3600000).toISOString(), recurrence: "none" }],
      liveLabel: "Out now",
    });
    expect(html).toContain("Fresh release");
    expect(html).toContain("Out now");
  });

  it("a recurring drop whose last cycle finished 3 days ago reads as upcoming again (the next cycle), not stuck live", () => {
    // Deterministic regardless of the real run date: the most recent weekly occurrence lands
    // exactly 3 days ago (comfortably past the 48h live window), so the next one is upcoming.
    const base = new Date(Date.now() - 3 * 86400000).toISOString();
    const html = render({
      items: [{ id: "a", title: "Weekly show", revealAt: base, recurrence: "weekly" }],
      upcomingLabel: "This week",
    });
    expect(html).toContain("Weekly show");
    expect(html).toContain("This week");
    expect(html).not.toContain("Out now");
  });

  it("sorts a live drop ahead of an upcoming one in the rendered output", () => {
    const html = render({
      items: [
        { id: "later", title: "Later Drop", revealAt: new Date(Date.now() + 5 * 86400000).toISOString(), recurrence: "none" },
        { id: "now", title: "Now Drop", revealAt: new Date(Date.now() - 3600000).toISOString(), recurrence: "none" },
      ],
    });
    expect(html.indexOf("Now Drop")).toBeLessThan(html.indexOf("Later Drop"));
  });
});
