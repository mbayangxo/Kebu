import { NextRequest, NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import {
  PRODUCT_SELECT,
  PRODUCT_SELECT_LEGACY,
  PRODUCT_SELECT_MID,
  PRODUCT_SELECT_CODES,
  projectProductSchema,
} from "@/lib/create/project-products";
import { assertProjectProductAccess } from "@/lib/create/assert-project-access";
import { recalculateReadinessForProject } from "@/lib/kebu-id/recalculate-hooks";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; productId: string }> };

const patchSchema = projectProductSchema.partial();

/** Update or remove a catalog product. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, productId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const access = await assertProjectProductAccess(supabase, projectId, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  // Zod applies defaults when parsing, but an omitted field should not change an existing product.
  const input = Object.fromEntries(
    Object.entries(parsed.data).filter(([key]) => Object.hasOwn(body as object, key)),
  ) as typeof parsed.data;
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.lowStockThreshold !== undefined) patch.low_stock_threshold = input.lowStockThreshold;
  if (input.storageClass !== undefined) patch.storage_class = input.storageClass;
  if (input.priceLabel !== undefined) patch.price_label = input.priceLabel;
  if (input.priceXof !== undefined) patch.price_xof = input.priceXof;
  if (input.upc !== undefined) patch.upc = input.upc;
  if (input.sku !== undefined) patch.sku = input.sku;
  if (input.trackStock !== undefined) {
    patch.track_stock = input.trackStock;
    if (!input.trackStock) {
      patch.stock_qty = null;
    } else if (input.stockQty !== undefined) {
      patch.stock_qty = input.stockQty ?? 0;
    } else {
      patch.stock_qty = 0;
    }
  } else if (input.stockQty !== undefined) {
    patch.stock_qty = input.stockQty;
  }
  if (input.isSubscription !== undefined) {
    patch.is_subscription = input.isSubscription;
    if (!input.isSubscription) {
      patch.subscription_interval = null;
    } else if (input.subscriptionInterval !== undefined) {
      patch.subscription_interval = input.subscriptionInterval ?? "monthly";
    } else {
      patch.subscription_interval = "monthly";
    }
  } else if (input.subscriptionInterval !== undefined) {
    patch.subscription_interval = input.subscriptionInterval;
  }
  if (input.imageUrl !== undefined) patch.image_url = input.imageUrl;
  if (input.whatsappOrderMessage !== undefined) {
    patch.whatsapp_order_message = input.whatsappOrderMessage;
  }
  if (input.sortOrder !== undefined) patch.sort_order = input.sortOrder;
  if (input.isActive !== undefined) patch.is_active = input.isActive;

  let { data: product, error } = await supabase
    .from("project_products")
    .update(patch)
    .eq("id", productId)
    .eq("project_id", projectId)
    .select(PRODUCT_SELECT)
    .maybeSingle();

  if (error && /duplicate|unique/i.test(error.message ?? "")) {
    return NextResponse.json(
      { error: "That UPC or SKU is already used on another product in this shop." },
      { status: 409 },
    );
  }

  if (error && /is_subscription|subscription_interval/i.test(error.message ?? "")) {
    delete patch.is_subscription;
    delete patch.subscription_interval;
    const retry = await supabase
      .from("project_products")
      .update(patch)
      .eq("id", productId)
      .eq("project_id", projectId)
      .select(PRODUCT_SELECT_CODES)
      .maybeSingle();
    product = retry.data
      ? { ...retry.data, is_subscription: false, subscription_interval: null }
      : null;
    error = retry.error;
  }

  if (error && /track_stock|stock_qty/i.test(error.message ?? "")) {
    delete patch.track_stock;
    delete patch.stock_qty;
    const retry = await supabase
      .from("project_products")
      .update(patch)
      .eq("id", productId)
      .eq("project_id", projectId)
      .select(PRODUCT_SELECT_CODES)
      .maybeSingle();
    product = retry.data
      ? {
          ...retry.data,
          track_stock: false,
          stock_qty: null,
          is_subscription: false,
          subscription_interval: null,
        }
      : null;
    error = retry.error;
  }

  if (error && /upc|sku/i.test(error.message ?? "")) {
    delete patch.upc;
    delete patch.sku;
    const retry = await supabase
      .from("project_products")
      .update(patch)
      .eq("id", productId)
      .eq("project_id", projectId)
      .select(PRODUCT_SELECT_MID)
      .maybeSingle();
    product = retry.data
      ? {
          ...retry.data,
          upc: null,
          sku: null,
          track_stock: false,
          stock_qty: null,
          is_subscription: false,
          subscription_interval: null,
        }
      : null;
    error = retry.error;
  }

  if (error && /price_xof/i.test(error.message ?? "")) {
    delete patch.price_xof;
    delete patch.upc;
    delete patch.sku;
    const retry = await supabase
      .from("project_products")
      .update(patch)
      .eq("id", productId)
      .eq("project_id", projectId)
      .select(PRODUCT_SELECT_LEGACY)
      .maybeSingle();
    product = retry.data
      ? {
          ...retry.data,
          price_xof: null,
          upc: null,
          sku: null,
          track_stock: false,
          stock_qty: null,
          is_subscription: false,
          subscription_interval: null,
        }
      : null;
    error = retry.error;
  }

  if (error || !product) {
    return NextResponse.json({ error: "Could not update product." }, { status: 500 });
  }

  await recalculateReadinessForProject(supabase, projectId);
  const { syncCatalogToProductsSections } = await import("@/lib/create/sync-catalog-to-sections");
  await syncCatalogToProductsSections(supabase, projectId);
  return NextResponse.json({ product });
}

export async function DELETE(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, productId } = await params;

  const access = await assertProjectProductAccess(supabase, projectId, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const { error } = await supabase
    .from("project_products")
    .delete()
    .eq("id", productId)
    .eq("project_id", projectId);

  if (error) {
    return NextResponse.json({ error: "Could not delete product." }, { status: 500 });
  }

  await recalculateReadinessForProject(supabase, projectId);
  const { syncCatalogToProductsSections } = await import("@/lib/create/sync-catalog-to-sections");
  await syncCatalogToProductsSections(supabase, projectId);
  logCreate("products.deleted", { userId: user.id, projectId, productId });
  return NextResponse.json({ ok: true });
}
