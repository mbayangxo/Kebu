import type { SupabaseClient } from "@supabase/supabase-js";
import type { MediaJobStore, MediaReservation } from "./media-generation-service";
import type { MediaReceipt, MediaRequest } from "./media-generation-contract";

/**
 * The real Postgres-backed MediaJobStore, against
 * supabase/rollouts/creative-generation-media-jobs.sql's target_kind='media'
 * extension of public.creative_generation_runs.
 *
 * Deliberately implements MediaJobStore directly, not the lower
 * MediaJobDatabase/MediaJobTransaction interface in media-job-store.ts: that
 * interface composes 7 separate async steps inside what its own comments
 * call one client-held transaction, and this codebase has no raw Postgres
 * connection in application code (only test harnesses do) — every real
 * write goes through Supabase's REST/RPC layer, which cannot share a
 * transaction boundary across separate calls. Faking that composition with
 * disconnected RPCs would look atomic without being atomic. Each
 * MediaJobStore method below is instead exactly one call to one
 * SECURITY DEFINER function that does all of its own steps atomically
 * server-side — the same shape create_creative_generation /
 * claim_creative_generation / finish_creative_generation_stage already use
 * for builder/studio targets.
 *
 * One store instance is scoped to one already-authenticated actor (created
 * once per request, by the server route handling that user's call) — not
 * because the MediaJobStore interface requires it (reserve() already takes
 * actorId per call), but because attachReceipt()/markSubmissionUncertain()
 * only take a jobId, and the ownership check they still need has to come
 * from somewhere; threading it through the factory keeps the public
 * MediaJobStore interface unchanged.
 */
export function createPostgresMediaJobStore(
  supabase: SupabaseClient,
  actorId: string,
): MediaJobStore {
  return {
    async reserve(callerActorId, request, providerId): Promise<MediaReservation> {
      if (callerActorId !== actorId) {
        throw new Error("Store actor mismatch");
      }
      const { data, error } = await supabase.rpc("reserve_creative_generation_media", {
        p_actor: actorId,
        p_business: request.businessId,
        p_provider: providerId,
        p_request: request satisfies MediaRequest,
      });
      if (error || !data) {
        throw new Error(error?.message?.includes("22023") || error?.message?.includes("different request")
          ? "Request key already used for a different request."
          : "Could not reserve a media generation job.");
      }
      const row = data as { id: string; state: string };
      return row.state === "reserved"
        ? { kind: "new", jobId: row.id }
        : { kind: "existing", jobId: row.id };
    },

    async attachReceipt(jobId: string, receipt: MediaReceipt): Promise<void> {
      const { error } = await supabase.rpc("attach_creative_generation_media_receipt", {
        p_id: jobId,
        p_actor: actorId,
        p_provider_job_id: receipt.providerJobId,
        p_state: receipt.state,
      });
      if (error) throw new Error("Job cannot accept receipt");
    },

    async markSubmissionUncertain(jobId: string): Promise<void> {
      const { error } = await supabase.rpc("mark_creative_generation_media_uncertain", {
        p_id: jobId,
        p_actor: actorId,
      });
      if (error) throw new Error("Job not found");
    },
  };
}

/**
 * Completes a media job once the provider's poll loop (MediaPoll,
 * media-generation-contract.ts) reports a terminal state. Not part of the
 * MediaJobStore interface (submitMediaJob() only reserves + submits) —
 * this is the matching other half of the lifecycle, called by whatever
 * polls MediaGenerationAdapter.poll() going forward. No adapter calls a
 * real paid provider today, so nothing in this codebase calls this yet;
 * it exists so the lifecycle is real and testable end to end rather than
 * half-built.
 */
export async function finishMediaJob(
  supabase: SupabaseClient,
  actorId: string,
  jobId: string,
  outcome:
    | { state: "succeeded"; outputs: unknown[]; costCents: number }
    | { state: "failed"; reason: string }
    | { state: "cancelled" },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.rpc("finish_creative_generation_media", {
    p_id: jobId,
    p_actor: actorId,
    p_state: outcome.state,
    p_outputs: outcome.state === "succeeded" ? outcome.outputs : null,
    p_cost_cents: outcome.state === "succeeded" ? outcome.costCents : null,
    p_error: outcome.state === "failed" ? outcome.reason : null,
  });
  if (error) return { ok: false, error: "Could not finish the media generation job." };
  return { ok: true };
}
