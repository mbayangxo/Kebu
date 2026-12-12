import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * TS half of the Food & Manufacturing Capabilities Plan's capability gate
 * (docs/product/KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md §3). The real
 * gate is the SQL side — business_has_capability()/RLS policies in
 * supabase/migrations/20261204000100_business_capabilities.sql and
 * 20261204010000_inventory_lots.sql — so a route that skips this helper is
 * still safe; this exists so every route gets the same clear "not enabled"
 * response instead of each one re-deriving it from a raw query.
 */
export const CAPABILITY_KEYS = [
  "inventory_lots",
  "recipe_lab",
  "manufacturing",
  "quality_control",
  "warehouse",
  "procurement",
  "product_gate",
  "forecasting",
  "recall_management",
] as const;
export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

export type CapabilityStatus = "none" | "requested" | "active" | "suspended" | "denied";

/** The business's current standing for one capability — 'none' if it has never been reviewed at all. */
export async function loadBusinessCapabilityStatus(
  supabase: SupabaseClient,
  businessId: string,
  capability: CapabilityKey,
): Promise<CapabilityStatus> {
  const { data } = await supabase
    .from("business_capabilities")
    .select("status")
    .eq("business_id", businessId)
    .eq("capability_key", capability)
    .maybeSingle();
  return (data?.status as CapabilityStatus | undefined) ?? "none";
}

/** The authoritative, server-checked answer — mirrors public.business_has_capability(). */
export async function requireBusinessCapability(
  supabase: SupabaseClient,
  businessId: string,
  capability: CapabilityKey,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("business_has_capability", {
    p_business: businessId,
    p_capability: capability,
  });
  return !error && data === true;
}
