import { notFound } from "next/navigation";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { maylecorOpeningDefinition } from "@/lib/create/maylecor-opening";
import { TEMPLATE_SEEDS } from "@/lib/create/templates-seed";

type Props = { searchParams: Promise<{ page?: string; owner?: string; opening?: string }> };

/** May's real project id (inlined: owner-story is a client module). `?owner=1` renders the owner-only experience. */
const MAY_PROJECT = "c11f9749-2d33-46d1-9649-8d762db4ce25";

/**
 * Dev-only fixture: renders the real May Lècor SiteRenderer output with zero Supabase
 * auth/DB (the template definition is pure source-controlled data), so the actual
 * component tree can be driven by Playwright locally. May's template is
 * `visibility: "owner_portfolio"`, so the normal `/create/templates/preview/[slug]`
 * route 404s it on purpose (see templates-seed.ts / templates-api-merge) — this route
 * must stay non-production-only so it never becomes a second, unguarded way to view it.
 */
export default async function MaylecorFixturePage({ searchParams }: Props) {
  if (process.env.NODE_ENV === "production") notFound();

  const seed = TEMPLATE_SEEDS.find((t) => t.slug === "musician-maylecor-ksendr");
  if (!seed) notFound();

  const { page, owner, opening } = await searchParams;
  const slug = page && seed.definition.pages.some((p) => p.slug === page) ? page : "home";

  const definition = opening === "1" ? maylecorOpeningDefinition() : seed.definition;
  return (
    <div data-fixture="maylecor" data-fixture-page={slug}>
      <SiteRenderer
        definition={definition}
        mode="preview"
        pageSlug={opening === "1" ? "home" : slug}
        siteBase="/create/demo/maylecor-fixture"
        projectId={opening !== "1" && owner === "1" ? MAY_PROJECT : undefined}
      />
    </div>
  );
}
