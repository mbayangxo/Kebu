import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));
const workspaceScope = vi.hoisted(() => vi.fn());
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope: workspaceScope }));

import { DELETE as deleteKit, PATCH as patchKit, POST as createKit } from "@/app/api/studio/brand-kit/route";
import { POST as applyToProject } from "@/app/api/studio/brand-kit/apply-to-project/route";
import { POST as grantEditor } from "@/app/api/studio/brand-kit/editors/route";

const userId = "11111111-1111-4111-8111-111111111111";
const ownerId = "22222222-2222-4222-8222-222222222222";
const businessId = "33333333-3333-4333-8333-333333333333";
const kitId = "44444444-4444-4444-8444-444444444444";

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.is = vi.fn(self);
  builder.neq = vi.fn(self);
  builder.order = vi.fn(self);
  builder.insert = vi.fn(self);
  builder.update = vi.fn(self);
  builder.upsert = vi.fn(self);
  builder.delete = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.single = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function request(url: string, method: string, body?: unknown) {
  return new Request(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

const validKitInput = {
  name: "Team kit",
  logoUrl: "",
  primaryColor: "#0F0D33",
  accentColor: "#E05A2B",
  backgroundColor: "#FAFAF8",
  textColor: "#0F0D33",
  fontDisplay: "Fraunces",
  fontBody: "system-ui",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/studio/brand-kit — creation is now gated (previously had NO check at all)", () => {
  it("403s a plain employee trying to create a shared kit", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) => (table === "business_brand_kit_editors" ? chain({ data: null, error: null }) : chain({ data: null, error: null })));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createKit(request("https://kebu.test/api/studio/brand-kit", "POST", { ...validKitInput, businessId }));
    expect(res.status).toBe(403);
  });

  it("allows a brand_manager to create a shared kit", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "brand_manager" });
    const from = vi.fn(() => chain({ data: { id: kitId, owner_id: userId, business_id: businessId, name: "Team kit" }, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createKit(request("https://kebu.test/api/studio/brand-kit", "POST", { ...validKitInput, businessId }));
    expect(res.status).toBe(200);
  });

  it("allows an employee holding an explicit edit grant", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) =>
      table === "business_brand_kit_editors"
        ? chain({ data: { user_id: userId }, error: null })
        : chain({ data: { id: kitId, owner_id: userId, business_id: businessId, name: "Team kit" }, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createKit(request("https://kebu.test/api/studio/brand-kit", "POST", { ...validKitInput, businessId }));
    expect(res.status).toBe(200);
  });

  it("a personal kit needs no special role", async () => {
    workspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
    const from = vi.fn(() => chain({ data: { id: kitId, owner_id: userId, business_id: null, name: "My kit" }, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createKit(request("https://kebu.test/api/studio/brand-kit", "POST", { ...validKitInput, businessId: null }));
    expect(res.status).toBe(200);
  });
});

describe("PATCH /api/studio/brand-kit — update is gated by the kit's own owner/business tier", () => {
  it("403s a plain employee who is not the kit's owner and has no grant", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) =>
      table === "business_brand_kit_editors"
        ? chain({ data: null, error: null })
        : chain({ data: { id: kitId, owner_id: ownerId, business_id: businessId }, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await patchKit(request("https://kebu.test/api/studio/brand-kit", "PATCH", { id: kitId, name: "Hijacked" }));
    expect(res.status).toBe(403);
  });

  it("allows an administrator to update a teammate's kit", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "administrator" });
    const from = vi.fn(() => chain({ data: { id: kitId, owner_id: ownerId, business_id: businessId, name: "Renamed" }, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await patchKit(request("https://kebu.test/api/studio/brand-kit", "PATCH", { id: kitId, name: "Renamed" }));
    expect(res.status).toBe(200);
  });

  it("404s when the kit isn't visible in the active workspace at all", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "administrator" });
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await patchKit(request("https://kebu.test/api/studio/brand-kit", "PATCH", { id: kitId, name: "Renamed" }));
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/studio/brand-kit — no longer hardcoded to owner_id only", () => {
  it("403s a plain employee", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) =>
      table === "business_brand_kit_editors"
        ? chain({ data: null, error: null })
        : chain({ data: { id: kitId, owner_id: ownerId, business_id: businessId }, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await deleteKit(new Request(`https://kebu.test/api/studio/brand-kit?id=${kitId}`, { method: "DELETE" }));
    expect(res.status).toBe(403);
  });

  it("allows a brand_manager to delete a teammate's kit", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "brand_manager" });
    const from = vi.fn(() => chain({ data: { id: kitId, owner_id: ownerId, business_id: businessId }, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await deleteKit(new Request(`https://kebu.test/api/studio/brand-kit?id=${kitId}`, { method: "DELETE" }));
    expect(res.status).toBe(200);
  });
});

describe("POST /api/studio/brand-kit/apply-to-project — the real bug fix", () => {
  it("no longer requires the caller to be the kit's owner_id — a teammate in the right workspace can use it", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "employee" });
    const from = vi.fn((table: string) => {
      if (table === "business_brand_kits") {
        return chain({
          data: { id: kitId, owner_id: ownerId, business_id: businessId, primary_color: "#111", accent_color: "#222", background_color: "#fff", text_color: "#000", font_display: "Fraunces", font_body: "system-ui", logo_url: "" },
          error: null,
        });
      }
      if (table === "projects") {
        return chain({ data: { id: "55555555-5555-4555-8555-555555555555", theme: {}, seo: {} }, error: null });
      }
      return chain({ data: null, error: null });
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await applyToProject(
      request("https://kebu.test/api/studio/brand-kit/apply-to-project", "POST", {
        brandKitId: kitId,
        projectId: "55555555-5555-4555-8555-555555555555",
      }),
    );
    expect(res.status).toBe(200);
  });
});

describe("POST /api/studio/brand-kit/editors — granting is admin-only", () => {
  it("403s a brand_manager — only founder/administrator may manage grants", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "brand_manager" });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: vi.fn() } });
    const res = await grantEditor(request("https://kebu.test/api/studio/brand-kit/editors", "POST", { userId: ownerId }));
    expect(res.status).toBe(403);
  });

  it("allows an administrator to grant an active member", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "administrator" });
    const from = vi.fn((table: string) =>
      table === "business_members" ? chain({ data: { user_id: ownerId }, error: null }) : chain({ data: null, error: null }),
    );
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await grantEditor(request("https://kebu.test/api/studio/brand-kit/editors", "POST", { userId: ownerId }));
    expect(res.status).toBe(200);
  });

  it("404s granting to someone who isn't actually an active member", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "founder" });
    const from = vi.fn((table: string) => (table === "business_members" ? chain({ data: null, error: null }) : chain({ data: null, error: null })));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await grantEditor(request("https://kebu.test/api/studio/brand-kit/editors", "POST", { userId: ownerId }));
    expect(res.status).toBe(404);
  });
});
