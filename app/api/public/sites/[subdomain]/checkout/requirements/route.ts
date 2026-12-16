import { NextResponse } from "next/server";
import { z } from "zod";
import { shopOrderRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { checkoutContactRequirements, fulfillmentKindOf } from "@/lib/shop/checkout-contact-policy";
import { SHOP_ORDER_TYPES } from "@/lib/create/site-commerce";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string }> };

const querySchema = z.object({
  products: z.string().trim().min(1).max(24 * 37),
  orderType: z.enum(SHOP_ORDER_TYPES).optional(),
});

/**
 * Which buyer details checkout needs for these products (checkout-contact-policy).
 * Read from project_products.is_digital on the live site's project — the browser
 * never decides. The order routes re-check the same rule before saving.
 * GET ?products=<uuid>,<uuid>&orderType=pickup|delivery|dine_in
 */
export async function GET(req: Request, { params }: Params) {
  const limited = shopOrderRateLimit(req);
  if (limited) return limited;

  const { subdomain: raw } = await params;
  const subdomain = decodeURIComponent(raw).trim().toLowerCase();
  const url = new URL(req.url);
  const parsed = querySchema.safeParse({
    products: url.searchParams.get("products") ?? "",
    orderType: url.searchParams.get("orderType") || undefined,
  });
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const ids = [...new Set(parsed.data.products.split(",").map((s) => s.trim()).filter(Boolean))];
  if (!ids.length || ids.length > 24 || ids.some((id) => !z.string().uuid().safeParse(id).success)) {
    return NextResponse.json({ error: "Invalid products." }, { status: 400 });
  }

  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

  const { data: live } = await admin
    .from("deployments")
    .select("project_id")
    .eq("subdomain", subdomain)
    .eq("status", "live")
    .maybeSingle();
  if (!live?.project_id) return NextResponse.json({ error: "Site is not live." }, { status: 404 });

  const { data: rows, error } = await admin
    .from("project_products")
    .select("id, is_digital")
    .eq("project_id", live.project_id)
    .eq("is_active", true)
    .in("id", ids);
  if (error) return NextResponse.json({ error: "Could not load products." }, { status: 503 });
  if (!rows?.length) return NextResponse.json({ error: "No products found." }, { status: 404 });

  const kind = fulfillmentKindOf(rows.map((r) => ({ isDigital: (r as { is_digital?: boolean | null }).is_digital === true })));
  const need = checkoutContactRequirements({ kind, orderType: parsed.data.orderType ?? null });
  return NextResponse.json({ kind, phoneRequired: need.phone, addressRequired: need.address, emailRequired: true });
}
