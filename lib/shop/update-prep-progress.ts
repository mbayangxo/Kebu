import type { SupabaseClient } from "@supabase/supabase-js";
import { isPrepStatus, nextPrepStatuses } from "./prep-progress";

/**
 * Advance an order's kitchen/fulfillment prep status by exactly one real
 * step, mirroring update-delivery-progress.ts's optimistic-concurrency shape:
 * the caller must know the CURRENT status (expected) and the move is
 * rejected if the row no longer matches — two staff tapping the same ticket
 * cannot both "win" and silently skip a step.
 */
export async function updatePrepProgress(
  db: SupabaseClient,
  { projectId, orderId, expected, next }: { projectId: string; orderId: string; expected: unknown; next: unknown },
) {
  if ((expected !== null && !isPrepStatus(expected)) || !isPrepStatus(next) || !nextPrepStatuses(expected as never).includes(next)) {
    return { status: 400, error: "Choose the next available prep step." };
  }

  const now = new Date().toISOString();
  const update = db
    .from("shop_orders")
    .update({ prep_status: next, prep_updated_at: now })
    .eq("id", orderId)
    .eq("project_id", projectId)
    .not("order_type", "is", null)
    .in("status", ["pending", "contacted"]);
  const matching = expected === null ? update.is("prep_status", null) : update.eq("prep_status", expected);
  const { data, error } = await matching.select("id").maybeSingle();
  if (error) return { status: 503, error: "Prep updates are unavailable right now." };
  if (!data) return { status: 409, error: "This order changed or is unavailable. Refresh and try again." };
  return { status: 200, orderId, prepStatus: next, prepUpdatedAt: now };
}
