import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { posDeviceCookieName, posDeviceFingerprint } from "@/lib/pos/device";
import type { PosCatalogProduct, PosCatalogVariant } from "@/lib/pos/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ businessId: string }> };

/**
 * Real catalog for the register — the business's own Shop
 * project_products/project_product_variants, never a parallel POS-only
 * catalog. Authorization is the two-factor device+staff check in
 * pos_authorize_register, run as the signed-in staff member so auth.uid()
 * resolves inside the security-definer function.
 */
export async function GET(req: Request, { params }: Params) {
  const { businessId: raw } = await params;
  const businessId = z.uuid().safeParse(raw);
  if (!businessId.success) {
    return NextResponse.json({ error: "Invalid business." }, { status: 400 });
  }

  const token = (await cookies()).get(posDeviceCookieName(businessId.data))?.value;
  if (!token) {
    return NextResponse.json({ error: "This browser is not enrolled as a POS register." }, { status: 403 });
  }
  const fingerprint = posDeviceFingerprint(token);

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }

  const [products, variants] = await Promise.all([
    supabase.rpc("pos_catalog", { p_business: businessId.data, p_fingerprint: fingerprint }),
    supabase.rpc("pos_catalog_variants", { p_business: businessId.data, p_fingerprint: fingerprint }),
  ]);

  if (products.error) {
    const denied = products.error.code === "42501" || /denied|not enrolled|cannot use/i.test(products.error.message ?? "");
    return NextResponse.json(
      { error: denied ? "This register is not authorized for this staff member." : "Could not load the catalog." },
      { status: denied ? 403 : 503 },
    );
  }

  const catalog: PosCatalogProduct[] = (products.data ?? []).map((p: Record<string, unknown>) => ({
    id: p.id as string,
    name: p.name as string,
    priceLabel: (p.price_label as string) ?? "",
    priceXof: (p.price_xof as number | null) ?? null,
    upc: (p.upc as string | null) ?? null,
    sku: (p.sku as string | null) ?? null,
    stockQty: (p.stock_qty as number | null) ?? null,
    trackStock: Boolean(p.track_stock),
    hasVariants: Boolean(p.has_variants),
  }));

  const variantRows: PosCatalogVariant[] = (variants.data ?? []).map((v: Record<string, unknown>) => ({
    id: v.id as string,
    productId: v.product_id as string,
    name: (v.name as string) ?? "",
    option1: (v.option1 as string) ?? "",
    option2: (v.option2 as string) ?? "",
    option3: (v.option3 as string) ?? "",
    priceLabel: (v.price_label as string) ?? "",
    priceXof: (v.price_xof as number | null) ?? null,
    sku: (v.sku as string | null) ?? null,
    stockQty: (v.stock_qty as number | null) ?? null,
  }));

  return NextResponse.json({ products: catalog, variants: variantRows });
}
