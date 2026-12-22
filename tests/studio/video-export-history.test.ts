import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression: studio_video_exports (migration 20261129190000) is a real, RLS-scoped table
 * that GET /api/studio/video/[id]/export already reads back — durable output_url (a public
 * storage URL, not a short-lived signed link), status, warnings and error, newest first. But
 * the Studio video editor only ever called the export route's POST (render-and-download-once);
 * nothing fetched the GET history, so a creator who left the page lost every past render: no
 * re-download link, no visibility into why an earlier render failed. Written, never read — same
 * class of gap as the Nov 30 employer_review_events / liguey_ai_usage fix.
 */
describe("Studio video render — export history is actually surfaced", () => {
  const api = readFileSync(join(process.cwd(), "app/api/studio/video/[id]/export/route.ts"), "utf8");
  const page = readFileSync(join(process.cwd(), "app/studio/video/[id]/page.tsx"), "utf8");

  it("the export route still exposes a real GET history endpoint backed by studio_video_exports", () => {
    expect(api).toContain("export async function GET(");
    expect(api).toContain("studio_video_exports");
  });

  it("the editor fetches that history on load and again after every render attempt", () => {
    expect(page).toContain("loadExportHistory");
    expect(page).toMatch(/fetch\(`\/api\/studio\/video\/\$\{projectId\}\/export`,\s*\{\s*credentials:\s*"include"\s*\}\)/);
    // Refreshed in the render flow's finally — so it updates whether the render succeeded or failed.
    expect(page).toMatch(/finally\s*\{\s*setRenderBusy\(false\);\s*loadExportHistory\(\);/);
  });

  it("renders a visible, re-downloadable history list, including failure reasons", () => {
    expect(page).toContain("exportHistory");
    expect(page).toContain("Past exports");
    expect(page).toContain("No server renders yet for this project.");
    // Each row can re-download a completed render and shows the stored error for a failed one.
    expect(page).toMatch(/e\.downloadUrl[\s\S]{0,80}download/);
    expect(page).toContain("e.status === \"failed\" && e.error");
  });
});
