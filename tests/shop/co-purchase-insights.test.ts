import { describe, expect, it } from "vitest";
import { computeFrequentlyBoughtTogether, type OrderItemForCoPurchase } from "@/lib/shop/co-purchase-insights";

function item(orderId: string, productId: string, productName: string): OrderItemForCoPurchase {
  return { orderId, productId, productName };
}

describe("computeFrequentlyBoughtTogether", () => {
  it("returns nothing when no pair has ever co-occurred", () => {
    const items = [item("o1", "p1", "Shea Butter"), item("o2", "p2", "Black Soap")];
    expect(computeFrequentlyBoughtTogether(items)).toEqual([]);
  });

  it("finds a real pair only once it has co-occurred at least minCoOrders times (default 2)", () => {
    const items = [
      item("o1", "p1", "Shea Butter"),
      item("o1", "p2", "Black Soap"),
    ];
    // Only one real co-order so far — below the default threshold of 2.
    expect(computeFrequentlyBoughtTogether(items)).toEqual([]);

    const twice = [...items, item("o2", "p1", "Shea Butter"), item("o2", "p2", "Black Soap")];
    const pairs = computeFrequentlyBoughtTogether(twice);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ coOrders: 2, productNameA: "Shea Butter", productNameB: "Black Soap" });
  });

  it("respects an explicit minCoOrders", () => {
    const items = [
      item("o1", "p1", "A"), item("o1", "p2", "B"),
      item("o2", "p1", "A"), item("o2", "p2", "B"),
    ];
    expect(computeFrequentlyBoughtTogether(items, { minCoOrders: 3 })).toEqual([]);
    expect(computeFrequentlyBoughtTogether(items, { minCoOrders: 2 })).toHaveLength(1);
  });

  it("does not pair a product with itself, even repeated within one order", () => {
    const items = [item("o1", "p1", "Shea Butter"), item("o1", "p1", "Shea Butter")];
    expect(computeFrequentlyBoughtTogether(items, { minCoOrders: 1 })).toEqual([]);
  });

  it("ignores line items with no catalog product id — can't pair a real product with nothing", () => {
    const items = [
      item("o1", "", "Custom item"),
      item("o1", "p1", "Shea Butter"),
      item("o2", "", "Custom item"),
      item("o2", "p1", "Shea Butter"),
    ];
    expect(computeFrequentlyBoughtTogether(items, { minCoOrders: 1 })).toEqual([]);
  });

  it("computes real, order-based confidence percentages in both directions", () => {
    // p1 appears in 4 orders total; p1+p2 co-occur in 2 of them → 50% A→B.
    // p2 appears in only those same 2 orders → 100% B→A.
    const items: OrderItemForCoPurchase[] = [
      item("o1", "p1", "A"), item("o1", "p2", "B"),
      item("o2", "p1", "A"), item("o2", "p2", "B"),
      item("o3", "p1", "A"),
      item("o4", "p1", "A"),
    ];
    const pairs = computeFrequentlyBoughtTogether(items, { minCoOrders: 2 });
    expect(pairs).toHaveLength(1);
    expect(pairs[0].confidenceAToB).toBe(50);
    expect(pairs[0].confidenceBToA).toBe(100);
  });

  it("assigns real confidence tiers from the real co-order count", () => {
    const manyOrders = (n: number) =>
      Array.from({ length: n }, (_, i) => [item(`o${i}`, "p1", "A"), item(`o${i}`, "p2", "B")]).flat();

    expect(computeFrequentlyBoughtTogether(manyOrders(2))[0].confidence).toBe("low");
    expect(computeFrequentlyBoughtTogether(manyOrders(3))[0].confidence).toBe("moderate");
    expect(computeFrequentlyBoughtTogether(manyOrders(10))[0].confidence).toBe("high");
  });

  it("sorts by real co-order count, descending, and respects maxPairs", () => {
    const items: OrderItemForCoPurchase[] = [
      // p1+p2: 3 co-orders
      item("o1", "p1", "A"), item("o1", "p2", "B"),
      item("o2", "p1", "A"), item("o2", "p2", "B"),
      item("o3", "p1", "A"), item("o3", "p2", "B"),
      // p3+p4: 2 co-orders
      item("o4", "p3", "C"), item("o4", "p4", "D"),
      item("o5", "p3", "C"), item("o5", "p4", "D"),
    ];
    const pairs = computeFrequentlyBoughtTogether(items);
    expect(pairs.map((p) => p.coOrders)).toEqual([3, 2]);
    expect(computeFrequentlyBoughtTogether(items, { maxPairs: 1 })).toHaveLength(1);
  });

  it("handles three real products in one order as three real pairs, not one", () => {
    const items = [
      item("o1", "p1", "A"), item("o1", "p2", "B"), item("o1", "p3", "C"),
      item("o2", "p1", "A"), item("o2", "p2", "B"), item("o2", "p3", "C"),
    ];
    const pairs = computeFrequentlyBoughtTogether(items, { minCoOrders: 2 });
    expect(pairs).toHaveLength(3);
    expect(pairs.every((p) => p.coOrders === 2)).toBe(true);
  });
});
