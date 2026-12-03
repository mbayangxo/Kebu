import { describe, expect, it } from "vitest";
import { orderTypeColumnsForInsert, orderTypeFieldsSchema } from "@/lib/shop/order-type";

describe("digital ordering: order type + table number", () => {
  it("accepts no orderType at all — today's default checkout is unaffected", () => {
    const parsed = orderTypeFieldsSchema.safeParse({});
    expect(parsed.success).toBe(true);
    expect(orderTypeColumnsForInsert(parsed.success ? parsed.data : { orderType: undefined, tableNumber: undefined })).toEqual({});
  });

  it("accepts pickup and delivery with no table number", () => {
    for (const orderType of ["pickup", "delivery"] as const) {
      const parsed = orderTypeFieldsSchema.safeParse({ orderType });
      expect(parsed.success).toBe(true);
      const cols = orderTypeColumnsForInsert(parsed.success ? parsed.data : { orderType: undefined, tableNumber: undefined });
      expect(cols).toMatchObject({ order_type: orderType, table_number: null, prep_status: "received" });
      expect(typeof cols.prep_updated_at).toBe("string");
    }
  });

  it("rejects a table number on a pickup/delivery order", () => {
    const parsed = orderTypeFieldsSchema.safeParse({ orderType: "pickup", tableNumber: "12" });
    expect(parsed.success).toBe(false);
  });

  it("accepts dine-in with a table number and carries it into the insert columns", () => {
    const parsed = orderTypeFieldsSchema.safeParse({ orderType: "dine_in", tableNumber: "7" });
    expect(parsed.success).toBe(true);
    const cols = orderTypeColumnsForInsert(parsed.success ? parsed.data : { orderType: undefined, tableNumber: undefined });
    expect(cols).toMatchObject({ order_type: "dine_in", table_number: "7", prep_status: "received" });
  });

  it("treats an empty table number as absent (does not force dine-in)", () => {
    const parsed = orderTypeFieldsSchema.safeParse({ orderType: "pickup", tableNumber: "" });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.tableNumber).toBeUndefined();
  });

  it("rejects an unknown order type", () => {
    expect(orderTypeFieldsSchema.safeParse({ orderType: "teleport" }).success).toBe(false);
  });
});
