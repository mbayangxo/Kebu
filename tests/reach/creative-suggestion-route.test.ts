import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, assertProjectEditorAccess, dbForProjectAccess, yandeStructured, yandeConfigured, builderRateLimit } =
  vi.hoisted(() => ({
    requireUser: vi.fn(),
    assertProjectEditorAccess: vi.fn(),
    dbForProjectAccess: vi.fn(),
    yandeStructured: vi.fn(),
    yandeConfigured: vi.fn(),
    builderRateLimit: vi.fn((): Response | null => null),
  }));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/create/project-access", () => ({ assertProjectEditorAccess, dbForProjectAccess }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured, yandeConfigured }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));

import { POST } from "@/app/api/reach/creative-suggestion/route";

const userId = "owner-1";
const projectId = "22222222-2222-4222-8222-222222222222";

function request(body: unknown) {
  return new Request("https://kebu.test/api/reach/creative-suggestion", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const call = (body: unknown) => POST(request(body));

function fakeProductsDb(rows: { name: string; price_label: string }[]) {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    limit: () => Promise.resolve({ data: rows, error: null }),
  };
  return { from: () => builder };
}

beforeEach(() => {
  vi.clearAllMocks();
  builderRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  requireUser.mockResolvedValue({ supabase: {}, user: { id: userId, email: "owner@kebu.test" } });
  yandeStructured.mockResolvedValue({
    output: { headline: "Fresh shea butter, now live", creativeNote: "Real, unrefined shea butter — order today." },
    model: "claude-sonnet-5-5",
    inputTokens: 1,
    outputTokens: 1,
  });
});

describe("Yande Marketing — Reach creative suggestion route", () => {
  it("503s when Yande is not configured, before any DB work", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await call({ title: "Shea sale" });
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("rejects an invalid body", async () => {
    expect((await call({ title: "" })).status).toBe(400);
    expect((await call({ title: "a".repeat(200) })).status).toBe(400);
  });

  it("400s an invalid destination URL", async () => {
    const res = await call({ title: "Shea sale", destinationUrl: "javascript:alert(1)" });
    expect(res.status).toBe(400);
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("404s when the user has no real access to the given project", async () => {
    assertProjectEditorAccess.mockResolvedValue(null);
    const res = await call({ title: "Shea sale", projectId });
    expect(res.status).toBe(404);
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("grounds the suggestion only in the title when there is no project (external destination)", async () => {
    const res = await call({ title: "Shea sale", destinationUrl: "https://example.com/promo" });
    expect(res.status).toBe(200);
    expect(assertProjectEditorAccess).not.toHaveBeenCalled();
    const call0 = yandeStructured.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain('Design or page title: "Shea sale"');
    expect(call0.systemPrompt).toMatch(/Nothing is known about what is actually there/);
  });

  it("grounds the suggestion in the real shop title and real active products when a project is given", async () => {
    assertProjectEditorAccess.mockResolvedValue({ project: { id: projectId, title: "Shea Shop" }, via: "owner" });
    dbForProjectAccess.mockReturnValue(fakeProductsDb([{ name: "Shea Butter 250g", price_label: "3,000 XOF" }]));
    const res = await call({ title: "Shea sale", projectId });
    expect(res.status).toBe(200);
    const call0 = yandeStructured.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain('"Shea Shop"');
    expect(call0.systemPrompt).toContain("Shea Butter 250g (3,000 XOF)");
    expect(call0.systemPrompt).toMatch(/never invent/i);
  });

  it("says plainly when the shop has no products yet, rather than inventing one", async () => {
    assertProjectEditorAccess.mockResolvedValue({ project: { id: projectId, title: "New Shop" }, via: "owner" });
    dbForProjectAccess.mockReturnValue(fakeProductsDb([]));
    await call({ title: "Launch", projectId });
    const call0 = yandeStructured.mock.calls[0][0] as { systemPrompt: string };
    expect(call0.systemPrompt).toContain("No products are listed in that shop yet");
  });

  it("returns the real suggestion for real on success", async () => {
    const res = await call({ title: "Shea sale" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      suggestion: { headline: "Fresh shea butter, now live", creativeNote: "Real, unrefined shea butter — order today." },
    });
  });

  it("502s cleanly when the gateway fails, never fabricating a suggestion", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await call({ title: "Shea sale" });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
