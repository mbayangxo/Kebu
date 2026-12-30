import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Advertising & Campaign Studio — UGC submission intake (roadmap §4's honestly-disclosed
 * remaining scope, item 4). See supabase/rollouts/studio-ugc-submissions.sql for the real
 * scope boundary: a submitter must have their own Kebu account (no new anonymous/public upload
 * surface in this slice — that is a materially bigger, separately-scoped undertaking, named
 * here rather than silently attempted). What's real: genuine, required consent capture, a real
 * owner-vs-submitter moderation queue with real tenant isolation, and a real path from an
 * approved submission into generateDistinctAdConcepts()'s existing `ugc_caption_frame`
 * archetype via its ordinary `productImageUrl` input — no second generation path.
 */

export const UGC_SUBMISSIONS_TABLE_MISSING =
  "UGC submissions aren't enabled here yet. Apply supabase/rollouts/studio-ugc-submissions.sql.";

const SAFE_MEDIA_URL = /^https:\/\/[^\s"'<>]+$/;

export const ugcSubmissionInputSchema = z.object({
  campaignId: z.string().uuid(),
  submitterName: z.string().trim().max(120).default(""),
  submitterContact: z.string().trim().max(200).default(""),
  mediaUrl: z.string().trim().max(500).regex(SAFE_MEDIA_URL, "Must be a real https:// media URL."),
  mediaKind: z.enum(["image", "video"]),
  // Required, not optional — the actual legal artifact. A submission without it is refused,
  // not defaulted to some boilerplate text on the submitter's behalf.
  consentText: z.string().trim().min(1).max(1000),
});
export type UgcSubmissionInput = z.infer<typeof ugcSubmissionInputSchema>;

export const UGC_CONSENT_STATEMENT =
  "I confirm I own or have the right to share this photo/video, and I give this business permission to use it in their advertising.";

export type UgcSubmissionRow = {
  id: string;
  owner_id: string;
  business_id: string | null;
  campaign_id: string;
  submitter_user_id: string;
  submitter_name: string;
  submitter_contact: string;
  media_url: string;
  media_kind: "image" | "video";
  consent_text: string;
  consent_given_at: string;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
};

export const UGC_SUBMISSION_SELECT =
  "id, owner_id, business_id, campaign_id, submitter_user_id, submitter_name, submitter_contact, media_url, media_kind, consent_text, consent_given_at, status, rejection_reason, reviewed_by, reviewed_at, created_at, updated_at";

function tableMissing(message: string | undefined): boolean {
  return Boolean(message?.includes("does not exist") || message?.includes("schema cache"));
}

/** A submitter creates their own submission against a campaign they do not own — the real
 * `owner_id`/`business_id` are looked up from the campaign itself, never trusted from the
 * caller, and the real database CHECK (submitter_user_id <> owner_id) + RLS WITH CHECK both
 * independently refuse a business submitting "UGC" as itself. */
export async function createUgcSubmission(
  supabase: SupabaseClient,
  submitterUserId: string,
  input: UgcSubmissionInput,
): Promise<{ ok: true; item: UgcSubmissionRow } | { ok: false; status: number; error: string }> {
  const { data: campaign, error: campaignErr } = await supabase
    .from("studio_campaign_projects")
    .select("id, owner_id, business_id")
    .eq("id", input.campaignId)
    .maybeSingle();
  if (campaignErr) return { ok: false, status: 500, error: campaignErr.message };
  if (!campaign) return { ok: false, status: 404, error: "Campaign not found." };
  if (campaign.owner_id === submitterUserId) {
    return { ok: false, status: 400, error: "A business can't submit its own content as UGC — upload it as a regular product photo instead." };
  }

  const { data, error } = await supabase
    .from("studio_ugc_submissions")
    .insert({
      owner_id: campaign.owner_id,
      business_id: campaign.business_id,
      campaign_id: campaign.id,
      submitter_user_id: submitterUserId,
      submitter_name: input.submitterName,
      submitter_contact: input.submitterContact,
      media_url: input.mediaUrl,
      media_kind: input.mediaKind,
      consent_text: input.consentText,
      status: "pending",
    })
    .select(UGC_SUBMISSION_SELECT)
    .single();

  if (error && tableMissing(error.message)) return { ok: false, status: 503, error: UGC_SUBMISSIONS_TABLE_MISSING };
  if (error || !data) return { ok: false, status: 500, error: error?.message ?? "Could not save this submission." };
  return { ok: true, item: data as UgcSubmissionRow };
}

/** The campaign owner's own review queue — every submission to this one campaign, regardless
 * of status, newest first. RLS (owner_id = auth.uid()) is the real boundary; this just shapes
 * the error for a missing rollout. */
export async function listUgcSubmissionsForCampaign(
  supabase: SupabaseClient,
  campaignId: string,
): Promise<{ ok: true; items: UgcSubmissionRow[] } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabase
    .from("studio_ugc_submissions")
    .select(UGC_SUBMISSION_SELECT)
    .eq("campaign_id", campaignId)
    .order("created_at", { ascending: false });
  if (error && tableMissing(error.message)) return { ok: false, status: 503, error: UGC_SUBMISSIONS_TABLE_MISSING };
  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, items: (data ?? []) as UgcSubmissionRow[] };
}

/** A submitter's own "my submissions" list, across every campaign they've submitted to —
 * RLS (submitter_user_id = auth.uid()) is the real boundary. */
export async function listMyUgcSubmissions(
  supabase: SupabaseClient,
  submitterUserId: string,
): Promise<{ ok: true; items: UgcSubmissionRow[] } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabase
    .from("studio_ugc_submissions")
    .select(UGC_SUBMISSION_SELECT)
    .eq("submitter_user_id", submitterUserId)
    .order("created_at", { ascending: false });
  if (error && tableMissing(error.message)) return { ok: false, status: 503, error: UGC_SUBMISSIONS_TABLE_MISSING };
  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, items: (data ?? []) as UgcSubmissionRow[] };
}

/** Approve or reject — only ever writes status/rejection_reason/reviewed_by/reviewed_at,
 * never the submission's own content/consent fields (see the rollout's own policy comment for
 * why that's the real, single trusted write path for those). Ownership (the caller genuinely
 * owns the campaign this submission belongs to) is checked here explicitly, not only left to
 * RLS, so the route can give a clear 403/404 rather than a bare database error. */
export async function reviewUgcSubmission(
  supabase: SupabaseClient,
  reviewerUserId: string,
  submissionId: string,
  action: "approve" | "reject",
  rejectionReason?: string,
  expectedCampaignId?: string,
): Promise<{ ok: true; item: UgcSubmissionRow } | { ok: false; status: number; error: string }> {
  const { data: existing, error: fetchErr } = await supabase
    .from("studio_ugc_submissions")
    .select(UGC_SUBMISSION_SELECT)
    .eq("id", submissionId)
    .maybeSingle();
  if (fetchErr && tableMissing(fetchErr.message)) return { ok: false, status: 503, error: UGC_SUBMISSIONS_TABLE_MISSING };
  if (fetchErr) return { ok: false, status: 500, error: fetchErr.message };
  if (!existing) return { ok: false, status: 404, error: "Submission not found." };
  if (existing.owner_id !== reviewerUserId) {
    return { ok: false, status: 403, error: "You don't own the campaign this was submitted to." };
  }
  if (expectedCampaignId && existing.campaign_id !== expectedCampaignId) {
    return { ok: false, status: 404, error: "This submission doesn't belong to that campaign." };
  }

  const { data, error } = await supabase
    .from("studio_ugc_submissions")
    .update({
      status: action === "approve" ? "approved" : "rejected",
      rejection_reason: action === "reject" ? (rejectionReason ?? "").trim().slice(0, 500) : "",
      reviewed_by: reviewerUserId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", submissionId)
    .select(UGC_SUBMISSION_SELECT)
    .single();

  if (error || !data) return { ok: false, status: 500, error: error?.message ?? "Could not save this review." };
  return { ok: true, item: data as UgcSubmissionRow };
}
