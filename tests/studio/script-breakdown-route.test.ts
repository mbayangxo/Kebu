import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, loadActiveWorkspaceScope, assertSameOriginMutation, builderRateLimit, yandeStructured, yandeConfigured } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  loadActiveWorkspaceScope: vi.fn(),
  assertSameOriginMutation: vi.fn((): Response | null => null),
  builderRateLimit: vi.fn((): Response | null => null),
  yandeStructured: vi.fn(),
  yandeConfigured: vi.fn(),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope }));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertSameOriginMutation }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured, yandeConfigured }));

import { POST as createBreakdown } from "@/app/api/studio/film/script-breakdown/route";
import { POST as acceptBreakdown } from "@/app/api/studio/film/script-breakdown/[id]/accept/route";

const userId = "owner-1";
const productionId = "11111111-1111-4111-8111-111111111111";
const breakdownId = "22222222-2222-4222-8222-222222222222";

function post(url: string, body: unknown) {
  return new Request(`https://kebu.test${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

const realProposal = {
  characters: [{ name: "Amara", description: "A dockworker turned captain." }],
  scenes: [{ heading: "EXT. HARBOUR - DUSK", summary: "x", locationName: "The harbour" }],
  locations: [{ name: "The harbour", description: "A working harbour." }],
  shotList: [], lightingRequirements: [], wardrobeSchedule: [], props: [], vfxRequirements: [],
};

function fakeTable(opts: { insertResult?: { data: unknown; error: unknown }; maybeSingleResult?: { data: unknown; error: unknown } } = {}) {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    order: () => builder,
    limit: () => builder,
    update: () => builder,
    insert: () => builder,
    single: () => Promise.resolve(opts.insertResult ?? { data: null, error: null }),
    maybeSingle: () => Promise.resolve(opts.maybeSingleResult ?? { data: null, error: null }),
  };
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  assertSameOriginMutation.mockReturnValue(null);
  builderRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  loadActiveWorkspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

describe("Script Intelligence — generate breakdown route (real AI call, simulated provider)", () => {
  it("503s when Yandé is not configured, before any call", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await createBreakdown(post("/api/studio/film/script-breakdown", { productionId, scriptText: "INT. ROOM - DAY" }));
    expect(res.status).toBe(503);
    expect(yandeStructured).not.toHaveBeenCalled();
  });

  it("400s a missing script", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable() }, user: { id: userId } });
    const res = await createBreakdown(post("/api/studio/film/script-breakdown", { productionId, scriptText: "" }));
    expect(res.status).toBe(400);
  });

  it("saves the real structured proposal with status 'proposed' — never auto-applied", async () => {
    yandeStructured.mockResolvedValue({ output: realProposal, model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
    const row = { id: breakdownId, status: "proposed", proposal: realProposal };
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ insertResult: { data: row, error: null } }) }, user: { id: userId } });
    const res = await createBreakdown(post("/api/studio/film/script-breakdown", { productionId, scriptText: "INT. HARBOUR OFFICE - DAY\nAmara counts the crates." }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.breakdown.status).toBe("proposed");
    expect(body.breakdown.proposal.characters[0].name).toBe("Amara");
    // Grounded only in the real script text passed in — never a hardcoded example.
    const call0 = yandeStructured.mock.calls[0][0] as { data: { script: string } };
    expect(call0.data.script).toContain("Amara counts the crates");
  });

  it("502s cleanly when the gateway fails, never fabricating a breakdown", async () => {
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable() }, user: { id: userId } });
    const res = await createBreakdown(post("/api/studio/film/script-breakdown", { productionId, scriptText: "INT. ROOM - DAY" }));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});

describe("Script Intelligence — accept route (the real human-review gate)", () => {
  it("404s a breakdown that doesn't exist", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ maybeSingleResult: { data: null, error: null } }) }, user: { id: userId } });
    const res = await acceptBreakdown(new Request("https://kebu.test", { method: "POST" }), { params: Promise.resolve({ id: breakdownId }) });
    expect(res.status).toBe(404);
  });

  it("409s a breakdown that was already accepted — accepting is not idempotent-by-accident", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ maybeSingleResult: { data: { id: breakdownId, status: "accepted", proposal: realProposal, production_id: productionId, owner_id: userId, business_id: null }, error: null } }) }, user: { id: userId } });
    const res = await acceptBreakdown(new Request("https://kebu.test", { method: "POST" }), { params: Promise.resolve({ id: breakdownId }) });
    expect(res.status).toBe(409);
  });

  it("creates the real character and location from the proposal, then marks it accepted", async () => {
    const tables: Record<string, unknown> = {
      studio_script_breakdowns: fakeTable({ maybeSingleResult: { data: { id: breakdownId, status: "proposed", proposal: realProposal, production_id: productionId, owner_id: userId, business_id: null }, error: null } }),
      studio_characters: fakeTable({ insertResult: { data: { id: "char-1", name: "Amara" }, error: null } }),
      studio_locations: fakeTable({ insertResult: { data: { id: "loc-1", name: "The harbour" }, error: null } }),
    };
    requireUser.mockResolvedValue({ supabase: { from: (t: string) => tables[t] }, user: { id: userId } });
    const res = await acceptBreakdown(new Request("https://kebu.test", { method: "POST" }), { params: Promise.resolve({ id: breakdownId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.accepted).toBe(true);
    expect(body.createdCharacters).toEqual([{ id: "char-1", name: "Amara" }]);
    expect(body.createdLocations).toEqual([{ id: "loc-1", name: "The harbour" }]);
  });
});
