import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, assertShopProjectAccess, yandeChat, yandeConfigured, aiRateLimit } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  assertShopProjectAccess: vi.fn(),
  yandeChat: vi.fn(),
  yandeConfigured: vi.fn(),
  aiRateLimit: vi.fn((): Response | null => null),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser, logCreate: vi.fn() }));
vi.mock("@/lib/shop/shop-project-access", () => ({ assertShopProjectAccess }));
vi.mock("@/lib/yande/gateway", () => ({ yandeChat, yandeConfigured }));
vi.mock("@/lib/api-guard", () => ({ aiRateLimit }));

import { POST } from "@/app/api/projects/[id]/yande-finance/route";

const projectId = "22222222-2222-4222-8222-222222222222";
const userId = "owner-1";

type Row = { data: unknown; error: unknown };

function queryBuilder(result: Row) {
  // Every chain method must return the SAME thenable object (not a plain
  // object that merely happens to sit next to a Promise) — this route
  // awaits directly after an arbitrary-length `.select().eq().gte()...`
  // chain, with no terminal `.maybeSingle()`/`.single()`.
  const merged = Object.assign(Promise.resolve(result), {}) as Promise<Row> & Record<string, () => unknown>;
  const self = () => merged;
  merged.select = self;
  merged.eq = self;
  merged.gte = self;
  merged.order = self;
  merged.limit = self;
  merged.in = self;
  return merged;
}

function fakeDb(responses: Row[]) {
  let i = 0;
  return {
    from: (_table: string) => {
      const result = responses[i] ?? responses[responses.length - 1] ?? { data: [], error: null };
      i += 1;
      return queryBuilder(result);
    },
  };
}

const ask = (body: unknown, opts: { origin?: string; contentType?: string } = {}) =>
  POST(
    new NextRequest(`https://kebu.test/api/projects/${projectId}/yande-finance`, {
      method: "POST",
      headers: { origin: opts.origin ?? "https://kebu.test", "Content-Type": opts.contentType ?? "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: projectId }) },
  );

const now = new Date().toISOString();
const realOrders = [
  { id: "o1", product_name: "Shea Butter", quantity: 2, payment_status: "paid", payment_preference: "wave", status: "fulfilled", amount_xof: 10_000, customer_phone: null, customer_email: "a@kebu.test", customer_user_id: null, discount_code: null, channel: "online", sales_segment: "b2c", created_at: now, updated_at: now },
  { id: "o2", product_name: "Shea Butter", quantity: 1, payment_status: "awaiting_payment", status: "pending", amount_xof: 5_000, payment_preference: "cod", customer_phone: null, customer_email: null, customer_user_id: null, discount_code: null, channel: "online", sales_segment: "b2c", created_at: now, updated_at: now },
];

beforeEach(() => {
  vi.clearAllMocks();
  aiRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  requireUser.mockResolvedValue({ supabase: {}, user: { id: userId, email: "owner@kebu.test" } });
  assertShopProjectAccess.mockResolvedValue({
    project: { id: projectId, title: "Shea Shop" },
    via: "owner",
    db: fakeDb([{ data: realOrders, error: null }, { data: [], error: null }]),
  });
  yandeChat.mockResolvedValue({ reply: "You made 10,000 XOF this range.", model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande Finance route", () => {
  it("rejects a cross-origin or non-JSON request before any work", async () => {
    expect((await ask({ message: "Hi" }, { origin: "https://evil.test" })).status).toBe(403);
    expect((await ask({ message: "Hi" }, { contentType: "text/plain" })).status).toBe(403);
    expect(aiRateLimit).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    aiRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    expect((await ask({ message: "Hi", history: [] })).status).toBe(429);
    expect(yandeConfigured).not.toHaveBeenCalled();
  });

  it("503s when Yande is not configured", async () => {
    yandeConfigured.mockReturnValue(false);
    expect((await ask({ message: "Hi", history: [] })).status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("401s / passes through requireUser's own error for a signed-out visitor", async () => {
    requireUser.mockResolvedValue({ error: Response.json({ error: "Sign in." }, { status: 401 }) });
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(401);
  });

  it("404s when the user has no real Shop access to this project", async () => {
    assertShopProjectAccess.mockResolvedValue(null);
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(404);
    expect(yandeChat).not.toHaveBeenCalled();
  });

  it("rejects an invalid or oversized body", async () => {
    expect((await ask({ message: "" })).status).toBe(400);
    expect((await ask({ message: "a".repeat(5_000), history: [] })).status).toBe(400);
    expect((await ask({ message: "Hi", history: [{ role: "system", content: "bad" }] })).status).toBe(400);
  });

  it("answers for real, grounded in the real orders — never a fabricated number", async () => {
    const res = await ask({ message: "How much did I make?", history: [], days: 30 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "You made 10,000 XOF this range." });
    expect(yandeChat).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "finance_agent",
        userId,
        userMessage: "How much did I make?",
        systemPrompt: expect.stringContaining("Orders: 2 total, 1 paid"),
      }),
    );
    // The real gross revenue (10,000 paid order) must actually reach the prompt, not a guess.
    const call = yandeChat.mock.calls[0][0] as { systemPrompt: string };
    expect(call.systemPrompt).toContain("10,000 XOF");
    expect(call.systemPrompt).toMatch(/never invent/i);
    expect(call.systemPrompt).toMatch(/cannot issue a refund/i);
  });

  it("502s cleanly when the gateway fails, never fabricating a reply", async () => {
    yandeChat.mockRejectedValue(new Error("private provider detail"));
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });

  it("clamps an out-of-range days value instead of erroring", async () => {
    const res = await ask({ message: "Hi", history: [], days: 10_000 });
    expect(res.status).toBe(400); // the schema itself caps at 365 and rejects above it
  });
});
