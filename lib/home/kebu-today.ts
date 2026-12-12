import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveSiteVisibility, type SiteVisibilityMode } from "@/lib/create/site-visibility";
import { mergeSiteCommerce } from "@/lib/create/site-commerce";
import { kebuSitePreviewPath } from "@/lib/create/site-urls";
import { reviewedEmployerIds } from "@/lib/liguey/employer-safety";

/**
 * "New on Kebu today" / "Trending" dashboard widget — real, platform-wide
 * signals only, aggregated with a service-role client (the same reach
 * /api/public/shop/browse and /api/public/liguey/listings already use for
 * their own public, cross-tenant reads). Nothing here is fabricated: every
 * row is a real published project, a real published+reviewed job listing,
 * or a real opportunities row, and "trending" for jobs is the real count of
 * non-withdrawn job_applications rows — never an invented engagement number.
 */

const SHOP_SCAN_LIMIT = 60;
const JOB_SCAN_LIMIT = 150;
const OPPORTUNITY_SCAN_LIMIT = 24;
export const MAX_TRENDING_ITEMS = 6;

export type TrendingShop = {
  id: string;
  title: string;
  category: string | null;
  href: string;
  publishedAt: string | null;
};

export type TrendingJob = {
  id: string;
  publicId: string;
  title: string;
  employerName: string;
  location: string;
  locationType: string;
  applicationCount: number;
  href: string;
};

export type TrendingOpportunity = {
  id: string;
  title: string;
  type: string;
  country: string;
  createdAt: string;
  href: string;
};

export type KebuTodaySummary = {
  shops: TrendingShop[];
  jobs: TrendingJob[];
  /** "applications" when at least one shown job has a real application count; "newest" when none do yet (never a fake count). */
  jobsBasis: "applications" | "newest";
  opportunities: TrendingOpportunity[];
  generatedAt: string;
};

type ProjectScanRow = {
  id: string;
  title: string | null;
  category: string | null;
  subdomain: string | null;
  site_visibility: SiteVisibilityMode | null;
  site_password_enabled: boolean | null;
  site_launch_at: string | null;
  seo: unknown;
  published_at: string | null;
};

async function loadTrendingShops(admin: SupabaseClient): Promise<TrendingShop[]> {
  const { data, error } = await admin
    .from("projects")
    .select("id, title, category, subdomain, site_visibility, site_password_enabled, site_launch_at, seo, published_at")
    .eq("project_type", "website")
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(SHOP_SCAN_LIMIT);

  if (error || !data) return [];

  const rows = data as ProjectScanRow[];
  const open = rows.filter((row) => {
    if (!row.subdomain) return false;
    const visible =
      effectiveSiteVisibility({
        site_visibility: row.site_visibility,
        site_password_enabled: Boolean(row.site_password_enabled),
        site_launch_at: row.site_launch_at,
      }) === "public";
    if (!visible) return false;
    const commerce = mergeSiteCommerce((row.seo as { commerce?: unknown } | null)?.commerce);
    return commerce.shopOpened === true;
  });

  return open.slice(0, MAX_TRENDING_ITEMS).map((row) => ({
    id: row.id,
    title: row.title?.trim() || "Kebu Shop store",
    category: row.category?.trim() || null,
    href: kebuSitePreviewPath(row.subdomain) ?? "/shop/browse",
    publishedAt: row.published_at,
  }));
}

type JobListingScanRow = {
  id: string;
  business_id: string;
  public_id: string;
  title: string;
  location: string | null;
  location_type: string;
  updated_at: string;
};

async function loadTrendingJobs(admin: SupabaseClient): Promise<{ jobs: TrendingJob[]; basis: "applications" | "newest" }> {
  const { data: listings, error } = await admin
    .from("job_listings")
    .select("id, business_id, public_id, title, location, location_type, updated_at")
    .eq("status", "published")
    .order("updated_at", { ascending: false })
    .limit(JOB_SCAN_LIMIT);

  if (error || !listings || listings.length === 0) return { jobs: [], basis: "newest" };

  const rows = listings as JobListingScanRow[];
  const businessIds = [...new Set(rows.map((row) => row.business_id))];

  // Mirror the public listing route's visibility rule exactly: a listing is
  // only real/public once its employer has passed Liguey's employer review.
  const approved = await reviewedEmployerIds(admin, businessIds);
  if (approved.error) return { jobs: [], basis: "newest" };

  const visible = rows.filter((row) => approved.ids.has(row.business_id));
  if (visible.length === 0) return { jobs: [], basis: "newest" };

  const { data: businesses } = await admin
    .from("businesses")
    .select("id, legal_name, trading_name")
    .in("id", businessIds);
  const businessById = new Map(
    (businesses ?? []).map((b: { id: string; legal_name: string; trading_name: string | null }) => [b.id, b]),
  );

  const listingIds = visible.map((row) => row.id);
  const { data: applications } = await admin
    .from("job_applications")
    .select("listing_id, status")
    .in("listing_id", listingIds);

  const countByListing = new Map<string, number>();
  for (const app of (applications ?? []) as { listing_id: string; status: string }[]) {
    if (app.status === "withdrawn") continue;
    countByListing.set(app.listing_id, (countByListing.get(app.listing_id) ?? 0) + 1);
  }

  const withCounts = visible.map((row) => ({ row, count: countByListing.get(row.id) ?? 0 }));
  const trending = withCounts.filter((entry) => entry.count > 0).sort((a, b) => b.count - a.count);
  // Only genuinely trending (real applications > 0) items are ranked by
  // count. If nothing has a real application yet, fall back to the newest
  // published listings in their existing recency order — honestly labeled
  // "newest", never a manufactured application count.
  const chosen = trending.length > 0 ? trending : withCounts;
  const basis: "applications" | "newest" = trending.length > 0 ? "applications" : "newest";

  const jobs = chosen.slice(0, MAX_TRENDING_ITEMS).map(({ row, count }) => {
    const business = businessById.get(row.business_id);
    return {
      id: row.id,
      publicId: row.public_id,
      title: row.title,
      employerName: business?.trading_name || business?.legal_name || "Kebu business",
      location: row.location?.trim() || "",
      locationType: row.location_type,
      applicationCount: count,
      href: `/j/${row.public_id}`,
    };
  });

  return { jobs, basis };
}

type OpportunityScanRow = {
  id: string;
  title: string;
  type: string;
  country: string;
  verified_status: string | null;
  created_at: string;
};

async function loadNewOpportunities(admin: SupabaseClient): Promise<TrendingOpportunity[]> {
  const { data, error } = await admin
    .from("opportunities")
    .select("id, title, type, country, verified_status, created_at")
    .order("created_at", { ascending: false })
    .limit(OPPORTUNITY_SCAN_LIMIT);

  if (error || !data) return [];

  const rows = data as OpportunityScanRow[];
  const live = rows.filter((row) => row.verified_status !== "expired");

  return live.slice(0, MAX_TRENDING_ITEMS).map((row) => ({
    id: row.id,
    title: row.title,
    type: row.type,
    country: row.country,
    createdAt: row.created_at,
    href: `/opportunity/${row.id}`,
  }));
}

/** Aggregate real "new/trending on Kebu" signals for the home dashboard widget. */
export async function loadKebuToday(admin: SupabaseClient): Promise<KebuTodaySummary> {
  const [shops, jobsResult, opportunities] = await Promise.all([
    loadTrendingShops(admin),
    loadTrendingJobs(admin),
    loadNewOpportunities(admin),
  ]);

  return {
    shops,
    jobs: jobsResult.jobs,
    jobsBasis: jobsResult.basis,
    opportunities,
    generatedAt: new Date().toISOString(),
  };
}

export function emptyKebuTodaySummary(): KebuTodaySummary {
  return { shops: [], jobs: [], jobsBasis: "newest", opportunities: [], generatedAt: new Date().toISOString() };
}
