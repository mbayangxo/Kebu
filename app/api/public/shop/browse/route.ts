import { NextResponse, type NextRequest } from "next/server";
import { publicSiteRateLimit } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SiteVisibilityMode } from "@/lib/create/site-visibility";
import { isPublicMarketplaceShop } from "@/lib/shop/marketplace-visibility";
import { kebuSitePreviewPath } from "@/lib/create/site-urls";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 40;
const SCAN_LIMIT = 300; // published website projects scanned per request before client-side visibility/shop filtering

type ProjectRow = {
  id: string;
  title: string | null;
  category: string | null;
  subdomain: string | null;
  site_visibility: SiteVisibilityMode | null;
  site_password_enabled: boolean;
  site_launch_at: string | null;
  seo: unknown;
};

type ProductRow = {
  id: string;
  project_id: string;
  name: string;
  price_label: string;
  image_url: string;
  sort_order: number;
};

function clampInt(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(Math.trunc(n), min), max);
}

/**
 * Browse all open, live Kebu Shop storefronts — real published + shop-opened
 * projects only, never a fabricated listing. Category chips are built from
 * the real distinct projects.category values already in use, not invented.
 */
export async function GET(req: NextRequest) {
  const limited = publicSiteRateLimit(req);
  if (limited) return limited;

  const { searchParams } = new URL(req.url);
  const category = searchParams.get("category")?.trim() || null;
  const limit = clampInt(searchParams.get("limit"), PAGE_SIZE, 1, MAX_PAGE_SIZE);
  const offset = clampInt(searchParams.get("offset"), 0, 0, 2000);

  const admin = createAdminClient();

  const { data, error } = await admin
    .from("projects")
    .select("id, title, category, subdomain, site_visibility, site_password_enabled, site_launch_at, seo")
    .eq("project_type", "website")
    .eq("status", "published")
    .not("subdomain", "is", null)
    .order("updated_at", { ascending: false })
    .limit(SCAN_LIMIT);

  if (error) {
    console.error("[shop/browse] projects query failed:", error);
    return NextResponse.json({ error: "Could not load shops." }, { status: 500 });
  }

  const rows = (data ?? []) as ProjectRow[];
  const openShops = rows.filter(isPublicMarketplaceShop);

  // Real categories in actual use among open shops — never an invented taxonomy.
  const categories = [...new Set(openShops.map((s) => s.category?.trim()).filter((c): c is string => Boolean(c)))].sort(
    (a, b) => a.localeCompare(b),
  );

  const filtered = category
    ? openShops.filter((s) => (s.category ?? "").trim().toLowerCase() === category.toLowerCase())
    : openShops;

  const total = filtered.length;
  const page = filtered.slice(offset, offset + limit);
  const projectIds = page.map((p) => p.id);

  let productsByProject = new Map<string, ProductRow[]>();
  if (projectIds.length) {
    const availableProducts = await admin
      .from("project_products")
      .select("id, project_id, name, price_label, image_url, sort_order")
      .in("project_id", projectIds)
      .eq("is_active", true)
      .eq("is_available", true)
      .order("sort_order", { ascending: true });
    // Older databases predate the sold-out switch. Preserve existing listings
    // only when the database explicitly says that column does not exist.
    const result = availableProducts.error?.code === "42703" && /\bis_available\b/.test(availableProducts.error.message)
      ? await admin.from("project_products").select("id, project_id, name, price_label, image_url, sort_order")
        .in("project_id", projectIds).eq("is_active", true).order("sort_order", { ascending: true })
      : availableProducts;
    if (result.error) return NextResponse.json({ error: "Could not load shop products." }, { status: 503 });
    productsByProject = new Map();
    for (const product of (result.data ?? []) as ProductRow[]) {
      const list = productsByProject.get(product.project_id) ?? [];
      if (list.length < 4) list.push(product);
      productsByProject.set(product.project_id, list);
    }
  }

  const shops = page.map((p) => ({
    id: p.id,
    title: p.title ?? "Shop",
    category: p.category ?? null,
    subdomain: p.subdomain,
    sitePath: kebuSitePreviewPath(p.subdomain),
    products: (productsByProject.get(p.id) ?? []).map((pr) => ({
      id: pr.id,
      name: pr.name,
      priceLabel: pr.price_label,
      imageUrl: pr.image_url || null,
    })),
  }));

  return NextResponse.json({ shops, categories, total, offset, limit });
}
