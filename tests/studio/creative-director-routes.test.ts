import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, loadActiveWorkspaceScope, assertSameOriginMutation, builderRateLimit, yandeStructured, yandeConfigured, isAiEnabledForCaller, compileBrandBrain, brandBrainFromRow } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  loadActiveWorkspaceScope: vi.fn(),
  assertSameOriginMutation: vi.fn((): Response | null => null),
  builderRateLimit: vi.fn((): Response | null => null),
  yandeStructured: vi.fn(),
  yandeConfigured: vi.fn(),
  isAiEnabledForCaller: vi.fn(),
  compileBrandBrain: vi.fn(),
  brandBrainFromRow: vi.fn(),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope }));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertSameOriginMutation }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured, yandeConfigured }));
vi.mock("@/lib/yande/ai-independence", () => ({ isAiEnabledForCaller }));
vi.mock("@/lib/create/brand-brain", async () => {
  const actual = await vi.importActual<typeof import("@/lib/create/brand-brain")>("@/lib/create/brand-brain");
  return { ...actual, compileBrandBrain, brandBrainFromRow };
});

import { GET as getBoards, POST as createBoard, PATCH as appendItem } from "@/app/api/studio/creative-director/boards/route";
import { POST as analyzeBoard } from "@/app/api/studio/creative-director/analyze/route";
import { POST as proposeBoard } from "@/app/api/studio/creative-director/propose/route";
import { POST as suggestConcept } from "@/app/api/studio/creative-director/boards/[id]/suggest-concept/route";
import { POST as suggestAnnotation } from "@/app/api/studio/creative-director/boards/[id]/suggest-annotation/route";

const userId = "owner-1";
const boardId = "11111111-1111-4111-8111-111111111111";

function post(url: string, body: unknown) { return new Request(`https://kebu.test${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function patch(url: string, body: unknown) { return new Request(`https://kebu.test${url}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }

function fakeTable(opts: { rows?: unknown[]; insertResult?: { data: unknown; error: unknown }; maybeSingleResult?: { data: unknown; error: unknown }; updateResult?: { data: unknown; error: unknown } } = {}) {
  // The real route calls .maybeSingle() twice when both are set: once to load the existing
  // board (maybeSingleResult), then again after .update() to return the saved result
  // (updateResult) — a plain return value can't tell those two calls apart, so this tracks order.
  let maybeSingleCalls = 0;
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    order: () => builder,
    limit: () => builder,
    insert: () => builder,
    update: () => builder,
    single: () => Promise.resolve(opts.insertResult ?? { data: null, error: null }),
    maybeSingle: () => {
      maybeSingleCalls += 1;
      if (opts.maybeSingleResult && opts.updateResult) {
        return Promise.resolve(maybeSingleCalls === 1 ? opts.maybeSingleResult : opts.updateResult);
      }
      return Promise.resolve(opts.maybeSingleResult ?? opts.updateResult ?? { data: null, error: null });
    },
    then: (resolve: (v: { data: unknown; error: unknown }) => unknown) => resolve({ data: opts.rows ?? [], error: null }),
  };
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  assertSameOriginMutation.mockReturnValue(null);
  builderRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  isAiEnabledForCaller.mockResolvedValue({ enabled: true });
  loadActiveWorkspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

describe("Creative Director boards route", () => {
  it("GET lists a real board with its real items", async () => {
    const row = { id: boardId, owner_id: userId, business_id: null, title: "Harbour board", items: [{ kind: "note", text: "x" }] };
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ rows: [row] }) }, user: { id: userId } });
    const res = await getBoards(new Request("http://local.test/api/studio/creative-director/boards"));
    expect(res.status).toBe(200);
    expect((await res.json()).boards[0]).toMatchObject({ id: boardId, title: "Harbour board" });
  });

  it("POST creates a real board", async () => {
    const row = { id: boardId, owner_id: userId, business_id: null, title: "New board", items: [] };
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ insertResult: { data: row, error: null } }) }, user: { id: userId } });
    const res = await createBoard(post("/api/studio/creative-director/boards", { title: "New board", items: [] }));
    expect(res.status).toBe(201);
    expect((await res.json()).board.title).toBe("New board");
  });

  it("PATCH 404s a board that doesn't belong to the caller (RLS-filtered load)", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ maybeSingleResult: { data: null, error: null } }) }, user: { id: userId } });
    const res = await appendItem(patch("/api/studio/creative-director/boards", { id: boardId, appendItem: { kind: "note", text: "x" } }));
    expect(res.status).toBe(404);
  });

  it("PATCH appends the real new item onto the real existing items, dropping nothing", async () => {
    const existing = { id: boardId, owner_id: userId, business_id: null, title: "Harbour board", items: [{ kind: "note", text: "first" }] };
    const updated = { ...existing, items: [{ kind: "note", text: "first" }, { kind: "note", text: "second" }] };
    // The route calls .from("studio_creative_director_boards") twice (load, then update) — one
    // shared table instance so its call-order tracking (load first, update second) actually holds.
    const table = fakeTable({ maybeSingleResult: { data: existing, error: null }, updateResult: { data: updated, error: null } });
    requireUser.mockResolvedValue({ supabase: { from: () => table }, user: { id: userId } });
    const res = await appendItem(patch("/api/studio/creative-director/boards", { id: boardId, appendItem: { kind: "note", text: "second" } }));
    expect(res.status).toBe(200);
    expect((await res.json()).board.items).toHaveLength(2);
  });
});

describe("Creative Director inspiration analysis route (TAAR receiving side, real AI call simulated)", () => {
  const realItems = [{ kind: "reference" as const, source: "upload" as const, mediaUrl: "/x.jpg", mediaType: "image" as const, attribution: "" }];

  it("503s when Yandé is not configured, before any auth or DB work", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await analyzeBoard(post("/api/studio/creative-director/analyze", { items: realItems }));
    expect(res.status).toBe(503);
    expect(requireUser).not.toHaveBeenCalled();
  });

  it("400s with no items", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable() }, user: { id: userId } });
    yandeConfigured.mockReturnValue(true);
    const res = await analyzeBoard(post("/api/studio/creative-director/analyze", { items: [] }));
    expect(res.status).toBe(400);
  });

  it("blocks provider requests for a disabled account while allowing manual board creation", async () => {
    isAiEnabledForCaller.mockResolvedValue({ enabled: false, scope: "account" });
    const row = { id: boardId, owner_id: userId, business_id: null, title: "Manual board", items: [{ kind: "note", text: "Manual direction" }] };
    requireUser.mockResolvedValue({
      supabase: { from: () => fakeTable({ insertResult: { data: row, error: null }, maybeSingleResult: { data: row, error: null } }) },
      user: { id: userId },
    });
    expect((await analyzeBoard(post("/api/studio/creative-director/analyze", { items: realItems }))).status).toBe(403);
    expect((await proposeBoard(post("/api/studio/creative-director/propose", { brief: "Light from a harbour at dusk" }))).status).toBe(403);
    const boardPath = `/api/studio/creative-director/boards/${boardId}`;
    const params = { params: Promise.resolve({ id: boardId }) };
    const suggestion = { instruction: "Explore a cooler palette" };
    expect((await suggestConcept(post(`${boardPath}/suggest-concept`, suggestion), params)).status).toBe(403);
    expect((await suggestAnnotation(post(`${boardPath}/suggest-annotation`, suggestion), params)).status).toBe(403);
    expect(yandeStructured).not.toHaveBeenCalled();
    expect(isAiEnabledForCaller).toHaveBeenCalledWith(expect.objectContaining({ userId, requireConfirmedPreference: true }));
    expect((await createBoard(post("/api/studio/creative-director/boards", { title: "Manual board", items: [] }))).status).toBe(201);
  });

  it("analyzes the real board without a Brand Brain, saying plainly that none exists", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable() }, user: { id: userId } });
    yandeStructured.mockResolvedValue({ output: { aestheticCharacteristics: ["warm", "desaturated"], dominantColors: ["#B84126"], techniqueNotes: "x", brandBrainComparison: "No Brand Brain profile is available yet.", originalConceptDirection: "A genuinely new direction, not a copy." }, model: "m", inputTokens: 1, outputTokens: 1 });
    const res = await analyzeBoard(post("/api/studio/creative-director/analyze", { items: realItems }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.analysis.originalConceptDirection).toMatch(/not a copy/);
    const call0 = yandeStructured.mock.calls[0][0] as { systemPrompt: string; data: { brandBrain: unknown } };
    expect(call0.systemPrompt).toMatch(/No Brand Brain profile is available/);
    expect(call0.data.brandBrain).toBeNull();
  });

  it("grounds the comparison in the real Brand Kit when one is given and found", async () => {
    const brandKitId = "22222222-2222-4222-8222-222222222222";
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable({ maybeSingleResult: { data: { id: brandKitId }, error: null } }) }, user: { id: userId } });
    brandBrainFromRow.mockReturnValue({ id: brandKitId, revision: 1, profile: {} });
    compileBrandBrain.mockReturnValue({ constraints: { palette: ["#B84126"], fonts: ["Fraunces"], motion: { enabled: true } } });
    yandeStructured.mockResolvedValue({ output: { aestheticCharacteristics: [], dominantColors: [], techniqueNotes: "", brandBrainComparison: "Matches the real palette.", originalConceptDirection: "x" }, model: "m", inputTokens: 1, outputTokens: 1 });
    const res = await analyzeBoard(post("/api/studio/creative-director/analyze", { items: realItems, brandKitId }));
    expect(res.status).toBe(200);
    const call0 = yandeStructured.mock.calls[0][0] as { systemPrompt: string; data: { brandBrain: unknown } };
    expect(call0.systemPrompt).toMatch(/real Brand Brain profile/);
    expect(call0.data.brandBrain).toMatchObject({ palette: ["#B84126"] });
  });

  it("502s cleanly when the gateway fails, never fabricating an analysis", async () => {
    requireUser.mockResolvedValue({ supabase: { from: () => fakeTable() }, user: { id: userId } });
    yandeStructured.mockRejectedValue(new Error("private provider detail"));
    const res = await analyzeBoard(post("/api/studio/creative-director/analyze", { items: realItems }));
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});

describe("Yandé board proposal", () => {
  const path = "/api/studio/creative-director/propose";
  const brief = {brief:"Design an editorial shoot for blue ceramics."};
  const identity = "11111111-1111-4111-8111-111111111112";
  beforeEach(() => { requireUser.mockResolvedValue({user:{id:identity},supabase:{}}); });
  it("returns native editable items and performs no writes before review", async () => {
    yandeStructured.mockResolvedValueOnce({output:{title:"Blue",concept:"Light and clay",colors:["#284877"],shots:["Window close-up"]}});
    const response = await proposeBoard(post(path,brief));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({creator:identity, workspace:null, draft:{title:"Blue",items:[
      {kind:"concept",title:"Blue",description:"Light and clay"},
      {kind:"palette",colors:["#284877"]},{kind:"shot",description:"Window close-up",shotType:""},
    ]}});
    expect(yandeStructured).toHaveBeenCalledWith(expect.objectContaining({data:brief,userId:identity}));
  });
  it("prevents read-only members from requesting generation", async () => {
    loadActiveWorkspaceScope.mockResolvedValue({activeBusinessId:boardId,role:"member"});
    expect((await proposeBoard(post(path,brief))).status).toBe(403);
    expect(yandeStructured).not.toHaveBeenCalled();
  });
  it("rejects malformed output and reports unavailable providers", async () => {
    yandeStructured.mockResolvedValueOnce({output:{title:"Only a title"}});
    expect((await proposeBoard(post(path,brief))).status).toBe(502);
    yandeConfigured.mockReturnValue(false);
    expect((await proposeBoard(post(path,brief))).status).toBe(503);
  });
  it("blocks saving a reviewed draft in a different workspace or account", async () => {
    for (const review of [{creator:identity,workspace:boardId},{creator:boardId,workspace:null}]) {
      expect((await createBoard(post("/boards",{title:"New board",review}))).status).toBe(409);
    }
  });
});
