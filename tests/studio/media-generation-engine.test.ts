import { describe, it, expect, vi } from "vitest";
import { advanceMediaGeneration } from "@/lib/studio/media-generation-engine";
import type { MediaGenerationAdapter, MediaPoll } from "@/lib/studio/media-generation-contract";

const jobId = "job-1";
const actorId = "actor-1";

function fakeAdmin(claimed: unknown, finishError: unknown = null) {
  const rpc = vi.fn((fn: string) => {
    if (fn === "claim_creative_generation_media") return Promise.resolve({ data: claimed, error: null });
    if (fn === "finish_creative_generation_media") return Promise.resolve({ data: {}, error: finishError });
    if (fn === "release_creative_generation_media_lease") return Promise.resolve({ data: null, error: null });
    return Promise.resolve({ data: null, error: null });
  });
  return { rpc } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

function fakeAdapter(id: string, poll: (providerJobId: string) => Promise<MediaPoll>): MediaGenerationAdapter {
  return {
    id,
    capabilities: ["text-to-image"],
    submit: vi.fn(),
    poll,
    cancel: vi.fn(),
  };
}

const claimedRow = (overrides: Record<string, unknown> = {}) => ({
  id: jobId,
  actor_id: actorId,
  lease_token: "lease-1",
  data: { providerId: "openai", providerJobId: "remote-1", ...overrides },
});

describe("advanceMediaGeneration — the media job poll-loop worker", () => {
  it("returns null when there is nothing to claim", async () => {
    const admin = fakeAdmin(null);
    const result = await advanceMediaGeneration(admin, []);
    expect(result).toBeNull();
  });

  it("treats a claim RPC's all-null composite result the same as nothing to claim", async () => {
    // RETURNS <composite> (not SETOF): a NULL result comes back as a row of
    // nulls, not an absent row — advanceMediaGeneration must check .id, not
    // just truthiness of the returned object.
    const admin = fakeAdmin({ id: null, actor_id: null, lease_token: null, data: null });
    const result = await advanceMediaGeneration(admin, []);
    expect(result).toBeNull();
  });

  it("leaves the lease to expire when no configured adapter matches the job's providerId", async () => {
    const admin = fakeAdmin(claimedRow());
    const result = await advanceMediaGeneration(admin, []); // no adapters configured
    expect(result).toEqual({ id: jobId, state: "queued" });
    expect(admin.rpc).not.toHaveBeenCalledWith("finish_creative_generation_media", expect.anything());
  });

  it("finishes the job as succeeded when the adapter reports success, and clears the lease via finish", async () => {
    const admin = fakeAdmin(claimedRow());
    const adapter = fakeAdapter("openai", async () => ({
      state: "succeeded",
      outputs: [{ assetId: "a1", mimeType: "image/png", byteLength: 10, model: "test" }],
      costCents: 5,
    }));
    const result = await advanceMediaGeneration(admin, [adapter]);
    expect(result).toEqual({ id: jobId, state: "succeeded" });
    expect(admin.rpc).toHaveBeenCalledWith("finish_creative_generation_media", {
      p_id: jobId,
      p_actor: actorId,
      p_state: "succeeded",
      p_outputs: [{ assetId: "a1", mimeType: "image/png", byteLength: 10, model: "test" }],
      p_cost_cents: 5,
      p_error: null,
    });
  });

  it("finishes the job as failed with the adapter's reason", async () => {
    const admin = fakeAdmin(claimedRow());
    const adapter = fakeAdapter("openai", async () => ({ state: "failed", reason: "Provider rejected the prompt" }));
    const result = await advanceMediaGeneration(admin, [adapter]);
    expect(result).toEqual({ id: jobId, state: "failed" });
    expect(admin.rpc).toHaveBeenCalledWith("finish_creative_generation_media", {
      p_id: jobId,
      p_actor: actorId,
      p_state: "failed",
      p_outputs: null,
      p_cost_cents: null,
      p_error: "Provider rejected the prompt",
    });
  });

  it("releases the lease without finishing when the adapter reports still in progress", async () => {
    const admin = fakeAdmin(claimedRow());
    const adapter = fakeAdapter("openai", async () => ({ state: "running" }));
    const result = await advanceMediaGeneration(admin, [adapter]);
    expect(result).toEqual({ id: jobId, state: "running" });
    expect(admin.rpc).toHaveBeenCalledWith("release_creative_generation_media_lease", { p_id: jobId, p_actor: actorId });
    expect(admin.rpc).not.toHaveBeenCalledWith("finish_creative_generation_media", expect.anything());
  });

  it("leaves the lease to expire for a retry when the adapter throws (an ambiguous poll failure)", async () => {
    const admin = fakeAdmin(claimedRow());
    const adapter = fakeAdapter("openai", async () => {
      throw new Error("network blip");
    });
    const result = await advanceMediaGeneration(admin, [adapter]);
    expect(result).toEqual({ id: jobId, state: "queued" });
    expect(admin.rpc).not.toHaveBeenCalledWith("finish_creative_generation_media", expect.anything());
  });

  it("leaves the lease to expire for a retry when finish itself fails to persist", async () => {
    const admin = fakeAdmin(claimedRow(), { message: "db unavailable" });
    const adapter = fakeAdapter("openai", async () => ({ state: "cancelled" }));
    const result = await advanceMediaGeneration(admin, [adapter]);
    expect(result).toEqual({ id: jobId, state: "queued" });
  });
});
