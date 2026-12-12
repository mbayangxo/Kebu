import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { nextPrepStatuses, prepLabel, isPrepStatus } from "@/lib/shop/prep-progress";
import { updatePrepProgress } from "@/lib/shop/update-prep-progress";

function database(result: { data: object | null; error: object | null }) {
  const query = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(result),
  };
  return { query, db: { from: vi.fn().mockReturnValue(query) } as unknown as SupabaseClient };
}

describe("kitchen/fulfillment prep queue", () => {
  it("moves one real step at a time: received -> preparing -> ready -> completed", () => {
    expect(nextPrepStatuses(null)).toEqual(["received"]);
    expect(nextPrepStatuses("received")).toEqual(["preparing"]);
    expect(nextPrepStatuses("preparing")).toEqual(["ready"]);
    expect(nextPrepStatuses("ready")).toEqual(["completed"]);
    expect(nextPrepStatuses("completed")).toEqual([]);
  });

  it("labels every real step and rejects an unknown one", () => {
    expect(prepLabel("received")).toBe("Received");
    expect(prepLabel("preparing")).toBe("Preparing");
    expect(prepLabel("ready")).toBe("Ready");
    expect(prepLabel("completed")).toBe("Completed");
    expect(isPrepStatus("received")).toBe(true);
    expect(isPrepStatus("teleported")).toBe(false);
  });

  it("rejects jumping ahead before touching storage", async () => {
    const { db } = database({ data: null, error: null });
    const result = await updatePrepProgress(db, { projectId: "shop", orderId: "order", expected: "received", next: "ready" });
    expect(result.status).toBe(400);
    expect(db.from).not.toHaveBeenCalled();
  });

  it("scopes the write by order, store, digital-order-only and current state, and reports a failed comparison", async () => {
    const { db, query } = database({ data: null, error: null });
    const result = await updatePrepProgress(db, { projectId: "shop", orderId: "order", expected: null, next: "received" });
    expect(result.status).toBe(409);
    expect(query.eq.mock.calls).toEqual([["id", "order"], ["project_id", "shop"]]);
    expect(query.not).toHaveBeenCalledWith("order_type", "is", null);
    expect(query.in).toHaveBeenCalledWith("status", ["pending", "contacted"]);
    expect(query.is).toHaveBeenCalledWith("prep_status", null);
  });

  it("advances the real step without touching the order's delivery or payment fields", async () => {
    const { db, query } = database({ data: { id: "order" }, error: null });
    const result = await updatePrepProgress(db, { projectId: "shop", orderId: "order", expected: "preparing", next: "ready" });
    expect(result).toMatchObject({ status: 200, prepStatus: "ready" });
    expect(query.eq).toHaveBeenCalledWith("prep_status", "preparing");
    expect(query.update.mock.calls[0][0]).toEqual({ prep_status: "ready", prep_updated_at: expect.any(String) });
  });
});
