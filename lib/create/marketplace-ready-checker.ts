/**
 * Marketplace Ready checker — a static, deterministic quality/publish-readiness
 * analyzer over a saved `WebsiteDefinition`. KEBU-owned standards, not Amazon's
 * marketplace policy copied in: this walks the site's own saved structure for
 * concrete defects (broken internal links, missing media, dangling responsive
 * references, missing alt text, missing SEO/social metadata, oversized inline
 * assets, possible leaked secrets, a 3D camera/motion or video-trim setting with
 * nothing attached to it) and reports them with a plain-language fix.
 *
 * This never changes the customer's project. The customer reviews and fixes
 * manually, or can ask Kebu AI to resolve `aiFixable` issues — never silently.
 *
 * Deliberately NOT covered here (needs a real browser, not a schema walk):
 * actual overlapping-element layout, real image resolution/pixel dimensions,
 * true network-dead-link probing, real page-weight/loading time. Those need a
 * rendered-page auditor (future work) and are tracked separately so this
 * module is never mistaken for that.
 */
import type { WebsiteDefinition } from "./website-schema";

export type MarketplaceReadyCategory =
  | "links"
  | "media"
  | "accessibility"
  | "responsive"
  | "performance"
  | "seo"
  | "security"
  | "animation";

export type MarketplaceReadySeverity = "blocker" | "warning";

export type MarketplaceReadyIssue = {
  /** Stable, dedupe-safe id: category:page:section[:index]:field */
  id: string;
  category: MarketplaceReadyCategory;
  severity: MarketplaceReadySeverity;
  pageSlug: string;
  sectionId?: string;
  sectionType?: string;
  /** Plain-language description of what's wrong. */
  message: string;
  /** Plain-language, actionable suggestion for fixing it. */
  fix: string;
  /** Whether Kebu AI could plausibly resolve this if the customer asks it to. Never auto-applied. */
  aiFixable: boolean;
};

export type MarketplaceReadyReport = {
  /** True only when there are zero blockers. Warnings do not block publishing. */
  ready: boolean;
  /** 0–100. 100 minus 8 per blocker and 2 per warning, floored at 0. */
  score: number;
  issues: MarketplaceReadyIssue[];
  byCategory: Record<MarketplaceReadyCategory, { blockers: number; warnings: number }>;
  totals: { blockers: number; warnings: number };
};

const SYSTEM_ROUTES = new Set([
  "/", "/cart", "/checkout", "/account", "/login", "/signup", "/search", "/contact",
]);

const MAX_INLINE_ASSET_CHARS = 200_000; // ~150KB decoded; data URIs bloat JSON payload and first paint
const LARGE_GALLERY_WARN = 48; // half of the schema's max of 96

const HREF_KEY = /href$/i;
const SECRET_PATTERNS = [
  /sk-[A-Za-z0-9]{20,}/, // OpenAI/Anthropic-style secret key
  /AIza[0-9A-Za-z_-]{30,}/, // Google API key
  /service_role/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const IMAGE_FIELD = /(^src$|image$|Image$|^logoUrl$|^backgroundImage$|^heroImage$|^ogImageUrl$|^faviconUrl$|^foreground$)/;
const VIDEO_FIELD = /(^videoSrc$|video.*[Ss]rc$|^src$)/;

function newIssueId(parts: (string | number | undefined)[]): string {
  return parts.filter((p) => p !== undefined && p !== "").join(":");
}

function categoryBucket(): Record<MarketplaceReadyCategory, { blockers: number; warnings: number }> {
  return {
    links: { blockers: 0, warnings: 0 },
    media: { blockers: 0, warnings: 0 },
    accessibility: { blockers: 0, warnings: 0 },
    responsive: { blockers: 0, warnings: 0 },
    performance: { blockers: 0, warnings: 0 },
    seo: { blockers: 0, warnings: 0 },
    security: { blockers: 0, warnings: 0 },
    animation: { blockers: 0, warnings: 0 },
  };
}

/** Walks a section's `props` tree (objects + arrays only — matches the schema's own shapes). */
function walkProps(
  value: unknown,
  path: (string | number)[],
  visit: (key: string | number, value: unknown, path: (string | number)[]) => void,
): void {
  if (Array.isArray(value)) {
    value.forEach((item, i) => {
      visit(i, item, path);
      walkProps(item, [...path, i], visit);
    });
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      visit(k, v, path);
      walkProps(v, [...path, k], visit);
    }
  }
}

function pathLabel(path: (string | number)[]): string {
  let out = "";
  for (const p of path) {
    if (typeof p === "number") out += `[${p}]`;
    else out += out ? `.${p}` : p;
  }
  return out;
}

/** Static publish-readiness analysis. No network calls; safe to run in tests and in CI. */
export function checkMarketplaceReadiness(definition: WebsiteDefinition): MarketplaceReadyReport {
  const issues: MarketplaceReadyIssue[] = [];
  const pageSlugs = new Set(definition.pages.map((p) => p.slug));
  const knownRoutes = new Set<string>([...SYSTEM_ROUTES, ...[...pageSlugs].map((s) => (s === "home" ? "/" : `/${s}`))]);

  for (const page of definition.pages) {
    const sectionIds = new Set(
      page.sections.map((s) => s.id).filter((id): id is string => typeof id === "string" && id.length > 0),
    );
    let mainLandmarkCount = 0;

    for (const section of page.sections) {
      const sectionId = section.id;
      const sectionType = section.type;

      if (section.a11y?.landmark === "main") mainLandmarkCount += 1;

      walkProps(section.props, [], (key, value, path) => {
        const field = String(key);
        const fullPath = pathLabel([...path, key]);

        // LINKS — broken internal references
        if (HREF_KEY.test(field) && typeof value === "string" && value.trim()) {
          const href = value.trim();
          if (href.startsWith("/") && !href.startsWith("//")) {
            const bare = href.split(/[?#]/)[0];
            if (!knownRoutes.has(bare)) {
              issues.push({
                id: newIssueId(["links", page.slug, sectionId, fullPath]),
                category: "links",
                severity: "blocker",
                pageSlug: page.slug,
                sectionId,
                sectionType,
                message: `"${fullPath}" in the ${sectionType} section links to "${href}", which is not one of this site's pages.`,
                fix: `Point it at an existing page, or create a page at "${bare}" if it's meant to exist.`,
                aiFixable: true,
              });
            }
          } else if (/^http:\/\//i.test(href)) {
            issues.push({
              id: newIssueId(["security", page.slug, sectionId, fullPath]),
              category: "security",
              severity: "warning",
              pageSlug: page.slug,
              sectionId,
              sectionType,
              message: `"${fullPath}" in the ${sectionType} section links to an insecure "http://" address.`,
              fix: "Use the site's own https:// link, or the destination's https address if it has one.",
              aiFixable: false,
            });
          }
        }

        // MEDIA — missing images/videos. `src` is shared by gallery images and the legacy
        // single-video field, so only treat it as an image field outside video sections.
        const isImageField = IMAGE_FIELD.test(field) && !(field === "src" && sectionType === "video");
        if (typeof value === "string" && isImageField && value.trim() === "") {
          // Gallery items with no image at all render as a broken tile; other empty image
          // fields (e.g. an optional accent logo) are a softer, non-blocking gap.
          const isGalleryItemSrc = field === "src" && sectionType === "gallery";
          issues.push({
            id: newIssueId(["media", page.slug, sectionId, fullPath]),
            category: "media",
            severity: isGalleryItemSrc ? "blocker" : "warning",
            pageSlug: page.slug,
            sectionId,
            sectionType,
            message: `"${fullPath}" in the ${sectionType} section has no image.`,
            fix: "Upload or choose an image for this spot, or remove it if it isn't needed.",
            aiFixable: true,
          });
        }
        if (typeof value === "string" && VIDEO_FIELD.test(field) && value.trim() === "" && sectionType === "video") {
          issues.push({
            id: newIssueId(["media", page.slug, sectionId, fullPath]),
            category: "media",
            severity: "warning",
            pageSlug: page.slug,
            sectionId,
            sectionType,
            message: `"${fullPath}" in the ${sectionType} section has no video source.`,
            fix: "Upload a video, or remove this video block.",
            aiFixable: false,
          });
        }

        // PERFORMANCE — oversized inline (data:) assets
        if (typeof value === "string" && value.startsWith("data:") && value.length > MAX_INLINE_ASSET_CHARS) {
          issues.push({
            id: newIssueId(["performance", page.slug, sectionId, fullPath]),
            category: "performance",
            severity: "blocker",
            pageSlug: page.slug,
            sectionId,
            sectionType,
            message: `"${fullPath}" in the ${sectionType} section embeds a large asset directly in the page data (about ${Math.round(value.length / 1024)} KB), which slows every visit.`,
            fix: "Upload the file as a regular asset instead of pasting it in — the Builder's asset library serves it efficiently.",
            aiFixable: false,
          });
        }

        // SECURITY — leaked secrets pasted into content by mistake
        if (typeof value === "string" && value.length > 12 && SECRET_PATTERNS.some((re) => re.test(value))) {
          issues.push({
            id: newIssueId(["security", page.slug, sectionId, fullPath]),
            category: "security",
            severity: "blocker",
            pageSlug: page.slug,
            sectionId,
            sectionType,
            message: `"${fullPath}" in the ${sectionType} section looks like it contains an API key or private credential.`,
            fix: "Remove it from the page content and rotate the credential if it was ever live — site content is public.",
            aiFixable: false,
          });
        }
      });

      // Gallery items get precise, paired src/alt handling here rather than through the
      // generic key walk above, so "no alt" is only raised when there's an actual image to
      // describe (an empty item already gets the "missing image" issue on its own).
      if (sectionType === "gallery") {
        const items = (section.props as {
          items?: { src?: unknown; alt?: unknown; modelUrl?: unknown; camera?: unknown; objectMotion?: unknown; videoSrc?: unknown; clipIn?: unknown; clipOut?: unknown }[];
        } | undefined)?.items;
        if (Array.isArray(items)) {
          items.forEach((item, i) => {
            const src = typeof item?.src === "string" ? item.src.trim() : "";
            const alt = typeof item?.alt === "string" ? item.alt.trim() : "";
            if (src && !alt) {
              issues.push({
                id: newIssueId(["accessibility", page.slug, sectionId, `items[${i}].alt`]),
                category: "accessibility",
                severity: "warning",
                pageSlug: page.slug,
                sectionId,
                sectionType,
                message: `Image ${i + 1} in the ${sectionType} section has no alt text, so screen reader visitors can't tell what it shows.`,
                fix: "Describe the image in a few words — what it shows, not \"image of\".",
                aiFixable: true,
              });
            }

            // ANIMATION — a 3D camera path or object motion only does anything once a
            // model is attached (see lib/create/model-camera.ts, read by both the OBJ and
            // glTF stages); without one it's a setting that silently does nothing.
            const modelUrl = typeof item?.modelUrl === "string" ? item.modelUrl.trim() : "";
            if (!modelUrl && (typeof item?.camera === "string" || typeof item?.objectMotion === "string")) {
              issues.push({
                id: newIssueId(["animation", page.slug, sectionId, `items[${i}].camera`]),
                category: "animation",
                severity: "blocker",
                pageSlug: page.slug,
                sectionId,
                sectionType,
                message: `Image ${i + 1} in the ${sectionType} section has a 3D camera move or object motion set, but no 3D model — the motion never plays.`,
                fix: "Add a 3D model (.glb/.gltf/.obj) to this item, or remove the camera/motion setting.",
                aiFixable: true,
              });
            }

            // A clip trim only means something once there's a video to trim.
            const videoSrc = typeof item?.videoSrc === "string" ? item.videoSrc.trim() : "";
            if (!videoSrc && (typeof item?.clipIn === "number" || typeof item?.clipOut === "number")) {
              issues.push({
                id: newIssueId(["animation", page.slug, sectionId, `items[${i}].clip`]),
                category: "animation",
                severity: "warning",
                pageSlug: page.slug,
                sectionId,
                sectionType,
                message: `Image ${i + 1} in the ${sectionType} section has a video trim set, but no video — it has no effect.`,
                fix: "Add a video to this item, or remove the trim setting.",
                aiFixable: true,
              });
            }
          });
          // PERFORMANCE — very large galleries
          if (items.length > LARGE_GALLERY_WARN) {
            issues.push({
              id: newIssueId(["performance", page.slug, sectionId, "items"]),
              category: "performance",
              severity: "warning",
              pageSlug: page.slug,
              sectionId,
              sectionType,
              message: `This gallery has ${items.length} items, which can slow the page on mobile connections.`,
              fix: "Split it across pages, or trim it to the strongest items.",
              aiFixable: false,
            });
          }
        }
      }

      // Plain "image" sections have the same src/alt pairing as a gallery item, but
      // aren't nested in an items array, so the generic key walk above (which flags a
      // missing image) needs this separate, precise check for a present-but-undescribed one.
      if (sectionType === "image") {
        const props = section.props as { src?: unknown; alt?: unknown } | undefined;
        const src = typeof props?.src === "string" ? props.src.trim() : "";
        const alt = typeof props?.alt === "string" ? props.alt.trim() : "";
        if (src && !alt) {
          issues.push({
            id: newIssueId(["accessibility", page.slug, sectionId, "alt"]),
            category: "accessibility",
            severity: "warning",
            pageSlug: page.slug,
            sectionId,
            sectionType,
            message: `The image in this ${sectionType} section has no alt text, so screen reader visitors can't tell what it shows.`,
            fix: "Describe the image in a few words — what it shows, not \"image of\".",
            aiFixable: true,
          });
        }
      }
    }

    if (mainLandmarkCount > 1) {
      issues.push({
        id: newIssueId(["accessibility", page.slug, "main-landmark"]),
        category: "accessibility",
        severity: "warning",
        pageSlug: page.slug,
        message: `The "${page.slug}" page marks ${mainLandmarkCount} sections as the main landmark; assistive tech expects exactly one.`,
        fix: "Keep landmark: \"main\" on only one section per page.",
        aiFixable: true,
      });
    }

    // RESPONSIVE — dangling section references in device layouts
    const layouts = page.deviceLayouts;
    for (const device of ["tablet", "mobile"] as const) {
      const layout = layouts?.[device];
      if (!layout) continue;
      for (const field of ["sectionOrder", "hiddenSections"] as const) {
        for (const id of layout[field] ?? []) {
          if (!sectionIds.has(id)) {
            issues.push({
              id: newIssueId(["responsive", page.slug, device, field, id]),
              category: "responsive",
              severity: "blocker",
              pageSlug: page.slug,
              message: `The "${page.slug}" page's ${device} layout refers to a section ("${id}") that no longer exists.`,
              fix: "Reopen this page's responsive settings and remove the stale reference, or re-add the section.",
              aiFixable: true,
            });
          }
        }
      }
    }
  }

  // SEO — site-wide metadata completeness
  const seo = definition.seo;
  if (!seo) {
    issues.push({
      id: "seo:site:missing",
      category: "seo",
      severity: "warning",
      pageSlug: definition.pages[0]?.slug ?? "",
      message: "This site has no SEO settings configured — search engines and social shares fall back to generic defaults.",
      fix: "Open SEO settings and set a title, description and social share image.",
      aiFixable: true,
    });
  } else {
    if (!seo.metaTitle.trim()) {
      issues.push({ id: "seo:site:metaTitle", category: "seo", severity: "blocker", pageSlug: "", message: "No SEO title is set.", fix: "Add a short, specific title — this is what shows in search results and browser tabs.", aiFixable: true });
    }
    if (!seo.metaDescription.trim()) {
      issues.push({ id: "seo:site:metaDescription", category: "seo", severity: "warning", pageSlug: "", message: "No SEO description is set.", fix: "Add a one- or two-sentence description — it's what shows under the title in search results.", aiFixable: true });
    } else if (seo.metaDescription.length > 160) {
      issues.push({ id: "seo:site:metaDescriptionLong", category: "seo", severity: "warning", pageSlug: "", message: `The SEO description is ${seo.metaDescription.length} characters; search engines usually truncate past ~160.`, fix: "Shorten it to the most important sentence.", aiFixable: true });
    }
    if (!seo.ogImageUrl.trim()) {
      issues.push({ id: "seo:site:ogImage", category: "seo", severity: "warning", pageSlug: "", message: "No social share image is set — links to this site show a blank preview card on social apps and chat.", fix: "Add a social share image (about 1200×630px works best).", aiFixable: true });
    }
    if (!seo.faviconUrl.trim()) {
      issues.push({ id: "seo:site:favicon", category: "seo", severity: "warning", pageSlug: "", message: "No favicon is set.", fix: "Upload a small square logo as the site's favicon.", aiFixable: true });
    }
  }

  const byCategory = categoryBucket();
  let blockers = 0;
  let warnings = 0;
  for (const issue of issues) {
    byCategory[issue.category][issue.severity === "blocker" ? "blockers" : "warnings"] += 1;
    if (issue.severity === "blocker") blockers += 1;
    else warnings += 1;
  }

  return {
    ready: blockers === 0,
    score: Math.max(0, 100 - blockers * 8 - warnings * 2),
    issues,
    byCategory,
    totals: { blockers, warnings },
  };
}
