import { notFound } from "next/navigation";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { TEMPLATE_SEEDS } from "@/lib/create/templates-seed";

/**
 * Dev-only fixture: May's live home composition (MayStory), which only renders for
 * her published project and hero section, driven by the source-controlled seed.
 * No DB or auth; production 404s it.
 */
// Same ids as owner-story.tsx (mayProject / mayHero). Importing that client module
// into this server page would pull client-only hooks.
const mayProject = "c11f9749-2d33-46d1-9649-8d762db4ce25";
const mayHero = "62ad77aa-2e58-44ba-9efe-bc407ebf0407";

export default function MayHomeFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  const seed = TEMPLATE_SEEDS.find((t) => t.slug === "musician-maylecor-ksendr");
  if (!seed) notFound();
  const definition = structuredClone(seed.definition);
  const home = definition.pages.find((p) => p.slug === "home");
  const hero = home?.sections.find((s) => s.type === "legally-blonde-hero");
  if (!hero) notFound();
  hero.id = mayHero;
  return (
    <div data-fixture="may-home">
      <SiteRenderer definition={definition} mode="live" pageSlug="home" siteBase="/create/demo/may-home-fixture" projectId={mayProject} />
    </div>
  );
}
