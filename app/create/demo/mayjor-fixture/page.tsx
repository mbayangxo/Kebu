import { notFound } from "next/navigation";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { mayjorGoodWebsiteDefinition } from "@/lib/create/mayjor-good-site";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";

type Props = { searchParams: Promise<{ page?: string }> };

/**
 * Dev-only fixture: the For The Mayjor Good starter definition through the real
 * SiteRenderer, with no DB or auth, for Playwright. The template is an owner
 * portfolio, so public template previews 404 it by design; this stays dev-only.
 */
export default async function MayjorFixturePage({ searchParams }: Props) {
  if (process.env.NODE_ENV === "production") notFound();
  const published = validateWebsiteDefinition(mayjorGoodWebsiteDefinition());
  if (!published.ok) notFound();
  const { page } = await searchParams;
  const slug = page && published.data.pages.some((p) => p.slug === page) ? page : "home";
  return (
    <div data-fixture="mayjor" data-fixture-page={slug}>
      <SiteRenderer definition={published.data} mode="preview" pageSlug={slug} siteBase="/create/demo/mayjor-fixture" />
    </div>
  );
}
