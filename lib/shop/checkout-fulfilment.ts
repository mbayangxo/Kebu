import type { SupabaseClient } from "@supabase/supabase-js";
import {
  deliveryAddressForStorage,
  MAX_SAVED_ADDRESSES,
  readStoredDeliveryAddress,
  requiresDeliveryAddress,
  sameDeliveryAddress,
  type DeliveryAddress,
  type StoredDeliveryAddress,
} from "@/lib/shop/delivery-address";

/**
 * Which of these products are digital, read fresh from the store (never from
 * the client or a published snapshot). A database without the digital
 * downloads column treats every product as physical — the safe default,
 * because a missing address on a real parcel is worse than an extra field.
 */
export async function digitalProductIds(
  admin: SupabaseClient,
  projectId: string,
  productIds: string[],
): Promise<Set<string>> {
  const ids = [...new Set(productIds)].slice(0, 48);
  if (!ids.length) return new Set();
  const { data, error } = await admin
    .from("project_products")
    .select("id, is_digital")
    .eq("project_id", projectId)
    .in("id", ids);
  if (error || !data) return new Set();
  return new Set(data.filter((r) => (r as { is_digital?: boolean }).is_digital === true).map((r) => r.id as string));
}

export const DELIVERY_ADDRESS_REQUIRED = "delivery_address_required" as const;

/**
 * Server-side decision for one checkout. Returns the snapshot to store, or a
 * 400 payload the checkout UI understands (`code` reveals the address form
 * even if the client thought every item was digital).
 */
export async function resolveCheckoutDelivery(opts: {
  admin: SupabaseClient;
  projectId: string;
  productIds: string[];
  orderType?: string | null;
  deliveryAddress?: DeliveryAddress;
}): Promise<
  | { ok: true; required: boolean; snapshot: StoredDeliveryAddress | null }
  | { ok: false; status: 400; body: { error: string; code: typeof DELIVERY_ADDRESS_REQUIRED } }
> {
  const digital = await digitalProductIds(opts.admin, opts.projectId, opts.productIds);
  const required = requiresDeliveryAddress({
    lines: opts.productIds.map((id) => ({ isDigital: digital.has(id) })),
    orderType: opts.orderType ?? null,
  });
  if (required && !opts.deliveryAddress) {
    return {
      ok: false,
      status: 400,
      body: { error: "Add a delivery address so the seller can bring your order.", code: DELIVERY_ADDRESS_REQUIRED },
    };
  }
  // An address sent for a digital-only, pickup or dine-in order is not stored:
  // the merchant should never receive a home address they do not need.
  return {
    ok: true,
    required,
    snapshot: required && opts.deliveryAddress ? deliveryAddressForStorage(opts.deliveryAddress) : null,
  };
}

/**
 * Best-effort: add the address to the signed-in buyer's own book through
 * THEIR session (RLS), skipping duplicates and a full book. Never blocks or
 * fails the order.
 */
export async function saveAddressToBook(
  userClient: SupabaseClient,
  userId: string,
  address: DeliveryAddress,
): Promise<"saved" | "duplicate" | "full" | "failed"> {
  try {
    const { data } = await userClient
      .from("shop_customer_addresses")
      .select("id, address")
      .eq("user_id", userId)
      .limit(MAX_SAVED_ADDRESSES);
    const rows = data ?? [];
    if (rows.some((r) => {
      const existing = readStoredDeliveryAddress(r.address);
      return existing ? sameDeliveryAddress(existing, address) : false;
    })) return "duplicate";
    if (rows.length >= MAX_SAVED_ADDRESSES) return "full";
    const { error } = await userClient.from("shop_customer_addresses").insert({
      user_id: userId,
      address: deliveryAddressForStorage(address),
      is_default: rows.length === 0,
    });
    return error ? "failed" : "saved";
  } catch {
    return "failed";
  }
}
