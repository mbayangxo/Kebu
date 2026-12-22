/**
 * S3 gate — byte-identical HTML: the KCD renderer boundary (kcdRenderDefinition → SiteRenderer)
 * produces exactly today's markup for every corpus site:
 *
 *   Editor / Preview   every page × editDevice Desktop/Tablet/Phone, vs SiteRenderer on 3B's
 *                      buildEditorPreviewDefinition (the Builder canvas)
 *   Published / Live   every page, live mode (all three devices in one DOM, per-device CSS plan), vs
 *                      SiteRenderer on 3B's published snapshot (buildSnapshotFromDb composition →
 *                      validateWebsiteDefinition → loadPublicDeployment's parse), for every site 3B can
 *                      publish, excluding the reported chrome-conflict state (it differs by design, see
 *                      site-chrome-parity.test.ts). Previously also excluded every multi-page site with
 *                      site chrome, which 3B's go-live refused outright ("Duplicate section id:
 *                      kebu-chrome-header") — a real bug (found and fixed via end-to-end verification;
 *                      see lib/create/website-schema.ts's CHROME_SECTION_IDS), so those sites are now
 *                      compared like any other.
 *
 * Each case renders whole multi-page sites, so cases get an explicit time budget (30 s).
 * Catalog products merged into snapshots at publish (project_products) are a publish-time data
 * merge of kcd-1 publishing (S7), not rendering; the corpus has none.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DEVICES } from "@/lib/creative-core";
import { canonicalSiteChrome, kcdRenderDefinition, rowsToDocument, type ProjectRows } from "@/lib/create/kcd-adapter";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { buildDefinitionFromProjectParts, buildEditorPreviewDefinition } from "@/lib/create/editor-definition";
import { applySiteChromeToDefinition, parseSiteChrome } from "@/lib/create/site-chrome";
import { validateWebsiteDefinition, websiteDefinitionSchema, type WebsiteDefinition } from "@/lib/create/website-schema";
import { rowsCorpus } from "./adapter-fixtures";

type Parts = Parameters<typeof buildDefinitionFromProjectParts>;
const SHARD = Number(process.env.KCD_RENDER_SHARD ?? 0);
const SHARDS = Number(process.env.KCD_RENDER_SHARDS ?? 1);

const CORPUS = rowsCorpus().filter(({ rows }, i) => rows.pages.length > 0 && i % SHARDS === SHARD);

const editorHtml = (definition: WebsiteDefinition, pageSlug: string, editDevice: (typeof DEVICES)[number]) =>
  renderToStaticMarkup(createElement(SiteRenderer, { definition, mode: "preview", pageSlug, editor: { editDevice } }));
const liveHtml = (definition: WebsiteDefinition, pageSlug: string) =>
  renderToStaticMarkup(createElement(SiteRenderer, { definition, mode: "live", pageSlug, siteBase: "/sites/parity", projectId: "p" }));

/**
 * 3B's published definition as live renders it (buildSnapshotFromDb composition → schema parse, as
 * validateWebsiteDefinition and loadPublicDeployment do). Null when the snapshot is invalid
 * (adversarial mutations 3B cannot publish).
 */
function threeBLive(rows: ProjectRows): { definition: WebsiteDefinition } | null {
  const base = buildDefinitionFromProjectParts(rows.project as Parts[0], rows.pages as Parts[1], rows.sections as Parts[2]);
  const snapshot = applySiteChromeToDefinition(
    { ...base, theme: (rows.project.theme ?? {}) as WebsiteDefinition["theme"], seo: (rows.project.seo ?? undefined) as WebsiteDefinition["seo"] },
    parseSiteChrome(rows.project.site_chrome),
  );
  const validated = validateWebsiteDefinition(snapshot);
  if (!validated.ok) return null;
  const live = websiteDefinitionSchema.safeParse(JSON.parse(JSON.stringify(validated.data)));
  return live.success ? { definition: live.data } : null;
}

describe("byte-identical HTML — Editor/Preview (every page × Desktop/Tablet/Phone)", { timeout: 30_000 }, () => {
  it.each(CORPUS.map((c) => [c.name, c.rows] as const))("%s", (_name, rows) => {
    const view = kcdRenderDefinition(rowsToDocument(rows).document);
    const ours3b = buildEditorPreviewDefinition(rows.project as Parts[0], rows.pages as Parts[1], rows.sections as Parts[2], parseSiteChrome(rows.project.site_chrome));
    for (const page of ours3b.pages) {
      for (const device of DEVICES) {
        expect(editorHtml(view, page.slug, device), `${page.slug} ${device}`).toBe(editorHtml(ours3b, page.slug, device));
      }
    }
  });
});

describe("byte-identical HTML — Published/Live (every page)", { timeout: 30_000 }, () => {
  const counts = { compared: 0, normalized: 0 };
  it.each(CORPUS.map((c) => [c.name, c.rows] as const))("%s", (name, rows) => {
    const { document } = rowsToDocument(rows);
    const theirs = threeBLive(rows);
    if (!theirs || canonicalSiteChrome(document).conflict) return;
    const view = kcdRenderDefinition(document);
    for (const page of theirs.definition.pages) expect(liveHtml(view, page.slug), page.slug).toBe(liveHtml(theirs.definition, page.slug));
    counts.compared++;
    if (name.endsWith("(normalized)")) counts.normalized++;
  });
  it("compared every template as 3B stores it, and every other snapshot 3B's schema accepts", () => {
    if (SHARDS === 1) {
      expect(counts.normalized, "every schema-normalized template").toBe(128);
      // Includes every multi-page site with site chrome, now that go-live no longer
      // refuses them (see CHROME_SECTION_IDS fix) — previously only the sites 3B's
      // go-live actually accepted were compared this directly.
      expect(counts.compared).toBeGreaterThan(250);
    }
  });
});
