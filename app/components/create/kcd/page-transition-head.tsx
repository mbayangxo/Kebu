import { pageTransitionCss, pageTransitionSchema, type KcdDocument } from "@/lib/creative-core";

/**
 * Opts this page into the browser's own cross-document View Transition for real full-page
 * navigation — never a client-side router or a second animation engine. A real `<meta>` tag
 * placed anywhere in the document (confirmed in a real browser: Chromium honors it even outside
 * `<head>`) plus the page's own `::view-transition-old/new(root)` CSS. Renders nothing at all for
 * an unset or "none" page, so ordinary instant navigation is completely unaffected — this is
 * deliberately NOT placed in `generateMetadata`, to avoid the documented Next.js shallow-merge
 * footgun where a page-level `generateMetadata` can silently drop the layout's own SEO/Open Graph
 * metadata (see app/sites/[subdomain]/page.tsx's comment on exactly that bug class).
 */
export function KcdPageTransitionHead({ nativeDocument, pageSlug }: { nativeDocument?: KcdDocument; pageSlug: string }) {
  const page = nativeDocument?.pages.find((p) => p.slug === pageSlug);
  const parsed = pageTransitionSchema.safeParse(page?.pageTransition);
  if (!parsed.success || parsed.data.kind === "none") return null;
  return (
    <>
      <meta name="view-transition" content="same-origin" />
      <style dangerouslySetInnerHTML={{ __html: pageTransitionCss(parsed.data) }} />
    </>
  );
}
