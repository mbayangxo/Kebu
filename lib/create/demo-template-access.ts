import { TEMPLATE_SEEDS, type TemplateSeed } from "./templates-seed";
import { isPortfolioOwnerEmail } from "./portfolio-owner";

/**
 * Who may open /create/demo/{slug}. Public templates: any signed-in user (the
 * middleware already requires sign-in). Owner-portfolio templates (May Lècor,
 * K-Direction, DKLNS, NDAOAN, Mayjor Good and internal demos): only the
 * portfolio owner. Everyone else gets "not found", the same answer as an unknown
 * slug, so the private templates can't be discovered.
 */
export function demoTemplateForViewer(slug: string, viewerEmail: string | null | undefined): TemplateSeed | null {
  const seed = TEMPLATE_SEEDS.find((t) => t.slug === slug);
  if (!seed) return null;
  if (seed.visibility === "owner_portfolio" && !isPortfolioOwnerEmail(viewerEmail)) return null;
  return seed;
}
