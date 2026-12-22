import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/opportunity/admin";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string; orderId: string }> };

/**
 * Guest-safe order status lookup — no account required. Keyed only by the
 * order's id (an unguessable uuid, handed to the buyer right after checkout
 * — same trust model as the existing cart-recovery-by-attemptId endpoint),
 * scoped to the live project behind this subdomain so one store can never
 * read another's order by guessing an id. Returns the minimum needed to
 * show "received / preparing / ready / completed" — never customer PII,
 * payment details or other orders.
 */
export async function GET(_req: Request, { params }: Params) {
  const { subdomain: rawSubdomain, orderId: rawOrderId } = await params;
  const subdomain = rawSubdomain.trim().toLowerCase();
  const orderId = z.uuid().safeParse(rawOrderId);
  if (!orderId.success || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain)) {
    return NextResponse.json({ error: "Invalid order." }, { status: 400 });
  }

  const admin = createServiceClient();
  if (!admin) {
    return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  }

  const { data: live } = await admin
    .from("deployments")
    .select("project_id")
    .eq("subdomain", subdomain)
    .eq("status", "live")
    .maybeSingle();
  if (!live?.project_id) {
    return NextResponse.json({ error: "Site is not live." }, { status: 404 });
  }

  const { data: order, error } = await admin
    .from("shop_orders")
    .select("id, order_number, status, order_type, table_number, prep_status, prep_updated_at")
    .eq("id", orderId.data)
    .eq("project_id", live.project_id)
    .maybeSingle();

  if (error && /order_type|table_number|prep_status|prep_updated_at/i.test(error.message ?? "")) {
    return NextResponse.json({ error: "Order status is not available yet. Apply the digital-ordering migrations." }, { status: 503 });
  }
  if (error) {
    return NextResponse.json({ error: "Could not load order status." }, { status: 500 });
  }
  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  return NextResponse.json(
    {
      orderId: order.id,
      orderNumber: order.order_number ?? null,
      status: order.status,
      orderType: order.order_type ?? null,
      tableNumber: order.table_number ?? null,
      prepStatus: order.prep_status ?? null,
      prepUpdatedAt: order.prep_updated_at ?? null,
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
