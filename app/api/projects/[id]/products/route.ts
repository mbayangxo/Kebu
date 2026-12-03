import { NextRequest, NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import {
  PRODUCT_SELECT_MENU,
  PRODUCT_SELECT_DIGITAL,
  PRODUCT_SELECT,
  PRODUCT_SELECT_LEGACY,
  PRODUCT_SELECT_MID,
  PRODUCT_SELECT_CODES,
  projectProductSchema,
  insertProjectProduct,
} from "@/lib/create/project-products";
import { assertProjectProductAccess } from "@/lib/create/assert-project-access";
import { recalculateReadinessForProject } from "@/lib/kebu-id/recalculate-hooks";
import { assertProjectPlanLimit } from "@/lib/billing/enforce-limits";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** List catalog products — accessible to project owner and business founders/admins. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertProjectProductAccess(supabase, projectId, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  let { data: products, error } = await supabase
    .from("project_products")
    .select(PRODUCT_SELECT_MENU)
    .eq("project_id", projectId)
    .order("sort_order", { ascending: true });

  if (error && /\bcategory\b|is_available/i.test(error.message ?? "")) {
    const withoutMenu = await supabase
      .from("project_products")
      .select(PRODUCT_SELECT_DIGITAL)
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true });
    products = (withoutMenu.data ?? []).map((row) => ({
      ...row,
      category: "",
      is_available: true,
    }));
    error = withoutMenu.error;
  }

  if (error && /is_digital|digital_file_path|digital_file_name/i.test(error.message ?? "")) {
    const withoutDigital = await supabase
      .from("project_products")
      .select(PRODUCT_SELECT)
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true });
    products = (withoutDigital.data ?? []).map((row) => ({
      ...row,
      is_digital: false,
      digital_file_path: null,
      digital_file_name: null,
      category: "",
      is_available: true,
    }));
    error = withoutDigital.error;
  }

  if (error && /is_subscription|subscription_interval/i.test(error.message ?? "")) {
    const codes = await supabase
      .from("project_products")
      .select(PRODUCT_SELECT_CODES)
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true });
    products = (codes.data ?? []).map((row) => ({
      ...row,
      is_subscription: false,
      subscription_interval: null,
      is_digital: false,
      digital_file_path: null,
      digital_file_name: null,
      category: "",
      is_available: true,
    }));
    error = codes.error;
  }

  if (error && /track_stock|stock_qty/i.test(error.message ?? "")) {
    const codes = await supabase
      .from("project_products")
      .select(PRODUCT_SELECT_CODES)
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true });
    products = (codes.data ?? []).map((row) => ({
      ...row,
      track_stock: false,
      stock_qty: null,
      is_subscription: false,
      subscription_interval: null,
      is_digital: false,
      digital_file_path: null,
      digital_file_name: null,
      category: "",
      is_available: true,
    }));
    error = codes.error;
  }

  if (error && /upc|sku/i.test(error.message ?? "")) {
    const mid = await supabase
      .from("project_products")
      .select(PRODUCT_SELECT_MID)
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true });
    products = (mid.data ?? []).map((row) => ({
      ...row,
      upc: null,
      sku: null,
      track_stock: false,
      stock_qty: null,
      is_subscription: false,
      subscription_interval: null,
      is_digital: false,
      digital_file_path: null,
      digital_file_name: null,
      category: "",
      is_available: true,
    }));
    error = mid.error;
  }

  if (error && /price_xof/i.test(error.message ?? "")) {
    const fallback = await supabase
      .from("project_products")
      .select(PRODUCT_SELECT_LEGACY)
      .eq("project_id", projectId)
      .order("sort_order", { ascending: true });
    products = (fallback.data ?? []).map((row) => ({
      ...row,
      price_xof: null,
      upc: null,
      sku: null,
      track_stock: false,
      stock_qty: null,
      is_subscription: false,
      subscription_interval: null,
      is_digital: false,
      digital_file_path: null,
      digital_file_name: null,
      category: "",
      is_available: true,
    }));
    error = fallback.error;
  }

  if (error) {
    return NextResponse.json(
      {
        error: error.message?.includes("does not exist")
          ? "Products table missing. Apply migration 022."
          : "Could not load products.",
        detail: sanitizeApiError(error.message),
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ products: products ?? [] });
}

/** Add a product to the site catalog. */
export async function POST(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = projectProductSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const access = await assertProjectProductAccess(supabase, projectId, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;

  const planGate = await assertProjectPlanLimit(supabase, projectId, user.id, "maxProducts");
  if (!planGate.ok) {
    return NextResponse.json(
      { error: planGate.error, upgradeHint: planGate.upgradeHint, tier: planGate.tier },
      { status: 403 },
    );
  }

  const { resolveSellerTrust, sellerTrustDenyProductMessage } = await import("@/lib/shop/seller-trust");
  const trust = await resolveSellerTrust(supabase, { projectId, userId: user.id });
  if (!trust.canAddProduct) {
    return NextResponse.json(
      { error: sellerTrustDenyProductMessage(trust), sellerTrust: trust },
      { status: 403 },
    );
  }

  const inserted = await insertProjectProduct(supabase, {
    projectId,
    businessId: project.business_id,
    input: parsed.data,
  });

  if (!inserted.ok) {
    logCreate("products.add_failed", { userId: user.id, projectId, message: inserted.detail });
    return NextResponse.json({ error: inserted.error, detail: sanitizeApiError(inserted.detail) }, { status: inserted.status });
  }
  const product = inserted.product;

  await recalculateReadinessForProject(supabase, projectId);
  const { syncCatalogToProductsSections } = await import("@/lib/create/sync-catalog-to-sections");
  await syncCatalogToProductsSections(supabase, projectId);
  logCreate("products.added", { userId: user.id, projectId, productId: product.id });

  return NextResponse.json({ product });
}
