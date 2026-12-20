import { createClient } from "@/lib/supabase/client";
import type { ProductDraftScope } from "./product-draft";

export async function readProductCloudDraft(scope: ProductDraftScope): Promise<{ draft: string; revision: number } | null> {
  const { data, error } = await createClient()
    .from("studio_product_cloud_drafts")
    .select("draft, revision")
    .eq("user_id", scope.userId)
    .eq("scope_key", scope.businessId ?? "personal")
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** A fresh session can create a draft, but must restore an existing one before replacing it. */
export async function saveProductCloudDraft(
  scope: ProductDraftScope, draft: string, revision: number | null,
): Promise<number | null> {
  const scopeKey = scope.businessId ?? "personal";
  const table = createClient().from("studio_product_cloud_drafts");
  if (revision === null) {
    const { error } = await table.insert({
      user_id: scope.userId, business_id: scope.businessId, scope_key: scopeKey, draft,
    });
    if (error?.code === "23505") return null;
    if (error) throw error;
    return 1;
  }

  const { data, error } = await table.update({ draft, revision: revision + 1 })
    .eq("user_id", scope.userId)
    .eq("scope_key", scopeKey)
    .eq("revision", revision)
    .select("revision")
    .maybeSingle();
  if (error) throw error;
  return data?.revision ?? null;
}
