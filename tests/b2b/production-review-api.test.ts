import { describe, expect, it, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/b2b/rfq/[id]/reviews/route";

const { rpc, getUser } = vi.hoisted(() => ({ rpc: vi.fn(), getUser: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc, auth: { getUser } }) }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));

const id = "a1d28088-9583-44e7-b60a-1b81da645d8e";
const submission = { revision: 1, item: "sample", action: "submit", note: " Sample B " };
function post(body: object, origin = "https://local.test") {
  const request = new NextRequest("https://local.test/api/b2b/rfq/" + id + "/reviews", {
    method: "POST", headers: { origin, host: "local.test", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return POST(request, { params: Promise.resolve({ id }) });
}
describe("ASKAAN production review endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "supplier" } } });
  });
  it("rejects cross-origin writes and missing sessions", async () => {
    expect((await post(submission, "https://unrelated.test")).status).toBe(403);
    getUser.mockResolvedValueOnce({ data: { user: null } });
    expect((await post(submission)).status).toBe(401);
    expect(rpc).not.toHaveBeenCalled();
  });
  it("rejects caller-supplied identity and invalid revisions", async () => {
    for (const extra of [{ actor: id }, { business_id: id }, { note: "  " }, { revision: -1 }]) {
      expect((await post({ ...submission, ...extra })).status).toBe(400);
    }
    expect(rpc).not.toHaveBeenCalled();
  });
  it("passes validated input to the authenticated RPC", async () => {
    rpc.mockResolvedValueOnce({ data: 2, error: null });
    const result = await post(submission);
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ revision: 2 });
    expect(rpc).toHaveBeenCalledWith("askaan_review_production", {
      p_thread: id, p_revision: 1, p_item: "sample", p_action: "submit", p_note: "Sample B",
    });
  });
  it("distinguishes access, stale decisions and unavailable storage without leaking SQL details", async () => {
    for (const [code, status] of [["42501", 403], ["40001", 409], ["XX000", 503]]) {
      rpc.mockResolvedValueOnce({ error: { code, message: "internal detail" } });
      const result = await post(submission);
      expect(result.status).toBe(status);
      expect(await result.text()).not.toContain("internal detail");
    }
  });
});

describe("Supplier factory assignment", () => {
  it("requires supplier access, rejects identity overrides and reports collisions", async () => {
    const { POST: assign } = await import("@/app/api/b2b/rfq/[id]/factory/route");
    const request = (body: object) => assign(new NextRequest("https://local.test/api/b2b/rfq/" + id + "/factory", {
      method: "POST", headers: { host: "local.test", origin: "https://local.test" }, body: JSON.stringify(body),
    }), { params: Promise.resolve({ id }) });
    getUser.mockResolvedValue({ data: { user: { id: "manager" } } });
    expect((await request({ batchId: id, sellerId: id })).status).toBe(400);
    for (const [code, status] of [["42501", 403], ["23505", 409], ["P0001", 409], ["XX000", 503]]) {
      rpc.mockResolvedValueOnce({ error: { code } });
      expect((await request({ batchId: id })).status).toBe(status);
    }
    rpc.mockResolvedValueOnce({ error: null });
    expect((await request({ batchId: id })).status).toBe(201);
    expect(rpc).toHaveBeenLastCalledWith("askaan_assign_batch", { p_thread: id, p_batch: id });
  });
});
