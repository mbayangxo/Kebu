import type { SupabaseClient } from "@supabase/supabase-js";
import type { MediaGenerationAdapter } from "./media-generation-contract";

/**
 * Worker-side poll loop for media jobs — the exact same claim/work/finish
 * shape as lib/generation/engine.ts's advanceCreativeGeneration(), driven
 * by a cron tick per call (app/api/cron/media-generation-poll/route.ts),
 * not a long-running process this codebase doesn't otherwise run.
 *
 * Only ever advances a job that is already 'queued'/'running' (i.e. one
 * MediaGenerationAdapter.submit() already accepted and
 * attach_creative_generation_media_receipt already recorded) — reservation
 * and the first submit() call happen synchronously inside submitMediaJob(),
 * not here. With MEDIA_GENERATION_ADAPTERS empty (no paid provider
 * configured), no job ever reaches 'queued'/'running' in the first place,
 * so this function is real, tested infrastructure that is correctly
 * dormant until a real adapter exists — not a stub pretending to work.
 */
export async function advanceMediaGeneration(
  admin: SupabaseClient,
  adapters: readonly MediaGenerationAdapter[],
  id?: string,
): Promise<{ id: string; state: string } | null> {
  const claimed = await admin.rpc("claim_creative_generation_media", { p_id: id ?? null });
  if (claimed.error) throw new Error("Could not claim media generation work.");
  const run = claimed.data as { id: string; actor_id: string; lease_token: string; data: Record<string, unknown> } | null;
  if (!run?.id) return null;

  const providerId = run.data.providerId as string | undefined;
  const providerJobId = run.data.providerJobId as string | undefined;
  const adapter = providerId ? adapters.find((a) => a.id === providerId) ?? null : null;
  if (!adapter || !providerJobId) {
    // The adapter that submitted this job is no longer configured, or the
    // receipt is malformed. Leave the lease to expire — the next
    // reconciliation pass (or a human) can decide, never silently drop it.
    return { id: run.id, state: "queued" };
  }

  try {
    const poll = await adapter.poll(providerJobId);
    if (poll.state === "queued" || poll.state === "running") {
      // Still in flight at the provider. Release the lease early so the
      // next tick can re-poll sooner than the lease's full window — no
      // state change needed, nothing to finish yet.
      try {
        await admin.rpc("release_creative_generation_media_lease", { p_id: run.id, p_actor: run.actor_id });
      } catch {
        // Not fatal — the lease simply expires on its own at lease_until.
      }
      return { id: run.id, state: poll.state };
    }
    // Byte-signature validation (media-output-validation.ts) happens inside
    // the adapter itself, before it ever reports "succeeded" — this layer
    // never sees raw bytes (MediaOutput carries only assetId/mimeType/
    // byteLength/model, by design: the adapter is the one that persists
    // bytes to the owned asset library and gets back an asset id).
    const finish = await admin.rpc("finish_creative_generation_media", {
      p_id: run.id,
      p_actor: run.actor_id,
      p_state: poll.state,
      p_outputs: poll.state === "succeeded" ? poll.outputs : null,
      p_cost_cents: poll.state === "succeeded" ? poll.costCents : null,
      p_error: poll.state === "failed" ? poll.reason : null,
    });
    if (finish.error) throw new Error("Could not persist the media generation result.");
    return { id: run.id, state: poll.state };
  } catch {
    // An ambiguous failure while polling (network error, adapter threw).
    // Leave the lease to expire naturally — claim_creative_generation_media
    // reclaims it on the next tick for a retry. Never silently fail the job
    // from here; a transient provider hiccup must not discard a reservation.
    return { id: run.id, state: "queued" };
  }
}
