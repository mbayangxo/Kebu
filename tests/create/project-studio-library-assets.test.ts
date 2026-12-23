import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), access: vi.fn(), dbFor: vi.fn() }));
vi.mock("@/lib/create/auth", () => ({ requireUser: mocks.auth }));
vi.mock("@/lib/create/project-access", () => ({ assertProjectEditorAccess: mocks.access, dbForProjectAccess: mocks.dbFor }));

import { GET } from "@/app/api/projects/[id]/assets/studio-library/route";

const projectId = "11111111-1111-4111-8111-111111111111";
const userId = "22222222-2222-4222-8222-222222222222";
const ownerId = "33333333-3333-4333-8333-333333333333";
const businessId = "44444444-4444-4444-8444-444444444444";

const row = { id: "a1", url: "https://cdn.kebu.test/a1.png", kind: "image", file_name: "a1.png", mime: "image/png", created_at: "2026-12-22T00:00:00Z" };

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.is = vi.fn(self);
  builder.in = vi.fn(self);
  builder.order = vi.fn(self);
  builder.limit = vi.fn(self);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function params() {
  return { params: Promise.resolve({ id: projectId }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ supabase: {}, user: { id: userId, email: "u@test.com" } });
});

describe("GET /api/projects/[id]/assets/studio-library", () => {
  it("404s when the caller has no access to the project", async () => {
    mocks.access.mockResolvedValue(null);
    const res = await GET(new Request("https://kebu.test"), params());
    expect(res.status).toBe(404);
  });

  it("scopes by the project's own business_id when the project belongs to a business — not a bare owner filter", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId, business_id: businessId }, via: "owner" });
    const from = vi.fn((table: string) => {
      expect(table).toBe("studio_uploads");
      return chain({ data: [row], error: null });
    });
    mocks.dbFor.mockReturnValue({ from });
    const res = await GET(new Request("https://kebu.test"), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.assets).toEqual([row]);
    const builder = from.mock.results[0]!.value as ReturnType<typeof chain>;
    expect(builder.eq).toHaveBeenCalledWith("business_id", businessId);
    expect(builder.is).not.toHaveBeenCalled();
  });

  it("scopes by the project owner's personal library when the project has no business", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId, business_id: null }, via: "owner" });
    const from = vi.fn(() => chain({ data: [row], error: null }));
    mocks.dbFor.mockReturnValue({ from });
    const res = await GET(new Request("https://kebu.test"), params());
    expect(res.status).toBe(200);
    const builder = from.mock.results[0]!.value as ReturnType<typeof chain>;
    expect(builder.is).toHaveBeenCalledWith("business_id", null);
    expect(builder.eq).toHaveBeenCalledWith("owner_id", ownerId);
  });

  it("returns an empty list rather than an error when there are no uploads yet", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId, business_id: null }, via: "owner" });
    mocks.dbFor.mockReturnValue({ from: vi.fn(() => chain({ data: [], error: null })) });
    const res = await GET(new Request("https://kebu.test"), params());
    expect(res.status).toBe(200);
    expect((await res.json()).assets).toEqual([]);
  });

  it("surfaces a clear 500 with a migration hint when studio_uploads doesn't exist yet", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId, business_id: null }, via: "owner" });
    mocks.dbFor.mockReturnValue({
      from: vi.fn(() => chain({ data: null, error: { message: 'relation "studio_uploads" does not exist' } })),
    });
    const res = await GET(new Request("https://kebu.test"), params());
    expect(res.status).toBe(500);
    expect((await res.json()).error).toContain("Apply migration 073");
  });

  it("surfaces a generic 500 for any other database error, without leaking the raw message", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId, business_id: null }, via: "owner" });
    mocks.dbFor.mockReturnValue({
      from: vi.fn(() => chain({ data: null, error: { message: "permission denied for table studio_uploads" } })),
    });
    const res = await GET(new Request("https://kebu.test"), params());
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error).toBe("Could not load the Studio library.");
  });
});
