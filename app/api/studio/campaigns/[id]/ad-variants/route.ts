import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { CAMPAIGN_SELECT, rowToCampaign } from "@/lib/studio/campaign-project";
import {
  compareVariants,
  listVariantMetricsForCampaign,
  upsertVariantMetrics,
  variantMetricsInputSchema,
} from "@/lib/studio/ad-variant-metrics";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Basic A/B variant comparison — a real, user-entered record (not automatic analytics; see
 * lib/studio/ad-variant-metrics.ts's module doc for why) for the designs one generate-ads call
 * produced together, grouped by their shared conceptGroupId. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let campaignQuery = supabase.from("studio_campaign_projects").select(CAMPAIGN_SELECT).eq("id", id);
  campaignQuery = workspace.activeBusinessId ? campaignQuery.eq("business_id", workspace.activeBusinessId) : campaignQuery.is("business_id", null);
  const { data: row, error } = await campaignQuery.maybeSingle();
  if (error || !row) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  const campaign = rowToCampaign(row as Record<string, unknown>);

  const result = await listVariantMetricsForCampaign(supabase, user.id, campaign.id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  // Group by conceptGroupId so the UI can show each generate-ads call's own variant set
  // separately — two unrelated batches never get compared against each other as if they
  // were one experiment.
  const groups = new Map<string, typeof result.items>();
  for (const item of result.items) {
    const key = item.concept_group_id || "ungrouped";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const conceptGroups = [...groups.entries()].map(([conceptGroupId, items]) => ({
    conceptGroupId,
    items,
    comparison: compareVariants(items),
  }));

  return NextResponse.json({ conceptGroups });
}

const patchSchema = z.object({
  designId: z.string().uuid(),
  conceptGroupId: z.string().trim().max(80).default(""),
  metrics: variantMetricsInputSchema,
});

export async function PATCH(req: Request, { params }: Params) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid variant numbers.", issues: parsed.error.flatten() }, { status: 400 });
  }

  let campaignQuery = supabase.from("studio_campaign_projects").select(CAMPAIGN_SELECT).eq("id", id);
  campaignQuery = workspace.activeBusinessId ? campaignQuery.eq("business_id", workspace.activeBusinessId) : campaignQuery.is("business_id", null);
  const { data: row, error } = await campaignQuery.maybeSingle();
  if (error || !row) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  const campaign = rowToCampaign(row as Record<string, unknown>);

  // The design must genuinely be one of this campaign's own linked designs — never trust a
  // client-supplied designId that happens to belong to someone else's (or another campaign's)
  // design.
  if (!campaign.design_ids.includes(parsed.data.designId)) {
    return NextResponse.json({ error: "That design isn't linked to this campaign." }, { status: 403 });
  }

  const result = await upsertVariantMetrics(supabase, {
    userId: user.id,
    businessId: campaign.business_id,
    campaignId: campaign.id,
    designId: parsed.data.designId,
    conceptGroupId: parsed.data.conceptGroupId,
    input: parsed.data.metrics,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ item: result.item });
}
