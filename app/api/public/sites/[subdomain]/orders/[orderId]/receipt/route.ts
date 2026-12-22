import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { createServiceClient } from "@/lib/opportunity/admin";
import {
  buildShopReceipt,
  SHOP_ORDER_RECEIPT_ADDRESS_FIELDS,
  SHOP_ORDER_RECEIPT_FIELDS,
  type ShopOrderReceiptItemRow,
  type ShopOrderReceiptRow,
} from "@/lib/shop/receipt";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string; orderId: string }> };

/**
 * Signed-in buyer's own receipt for an order on this store. Queried through
 * the authenticated per-request client (never the service role) so the
 * existing "Customers read own shop_orders" RLS policy
 * (migrations_archive/legacy/048_shop_customer_accounts.sql) is the real
 * access boundary — a buyer can never read another buyer's order this way,
 * on this store or any other.
 */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { subdomain: raw, orderId } = await params;
  const subdomain = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain)) {
    return NextResponse.json({ error: "Invalid site." }, { status: 400 });
  }
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return NextResponse.json({ error: "Invalid order id." }, { status: 400 });
  }

  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  const { data: live } = await admin
    .from("deployments")
    .select("project_id, status")
    .eq("subdomain", subdomain)
    .eq("status", "live")
    .maybeSingle();
  if (!live?.project_id) {
    return NextResponse.json({ error: "Site is not live." }, { status: 404 });
  }

  let { data: order, error } = await supabase
    .from("shop_orders")
    .select(`${SHOP_ORDER_RECEIPT_FIELDS}, ${SHOP_ORDER_RECEIPT_ADDRESS_FIELDS}`)
    .eq("id", orderId)
    .eq("project_id", live.project_id)
    .eq("customer_user_id", user.id)
    .maybeSingle();

  if (error && /delivery_/i.test(error.message ?? "")) {
    const fallback = await supabase
      .from("shop_orders")
      .select(SHOP_ORDER_RECEIPT_FIELDS)
      .eq("id", orderId)
      .eq("project_id", live.project_id)
      .eq("customer_user_id", user.id)
      .maybeSingle();
    order = fallback.data as typeof order;
    error = fallback.error;
  }

  if (error || !order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  const row = order as ShopOrderReceiptRow;
  if (row.payment_status !== "paid") {
    return NextResponse.json(
      { error: "Your receipt will be available once payment is confirmed." },
      { status: 409 },
    );
  }

  const { data: items } = await supabase
    .from("shop_order_items")
    .select("product_name, variant_name, price_label, price_xof, quantity, line_amount_xof, sort_order")
    .eq("order_id", orderId)
    .order("sort_order", { ascending: true });

  const { data: project } = await admin.from("projects").select("title").eq("id", live.project_id).maybeSingle();

  const receipt = buildShopReceipt(
    row,
    (items ?? []) as ShopOrderReceiptItemRow[],
    (project?.title as string) || "Kebu Shop",
  );

  return NextResponse.json({ receipt }, { headers: { "Cache-Control": "private, no-store" } });
}
