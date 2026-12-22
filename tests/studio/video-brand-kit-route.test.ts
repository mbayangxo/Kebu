import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));
const workspaceScope = vi.hoisted(() => vi.fn());
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope: workspaceScope }));

import { GET as getBrandKit, POST as applyBrandKit } from "@/app/api/studio/video/[id]/brand-kit/route";

const userId = "11111111-1111-4111-8111-111111111111";
const businessId = "22222222-2222-4222-8222-222222222222";
const projectId = "33333333-3333-4333-8333-333333333333";
const kitId = "44444444-4444-4444-8444-444444444444";
const otherBusinessId = "55555555-5555-4555-8555-555555555555";

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.is = vi.fn(self);
  builder.update = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function postReq(body: unknown) {
  return new Request("https://kebu.test/api/studio/video/x/brand-kit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("GET /api/studio/video/[id]/brand-kit", () => {
  it("returns null when no kit is applied", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) =>
      table === "studio_video_projects"
        ? chain({ data: { id: projectId, owner_id: userId, business_id: businessId, brand_kit_id: null }, error: null })
        : chain({ data: null, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await getBrandKit(new Request("https://kebu.test"), params(projectId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.brandKitId).toBeNull();
    expect(body.kit).toBeNull();
  });

  it("resolves the applied kit's palette", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) =>
      table === "studio_video_projects"
        ? chain({ data: { id: projectId, owner_id: userId, business_id: businessId, brand_kit_id: kitId }, error: null })
        : chain({ data: { id: kitId, name: "Team kit", owner_id: userId, business_id: businessId, primary_color: "#111" }, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await getBrandKit(new Request("https://kebu.test"), params(projectId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.brandKitId).toBe(kitId);
    expect(body.kit.name).toBe("Team kit");
  });

  it("404s when the project isn't visible in the active workspace", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await getBrandKit(new Request("https://kebu.test"), params(projectId));
    expect(res.status).toBe(404);
  });
});

describe("POST /api/studio/video/[id]/brand-kit", () => {
  it("rejects a kit that belongs to a different business — cross-business validation at the route layer", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "founder" });
    const from = vi.fn((table: string) =>
      table === "studio_video_projects"
        ? chain({ data: { id: projectId, owner_id: userId, business_id: businessId, brand_kit_id: null }, error: null })
        : chain({ data: { id: kitId, owner_id: userId, business_id: otherBusinessId, name: "Not this business's kit" }, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await applyBrandKit(postReq({ brandKitId: kitId }), params(projectId));
    expect(res.status).toBe(409);
  });

  it("403s when the write itself is rejected by the project's own RLS (a plain member with no owner/admin role)", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) => {
      if (table === "studio_video_projects") {
        const c = chain({ data: { id: projectId, owner_id: "someone-else", business_id: businessId, brand_kit_id: null }, error: null });
        // the update itself resolves to no row — RLS silently filtered it
        (c.update as ReturnType<typeof vi.fn>).mockImplementation(() => chain({ data: null, error: null }));
        return c;
      }
      return chain({ data: { id: kitId, owner_id: userId, business_id: businessId, name: "Team kit" }, error: null });
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await applyBrandKit(postReq({ brandKitId: kitId }), params(projectId));
    expect(res.status).toBe(403);
  });

  it("applies a valid, same-business kit when the caller is authorized", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "founder" });
    const from = vi.fn((table: string) => {
      if (table === "studio_video_projects") {
        const c = chain({ data: { id: projectId, owner_id: userId, business_id: businessId, brand_kit_id: null }, error: null });
        (c.update as ReturnType<typeof vi.fn>).mockImplementation(() => chain({ data: { id: projectId, brand_kit_id: kitId }, error: null }));
        return c;
      }
      return chain({ data: { id: kitId, owner_id: userId, business_id: businessId, name: "Team kit" }, error: null });
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await applyBrandKit(postReq({ brandKitId: kitId }), params(projectId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.brandKitId).toBe(kitId);
  });

  it("removes the association with brandKitId: null", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "founder" });
    const from = vi.fn((table: string) => {
      if (table === "studio_video_projects") {
        const c = chain({ data: { id: projectId, owner_id: userId, business_id: businessId, brand_kit_id: kitId }, error: null });
        (c.update as ReturnType<typeof vi.fn>).mockImplementation(() => chain({ data: { id: projectId, brand_kit_id: null }, error: null }));
        return c;
      }
      return chain({ data: null, error: null });
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await applyBrandKit(postReq({ brandKitId: null }), params(projectId));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.brandKitId).toBeNull();
  });

  it("400s on an invalid body", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "founder" });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: vi.fn() } });
    const res = await applyBrandKit(postReq({ brandKitId: "not-a-uuid" }), params(projectId));
    expect(res.status).toBe(400);
  });
});
