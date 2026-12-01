import type { SupabaseClient } from "@supabase/supabase-js";
import { isLocalDeliveryStatus, nextDeliveryStatuses } from "./delivery-progress";

export async function updateDeliveryProgress(
  db: SupabaseClient,
  { projectId, orderId, expected, next }: { projectId: string; orderId: string; expected: unknown; next: unknown },
) {
  if ((expected !== null && !isLocalDeliveryStatus(expected)) || !isLocalDeliveryStatus(next) ||
      !nextDeliveryStatuses(expected).includes(next)) {
    return { status: 400, error: "Choose the next available delivery step." };
  }

  const now = new Date().toISOString();
  const update = db
    .from("shop_orders")
    .update({
      delivery_status: next,
      delivery_updated_at: now,
      ...(next === "delivered" ? { status: "fulfilled", fulfilled_at: now } : {}),
    })
    .eq("id", orderId)
    .eq("project_id", projectId)
    .in("status", ["pending", "contacted"]);
  const matching = expected === null ? update.is("delivery_status", null) : update.eq("delivery_status", expected);
  const { data, error } = await matching.select("id").maybeSingle();
  if (error) return { status: 503, error: "Delivery updates are unavailable right now." };
  if (!data) return { status: 409, error: "This order changed or is unavailable. Refresh Orders and try again." };
  return { status: 200, orderId, deliveryStatus: next, deliveryUpdatedAt: now };
}
