import { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Active, non-'viewer' membership — the bar for actually negotiating on a
 * business's behalf (viewers are read-only, matching the Exchange/B2B-profile
 * convention of restricting write actions to operational roles). */
export async function isActiveNegotiatingMember(
  supabase: Supabase,
  businessId: string,
  userId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("business_members")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return Boolean(data && data.role !== "viewer");
}

/** Any active membership, any role — enough to read. */
export async function isActiveMember(supabase: Supabase, businessId: string, userId: string): Promise<boolean> {
  const { data } = await supabase
    .from("business_members")
    .select("role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();
  return Boolean(data);
}
