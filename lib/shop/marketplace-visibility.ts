import { mergeSiteCommerce } from "@/lib/create/site-commerce";
import { effectiveSiteVisibility, type SiteVisibilityMode } from "@/lib/create/site-visibility";

export function isPublicMarketplaceShop(project: {
  site_visibility: SiteVisibilityMode | null;
  site_password_enabled: boolean;
  site_launch_at: string | null;
  seo: unknown;
}): boolean {
  return effectiveSiteVisibility(project) === "public" &&
    mergeSiteCommerce((project.seo as { commerce?: unknown } | null)?.commerce).shopOpened === true;
}
