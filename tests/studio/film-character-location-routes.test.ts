import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, loadActiveWorkspaceScope, assertSameOriginMutation, builderRateLimit } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  loadActiveWorkspaceScope: vi.fn(),
  assertSameOriginMutation: vi.fn((): Response | null => null),
  builderRateLimit: vi.fn((): Response | null => null),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope }));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertSameOriginMutation }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));

import { GET as getCharacters, POST as postCharacter, PATCH as patchCharacter } from "@/app/api/studio/film/characters/route";
import { GET as getLocations, POST as postLocation } from "@/app/api/studio/film/locations/route";
import { POST as postAssignment } from "@/app/api/studio/film/assignments/route";

const userId = "owner-1";
const productionId = "11111111-1111-4111-8111-111111111111";

function get(url: string) { return new Request(`https://kebu.test${url}`); }
function post(url: string, body: unknown) { return new Request(`https://kebu.test${url}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
function patch(url: string, body: unknown) { return new Request(`https://kebu.test${url}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }

function fakeTable(opts: { rows?: unknown[]; insertResult?: { data: unknown; error: unknown }; updateResult?: { data: unknown; error: unknown } }) {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    order: () => builder,
    limit: () => builder,
    insert: () => builder,
    update: () => builder,
    upsert: () => builder,
    maybeSingle: () => Promise.resolve(opts.updateResult ?? { data: null, error: null }),
    single: () => Promise.resolve(opts.insertResult ?? { data: null, error: null }),
    then: (resolve: (v: { data: unknown; error: unknown }) => unknown) => resolve({ data: opts.rows ?? [], error: null }),
  };
  return builder;
}
function fakeSupabase(tables: Record<string, ReturnType<typeof fakeTable>>) {
  return { from: (table: string) => tables[table] ?? fakeTable({}) };
}

beforeEach(() => {
  vi.clearAllMocks();
  assertSameOriginMutation.mockReturnValue(null);
  builderRateLimit.mockReturnValue(null);
  loadActiveWorkspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

describe("Character Visual Bible route", () => {
  it("GET 400s without productionId", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({}), user: { id: userId } });
    expect((await getCharacters(get("/api/studio/film/characters"))).status).toBe(400);
  });

  it("GET lists real characters with their full profile", async () => {
    const row = { id: "c1111111-1111-4111-8111-111111111111", production_id: productionId, owner_id: userId, business_id: null, name: "Lead", profile: { signatureColors: ["#B84126"] } };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_characters: fakeTable({ rows: [row] }) }), user: { id: userId } });
    const res = await getCharacters(get(`/api/studio/film/characters?productionId=${productionId}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.characters[0]).toMatchObject({ id: "c1111111-1111-4111-8111-111111111111", name: "Lead" });
    expect(body.characters[0].profile.signatureColors).toEqual(["#B84126"]);
  });

  it("POST creates a real character with the full default-filled profile shape", async () => {
    const row = { id: "c1111111-1111-4111-8111-111111111111", production_id: productionId, owner_id: userId, business_id: null, name: "Lead", profile: { appearance: "", personality: "", wardrobe: "", hairMakeupBeauty: "", accessories: "", bodyLanguage: "", signatureColors: [], referenceImages: [], visualEvolution: "" } };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_characters: fakeTable({ insertResult: { data: row, error: null } }) }), user: { id: userId } });
    const res = await postCharacter(post("/api/studio/film/characters", { productionId, name: "Lead" }));
    expect(res.status).toBe(201);
    expect((await res.json()).character.profile).toMatchObject({ signatureColors: [] });
  });

  it("POST 422s when the production isn't really a root (the real guard trigger rejecting)", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_characters: fakeTable({ insertResult: { data: null, error: { message: "Must reference a production" } } }) }), user: { id: userId } });
    const res = await postCharacter(post("/api/studio/film/characters", { productionId, name: "Lead" }));
    expect(res.status).toBe(422);
  });

  it("PATCH 400s with nothing to update, and updates for real otherwise", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({}), user: { id: userId } });
    expect((await patchCharacter(patch("/api/studio/film/characters", { id: "c1111111-1111-4111-8111-111111111111" }))).status).toBe(400);

    const row = { id: "c1111111-1111-4111-8111-111111111111", production_id: productionId, owner_id: userId, business_id: null, name: "Lead, renamed", profile: {} };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_characters: fakeTable({ updateResult: { data: row, error: null } }) }), user: { id: userId } });
    const res = await patchCharacter(patch("/api/studio/film/characters", { id: "c1111111-1111-4111-8111-111111111111", name: "Lead, renamed" }));
    expect(res.status).toBe(200);
    expect((await res.json()).character.name).toBe("Lead, renamed");
  });
});

describe("Production Design location route", () => {
  it("GET 400s without productionId; POST creates a real location", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({}), user: { id: userId } });
    expect((await getLocations(get("/api/studio/film/locations"))).status).toBe(400);

    const row = { id: "11111111-1111-4111-8111-111111111112", production_id: productionId, owner_id: userId, business_id: null, name: "The harbour", profile: { description: "A working harbour at dusk" } };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_locations: fakeTable({ insertResult: { data: row, error: null } }) }), user: { id: userId } });
    const res = await postLocation(post("/api/studio/film/locations", { productionId, name: "The harbour", profile: { description: "A working harbour at dusk" } }));
    expect(res.status).toBe(201);
    expect((await res.json()).location.profile.description).toBe("A working harbour at dusk");
  });
});

describe("Per-scene/shot styling assignment route", () => {
  it("assigns a character's styling override to a shot for real", async () => {
    const row = { id: "a1", node_id: "11111111-1111-4111-8111-111111111113", character_id: "c1111111-1111-4111-8111-111111111111", styling_override: { wardrobe: "red coat" }, continuity_notes: "" };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_character_assignments: fakeTable({ insertResult: { data: row, error: null } }) }), user: { id: userId } });
    const res = await postAssignment(post("/api/studio/film/assignments", { kind: "character", nodeId: "11111111-1111-4111-8111-111111111113", characterId: "c1111111-1111-4111-8111-111111111111", stylingOverride: { wardrobe: "red coat" } }));
    expect(res.status).toBe(201);
    expect((await res.json()).assignment.stylingOverride).toEqual({ wardrobe: "red coat" });
  });

  it("422s cleanly when the character/location is from a different production (the real cross-production guard)", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ studio_character_assignments: fakeTable({ insertResult: { data: null, error: { message: "same production" } } }) }), user: { id: userId } });
    const res = await postAssignment(post("/api/studio/film/assignments", { kind: "character", nodeId: "11111111-1111-4111-8111-111111111113", characterId: "11111111-1111-4111-8111-111111111114" }));
    expect(res.status).toBe(422);
  });

  it("400s an invalid payload (missing discriminant-specific field)", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({}), user: { id: userId } });
    const res = await postAssignment(post("/api/studio/film/assignments", { kind: "character", nodeId: "11111111-1111-4111-8111-111111111113" }));
    expect(res.status).toBe(400);
  });
});
