/**
 * Yande Sales — the first real slice: "frequently bought together" pairs,
 * computed deterministically from this project's own real shop_order_items
 * rows (every item ever added to a real multi-item cart checkout,
 * app/api/public/sites/[subdomain]/cart/checkout/route.ts). No ML, no
 * guessing — the same "pure pattern engine, auditable" philosophy
 * lib/shop/commerce-insights.ts already established for its own insights.
 * A pair is only ever reported because two real products were genuinely
 * bought together in the same real order, at least once.
 */

export type OrderItemForCoPurchase = {
  orderId: string;
  productId: string;
  productName: string;
};

export type CoPurchasePair = {
  productIdA: string;
  productNameA: string;
  productIdB: string;
  productNameB: string;
  /** Distinct real orders containing both products. */
  coOrders: number;
  /** coOrders / orders containing product A — "of orders with A, this % also had B". */
  confidenceAToB: number;
  confidenceBToA: number;
  confidence: "low" | "moderate" | "high";
};

function pairKey(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

function confidenceFromN(n: number): CoPurchasePair["confidence"] {
  if (n >= 10) return "high";
  if (n >= 3) return "moderate";
  return "low";
}

/** Pure — no DB. Unit-tested directly. */
export function computeFrequentlyBoughtTogether(
  items: OrderItemForCoPurchase[],
  opts: { minCoOrders?: number; maxPairs?: number } = {},
): CoPurchasePair[] {
  const minCoOrders = opts.minCoOrders ?? 2;
  const maxPairs = opts.maxPairs ?? 20;

  // Real distinct products per real order — a product repeated within one
  // order (two line items, e.g. two sizes) does not pair with itself.
  const byOrder = new Map<string, Set<string>>();
  const nameById = new Map<string, string>();
  for (const item of items) {
    if (!item.productId) continue; // a line item with no catalog product can't pair with anything real
    nameById.set(item.productId, item.productName);
    const set = byOrder.get(item.orderId) ?? new Set<string>();
    set.add(item.productId);
    byOrder.set(item.orderId, set);
  }

  const ordersPerProduct = new Map<string, number>();
  const coOrdersPerPair = new Map<string, number>();

  for (const products of byOrder.values()) {
    const list = [...products];
    for (const p of list) ordersPerProduct.set(p, (ordersPerProduct.get(p) ?? 0) + 1);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = pairKey(list[i], list[j]);
        const key = `${a}::${b}`;
        coOrdersPerPair.set(key, (coOrdersPerPair.get(key) ?? 0) + 1);
      }
    }
  }

  const pairs: CoPurchasePair[] = [];
  for (const [key, coOrders] of coOrdersPerPair) {
    if (coOrders < minCoOrders) continue;
    const [a, b] = key.split("::");
    const ordersA = ordersPerProduct.get(a) ?? 0;
    const ordersB = ordersPerProduct.get(b) ?? 0;
    pairs.push({
      productIdA: a,
      productNameA: nameById.get(a) ?? "Unknown product",
      productIdB: b,
      productNameB: nameById.get(b) ?? "Unknown product",
      coOrders,
      confidenceAToB: ordersA > 0 ? Math.round((coOrders / ordersA) * 100) : 0,
      confidenceBToA: ordersB > 0 ? Math.round((coOrders / ordersB) * 100) : 0,
      confidence: confidenceFromN(coOrders),
    });
  }

  pairs.sort((x, y) => y.coOrders - x.coOrders);
  return pairs.slice(0, maxPairs);
}
