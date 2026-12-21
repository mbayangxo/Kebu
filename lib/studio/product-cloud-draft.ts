import { createClient } from "@/lib/supabase/client";
import type { ProductDraftScope } from "./product-draft";

type DraftTable = "studio_product_cloud_drafts" | "studio_space_cloud_drafts";

async function readDraft(table: DraftTable, scope: ProductDraftScope): Promise<{ draft: string; revision: number } | null> {
  const { data, error } = await createClient()
    .from(table)
    .select("draft, revision")
    .eq("user_id", scope.userId)
    .eq("scope_key", scope.businessId ?? "personal")
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** A fresh session can create a draft, but must restore an existing one before replacing it. */
async function saveDraft(
  tableName: DraftTable,
  scope: ProductDraftScope, draft: string, revision: number | null,
): Promise<number | null> {
  const scopeKey = scope.businessId ?? "personal";
  const table = createClient().from(tableName);
  if (revision === null) {
    const { data, error } = await table.insert({
      user_id: scope.userId, business_id: scope.businessId, scope_key: scopeKey, draft,
    }).select("revision").single();
    if (error?.code === "23505") return null;
    if (error) throw error;
    if (data?.revision !== 1) throw new Error("Cloud draft save was not confirmed.");
    return data.revision;
  }

  const { data, error } = await table.update({ draft, revision: revision + 1 })
    .eq("user_id", scope.userId)
    .eq("scope_key", scopeKey)
    .eq("revision", revision)
    .select("revision")
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (data.revision !== revision + 1) throw new Error("Cloud draft save was not confirmed.");
  return data.revision;
}

export const readProductCloudDraft = (scope: ProductDraftScope) => readDraft("studio_product_cloud_drafts", scope);
export const saveProductCloudDraft = (scope: ProductDraftScope, draft: string, revision: number | null) =>
  saveDraft("studio_product_cloud_drafts", scope, draft, revision);

export const readSpaceCloudDraft = (scope: ProductDraftScope) => readDraft("studio_space_cloud_drafts", scope);
export const saveSpaceCloudDraft = (scope: ProductDraftScope, draft: string, revision: number | null) =>
  saveDraft("studio_space_cloud_drafts", scope, draft, revision);
