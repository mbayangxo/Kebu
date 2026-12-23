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

import { POST } from "@/app/api/projects/[id]/yande-sales/route";

const projectId = "22222222-2222-4222-8222-222222222222";
const userId = "owner-1";

type Row = { data: unknown; error: unknown };

function queryBuilder(result: Row) {
  const merged = Object.assign(Promise.resolve(result), {}) as Promise<Row> & Record<string, () => unknown>;
  const self = () => merged;
  merged.select = self;
  merged.eq = self;
  merged.gte = self;
  merged.limit = self;
  return merged;
}

function fakeDb(rows: Row["data"]) {
  return { from: () => queryBuilder({ data: rows, error: null }) };
}

const ask = (body: unknown, opts: { origin?: string; contentType?: string } = {}) =>
  POST(
    new NextRequest(`https://kebu.test/api/projects/${projectId}/yande-sales`, {
      method: "POST",
      headers: { origin: opts.origin ?? "https://kebu.test", "Content-Type": opts.contentType ?? "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: projectId }) },
  );

const now = new Date().toISOString();
const realItems = [
  { order_id: "o1", product_id: "p1", product_name: "Shea Butter", created_at: now },
  { order_id: "o1", product_id: "p2", product_name: "Black Soap", created_at: now },
  { order_id: "o2", product_id: "p1", product_name: "Shea Butter", created_at: now },
  { order_id: "o2", product_id: "p2", product_name: "Black Soap", created_at: now },
];

beforeEach(() => {
  vi.clearAllMocks();
  aiRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  requireUser.mockResolvedValue({ supabase: {}, user: { id: userId, email: "owner@kebu.test" } });
  assertShopProjectAccess.mockResolvedValue({
    project: { id: projectId, title: "Shea Shop" },
    via: "owner",
    db: fakeDb(realItems),
  });
  yandeChat.mockResolvedValue({ reply: "Bundle Shea Butter with Black Soap.", model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande Sales route", () => {
  it("rejects a cross-origin or non-JSON request before any work", async () => {
    expect((await ask({ message: "Hi" }, { origin: "https://evil.test" })).status).toBe(403);
    expect(aiRateLimit).not.toHaveBeenCalled();
  });

  it("rate-limits before any real work", async () => {
    aiRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    expect((await ask({ message: "Hi", history: [] })).status).toBe(429);
  });

  it("503s when Yande is not configured", async () => {
    yandeConfigured.mockReturnValue(false);
    expect((await ask({ message: "Hi", history: [] })).status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("404s when the user has no real Shop access to this project", async () => {
    assertShopProjectAccess.mockResolvedValue(null);
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(404);
    expect(yandeChat).not.toHaveBeenCalled();
  });

  it("rejects an invalid or oversized body", async () => {
    expect((await ask({ message: "" })).status).toBe(400);
    expect((await ask({ message: "a".repeat(5_000) })).status).toBe(400);
  });

  it("answers for real, grounded in the real co-purchase pair — never a fabricated bundle", async () => {
    const res = await ask({ message: "What should I bundle?", history: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "Bundle Shea Butter with Black Soap." });
    const call0 = yandeChat.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain('"Shea Butter" + "Black Soap"');
    expect(call0.systemPrompt).toContain("bought together in 2 real order(s)");
    expect(call0.systemPrompt).toMatch(/never invent/i);
  });

  it("says plainly when there is not enough real order history, rather than inventing a bundle", async () => {
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, title: "New Shop" }, via: "owner", db: fakeDb([]) });
    await ask({ message: "What should I bundle?", history: [] });
    const call0 = yandeChat.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain("No product pair has been bought together at least twice yet");
  });

  it("502s cleanly when the gateway fails, never fabricating a reply", async () => {
    yandeChat.mockRejectedValue(new Error("private provider detail"));
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
