/** Shared POS types — the register UI, the offline queue, and the checkout API all use these. */

export type PosCartItem = {
  productId: string;
  variantId: string | null;
  quantity: number;
};

export type PosPaymentMethod = "cash" | "joko";

/** One sale as the register UI builds and queues it. attemptId is the
 * idempotency key: it is generated once, client-side, and stays the same
 * across every retry (including a retry that happens after a reconnect, by
 * a different sync pass) so the server can never double-charge it. */
export type PosQueuedSale = {
  attemptId: string;
  businessId: string;
  items: PosCartItem[];
  paymentMethod: PosPaymentMethod;
  customerName: string;
  customerPhone: string;
  /** Snapshot for display while queued/offline — never trusted for pricing; the server re-prices from the catalog. */
  displayTotalXof: number | null;
  queuedAt: string;
  attempts: number;
  lastError: string | null;
};

export type PosCatalogProduct = {
  id: string;
  name: string;
  priceLabel: string;
  priceXof: number | null;
  upc: string | null;
  sku: string | null;
  stockQty: number | null;
  trackStock: boolean;
  hasVariants: boolean;
};

export type PosCatalogVariant = {
  id: string;
  productId: string;
  name: string;
  option1: string;
  option2: string;
  option3: string;
  priceLabel: string;
  priceXof: number | null;
  sku: string | null;
  stockQty: number | null;
};

export type PosCheckoutRequest = {
  attemptId: string;
  items: PosCartItem[];
  paymentMethod: PosPaymentMethod;
  customerName?: string;
  customerPhone?: string;
};

export type PosCheckoutResponse =
  | {
      ok: true;
      orderId: string;
      orderNumber: string;
      replayed: boolean;
      paid: boolean;
      paymentMethod: PosPaymentMethod;
      amountXof: number | null;
      paymentUrl?: string;
    }
  | {
      ok: false;
      error: string;
      /** false = reject (bad cart / denied) — do not keep retrying this queued sale unattended. */
      retryable: boolean;
    };
