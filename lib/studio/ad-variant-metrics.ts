import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Advertising & Campaign Studio — basic A/B variant comparison (roadmap §4's honestly-
 * disclosed remaining scope, item 2). See supabase/rollouts/studio-ad-variant-metrics.sql for
 * why this is a real, user-entered comparison record rather than automatic analytics
 * collection: this codebase has no live ad-impression/click pixel pipeline connected to any
 * real ad platform, so claiming to track real performance automatically would be exactly the
 * kind of fake functionality the owner's directive forbids. This gives a user a real place to
 * record their own numbers (from Meta Ads Manager, TikTok Ads, Google Ads, …) against the
 * concepts Advertising & Campaign Studio actually generated, and a real, honest comparison —
 * CTR and a "best so far" pick — computed from exactly what was entered, nothing invented.
 */

export const VARIANT_METRICS_TABLE_MISSING =
  "Ad variant comparison isn't enabled here yet. Apply supabase/rollouts/studio-ad-variant-metrics.sql.";

export const variantMetricsInputSchema = z.object({
  impressions: z.number().int().min(0).max(1_000_000_000).default(0),
  clicks: z.number().int().min(0).max(1_000_000_000).default(0),
  conversions: z.number().int().min(0).max(1_000_000_000).default(0),
  note: z.string().trim().max(500).default(""),
}).refine((v) => v.clicks <= v.impressions, {
  message: "Clicks can't exceed impressions — check the numbers you entered.",
  path: ["clicks"],
}).refine((v) => v.conversions <= v.clicks, {
  message: "Conversions can't exceed clicks — check the numbers you entered.",
  path: ["conversions"],
});
export type VariantMetricsInput = z.infer<typeof variantMetricsInputSchema>;

export type AdVariantMetricRow = {
  id: string;
  owner_id: string;
  business_id: string | null;
  campaign_id: string;
  design_id: string;
  concept_group_id: string;
  impressions: number;
  clicks: number;
  conversions: number;
  note: string;
  created_at: string;
  updated_at: string;
  design_title?: string;
  design_archetype?: string;
};

export const VARIANT_METRICS_SELECT =
  "id, owner_id, business_id, campaign_id, design_id, concept_group_id, impressions, clicks, conversions, note, created_at, updated_at";

function tableMissing(message: string | undefined): boolean {
  return Boolean(message?.includes("does not exist") || message?.includes("schema cache"));
}

/** Real, honest comparison math — no invented confidence intervals or statistical
 * significance for what is deliberately a small, manually-entered sample. CTR/conversion
 * rate are simple ratios; "best" is the highest CTR among variants with at least one real
 * impression recorded (an all-zero variant has nothing to compare yet, not a 0% loser). */
export function clickThroughRate(row: Pick<AdVariantMetricRow, "impressions" | "clicks">): number | null {
  if (row.impressions <= 0) return null;
  return row.clicks / row.impressions;
}

export function conversionRate(row: Pick<AdVariantMetricRow, "clicks" | "conversions">): number | null {
  if (row.clicks <= 0) return null;
  return row.conversions / row.clicks;
}

export type VariantComparison = {
  designId: string;
  ctr: number | null;
  conversionRate: number | null;
  hasData: boolean;
};

/** Ranks variants by CTR (highest first); variants with no impressions yet sort last and are
 * never picked as "best" — there's nothing to compare for them yet, not a 0% result. */
export function compareVariants(rows: Pick<AdVariantMetricRow, "design_id" | "impressions" | "clicks" | "conversions">[]): {
  ranked: VariantComparison[];
  bestDesignId: string | null;
} {
  const ranked: VariantComparison[] = rows.map((r) => ({
    designId: r.design_id,
    ctr: clickThroughRate(r),
    conversionRate: conversionRate(r),
    hasData: r.impressions > 0,
  }));
  ranked.sort((a, b) => {
    if (a.hasData !== b.hasData) return a.hasData ? -1 : 1;
    return (b.ctr ?? -1) - (a.ctr ?? -1);
  });
  const best = ranked.find((r) => r.hasData);
  return { ranked, bestDesignId: best?.designId ?? null };
}

export async function listVariantMetricsForCampaign(
  supabase: SupabaseClient,
  userId: string,
  campaignId: string,
): Promise<{ ok: true; items: AdVariantMetricRow[] } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabase
    .from("studio_ad_variant_metrics")
    .select(VARIANT_METRICS_SELECT)
    .eq("owner_id", userId)
    .eq("campaign_id", campaignId)
    .order("updated_at", { ascending: false });

  if (error && tableMissing(error.message)) {
    return { ok: false, status: 503, error: VARIANT_METRICS_TABLE_MISSING };
  }
  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, items: (data ?? []) as AdVariantMetricRow[] };
}

/** Upserts one design's (= one variant's) real-world numbers. Ownership of the design and the
 * campaign is checked by the caller (the route), not here — this function only shapes the
 * write; `design_id unique` at the database layer is the real one-row-per-variant guarantee. */
export async function upsertVariantMetrics(
  supabase: SupabaseClient,
  opts: {
    userId: string;
    businessId: string | null;
    campaignId: string;
    designId: string;
    conceptGroupId: string;
    input: VariantMetricsInput;
  },
): Promise<{ ok: true; item: AdVariantMetricRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabase
    .from("studio_ad_variant_metrics")
    .upsert(
      {
        owner_id: opts.userId,
        business_id: opts.businessId,
        campaign_id: opts.campaignId,
        design_id: opts.designId,
        concept_group_id: opts.conceptGroupId,
        impressions: opts.input.impressions,
        clicks: opts.input.clicks,
        conversions: opts.input.conversions,
        note: opts.input.note,
      },
      { onConflict: "design_id" },
    )
    .select(VARIANT_METRICS_SELECT)
    .single();

  if (error && tableMissing(error.message)) {
    return { ok: false, status: 503, error: VARIANT_METRICS_TABLE_MISSING };
  }
  if (error || !data) return { ok: false, status: 500, error: error?.message ?? "Could not save these numbers." };
  return { ok: true, item: data as AdVariantMetricRow };
}
