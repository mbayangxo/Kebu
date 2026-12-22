import { describe, it, expect, vi } from "vitest";
import { createPostgresMediaJobStore, finishMediaJob } from "@/lib/studio/media-job-store-postgres";
import { mediaRequest } from "@/lib/studio/media-generation-contract";

const actorId = "123e4567-e89b-42d3-a456-426614174000";
const request = mediaRequest.parse({
  capability: "text-to-image",
  businessId: actorId,
  projectId: actorId,
  requestKey: "unique-request-123",
  prompt: "Cabin",
  sourceAssetIds: [],
  maxCostCents: 500,
});

function fakeSupabase(rpcImpl: (fn: string, args: unknown) => { data: unknown; error: unknown }) {
  return { rpc: vi.fn(rpcImpl) } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

describe("Postgres-backed MediaJobStore — one RPC per operation, not a fake client transaction", () => {
  it("reserve() calls reserve_creative_generation_media with the request as-is and maps a 'reserved' row to kind: new", async () => {
    const supabase = fakeSupabase((fn, args) => {
      expect(fn).toBe("reserve_creative_generation_media");
      expect(args).toEqual({ p_actor: actorId, p_business: request.businessId, p_provider: "openai", p_request: request });
      return { data: { id: "job-1", state: "reserved" }, error: null };
    });
    const store = createPostgresMediaJobStore(supabase, actorId);
    const result = await store.reserve(actorId, request, "openai");
    expect(result).toEqual({ kind: "new", jobId: "job-1" });
  });

  it("reserve() maps a non-'reserved' row (the idempotent replay path) to kind: existing", async () => {
    const supabase = fakeSupabase(() => ({ data: { id: "job-1", state: "running" }, error: null }));
    const store = createPostgresMediaJobStore(supabase, actorId);
    const result = await store.reserve(actorId, request, "openai");
    expect(result).toEqual({ kind: "existing", jobId: "job-1" });
  });

  it("reserve() throws a clear error when the RPC rejects a reused key with different content", async () => {
    const supabase = fakeSupabase(() => ({ data: null, error: { message: "Request key already used for a different request" } }));
    const store = createPostgresMediaJobStore(supabase, actorId);
    await expect(store.reserve(actorId, request, "openai")).rejects.toThrow(/different request/);
  });

  it("reserve() refuses to run for an actor other than the one the store was created for", async () => {
    const supabase = fakeSupabase(() => ({ data: { id: "job-1", state: "reserved" }, error: null }));
    const store = createPostgresMediaJobStore(supabase, actorId);
    await expect(store.reserve("someone-else", request, "openai")).rejects.toThrow("Store actor mismatch");
  });

  it("attachReceipt() calls attach_creative_generation_media_receipt with the store's actor and the receipt", async () => {
    const supabase = fakeSupabase((fn, args) => {
      expect(fn).toBe("attach_creative_generation_media_receipt");
      expect(args).toEqual({ p_id: "job-1", p_actor: actorId, p_provider_job_id: "remote-1", p_state: "running" });
      return { data: {}, error: null };
    });
    const store = createPostgresMediaJobStore(supabase, actorId);
    await expect(store.attachReceipt("job-1", { providerJobId: "remote-1", state: "running" })).resolves.toBeUndefined();
  });

  it("attachReceipt() surfaces a clear error when the RPC rejects the transition", async () => {
    const supabase = fakeSupabase(() => ({ data: null, error: { message: "boom" } }));
    const store = createPostgresMediaJobStore(supabase, actorId);
    await expect(store.attachReceipt("job-1", { providerJobId: "remote-1", state: "running" })).rejects.toThrow("Job cannot accept receipt");
  });

  it("markSubmissionUncertain() calls mark_creative_generation_media_uncertain with the store's actor", async () => {
    const supabase = fakeSupabase((fn, args) => {
      expect(fn).toBe("mark_creative_generation_media_uncertain");
      expect(args).toEqual({ p_id: "job-1", p_actor: actorId });
      return { data: {}, error: null };
    });
    const store = createPostgresMediaJobStore(supabase, actorId);
    await expect(store.markSubmissionUncertain("job-1")).resolves.toBeUndefined();
  });

  it("finishMediaJob() reports success with outputs/costCents and failure with a reason, never both", async () => {
    const calls: unknown[] = [];
    const supabase = fakeSupabase((fn, args) => {
      calls.push({ fn, args });
      return { data: {}, error: null };
    });

    await finishMediaJob(supabase, actorId, "job-1", { state: "succeeded", outputs: [{ assetId: "a" }], costCents: 42 });
    expect(calls[0]).toEqual({
      fn: "finish_creative_generation_media",
      args: { p_id: "job-1", p_actor: actorId, p_state: "succeeded", p_outputs: [{ assetId: "a" }], p_cost_cents: 42, p_error: null },
    });

    await finishMediaJob(supabase, actorId, "job-1", { state: "failed", reason: "Provider timed out" });
    expect(calls[1]).toEqual({
      fn: "finish_creative_generation_media",
      args: { p_id: "job-1", p_actor: actorId, p_state: "failed", p_outputs: null, p_cost_cents: null, p_error: "Provider timed out" },
    });
  });

  it("finishMediaJob() returns ok:false rather than throwing when the RPC rejects the completion", async () => {
    const supabase = fakeSupabase(() => ({ data: null, error: { message: "boom" } }));
    const result = await finishMediaJob(supabase, actorId, "job-1", { state: "cancelled" });
    expect(result).toEqual({ ok: false, error: "Could not finish the media generation job." });
  });
});
