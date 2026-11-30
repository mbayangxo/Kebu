import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { nextDeliveryStatuses } from "@/lib/shop/delivery-progress";
import { updateDeliveryProgress } from "@/lib/shop/update-delivery-progress";

function database(result: { data: object | null; error: object | null }) {
  const query = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  return { query, db: { from: vi.fn().mockReturnValue(query) } as unknown as SupabaseClient };
}

describe("local delivery", () => {
  it("lets staff skip the optional approaching update before they confirm delivery", () => {
    expect(nextDeliveryStatuses("out_for_delivery")).toEqual(["approaching", "delivered"]);
    expect(nextDeliveryStatuses("delivered")).toEqual([]);
  });

  it("rejects jumping ahead before touching storage", async () => {
    const { db } = database({ data: null, error: null });
    const result = await updateDeliveryProgress(db, { projectId: "shop", orderId: "order", expected: null, next: "delivered" });
    expect(result.status).toBe(400);
    expect(db.from).not.toHaveBeenCalled();
  });

  it("scopes the first write by order, store and current state and reports failed comparisons", async () => {
    const { db, query } = database({ data: null, error: null });
    const result = await updateDeliveryProgress(db, { projectId: "shop", orderId: "order", expected: null, next: "preparing" });
    expect(result.status).toBe(409);
    expect(query.eq.mock.calls).toEqual([["id", "order"], ["project_id", "shop"]]);
    expect(query.in).toHaveBeenCalledWith("status", ["pending", "contacted"]);
    expect(query.is).toHaveBeenCalledWith("delivery_status", null);
  });

  it("marks delivery and fulfillment together without changing payment fields", async () => {
    const { db, query } = database({ data: { id: "order" }, error: null });
    const result = await updateDeliveryProgress(db, { projectId: "shop", orderId: "order", expected: "out_for_delivery", next: "delivered" });
    expect(result).toMatchObject({ status: 200, deliveryStatus: "delivered" });
    expect(query.eq).toHaveBeenCalledWith("delivery_status", "out_for_delivery");
    expect(query.update.mock.calls[0][0]).toEqual({
      delivery_status: "delivered", delivery_updated_at: expect.any(String),
      status: "fulfilled", fulfilled_at: expect.any(String),
    });
  });
});
