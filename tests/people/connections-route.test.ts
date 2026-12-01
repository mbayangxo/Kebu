/**
 * app/api/people/connections/route.ts had no test coverage at all before
 * this file — which is exactly how a real, production-breaking bug went
 * unnoticed: the POST handler checked whether the addressee's
 * user_profiles row exists using the REQUESTER's own RLS'd client, but
 * user_profiles' real RLS only ever lets a session read its own row
 * (confirmed directly against the hosted schema). That 404'd every single
 * friend request ever sent, to anyone. Fixed by using the service-role
 * client (same bypass this file's own GET already uses). This test
 * locks that fix in with a mocked client shaped exactly like the bug:
 * the "requester" client can only ever see its own row.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();
const builderRateLimit = vi.fn((_req: Request) => null);
const assertSameOriginMutation = vi.fn((_req: Request) => null);
const createServiceClient = vi.fn();

vi.mock("@/lib/create/auth", () => ({ requireUser: (...args: unknown[]) => requireUser(...args) }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: (req: Request) => builderRateLimit(req) }));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertSameOriginMutation: (req: Request) => assertSameOriginMutation(req) }));
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: () => createServiceClient() }));

import { POST } from "@/app/api/people/connections/route";

const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";

/** Mirrors the real bug shape: this client (the requester's own, RLS'd) can only ever see its own row. */
function requesterClient(opts: { existingConnection?: unknown } = {}) {
  const from = vi.fn((table: string) => {
    if (table === "user_profiles") {
      return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
    }
    if (table === "personal_connections") {
      return {
        select: vi.fn().mockReturnThis(),
        or: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: opts.existingConnection ?? null, error: null }),
        insert: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { id: "conn-1", requester_id: alice, addressee_id: bob, status: "pending", requested_at: "now", responded_at: null, updated_at: "now" }, error: null }),
      };
    }
    throw new Error("unexpected table " + table);
  });
  return { from };
}

function adminClient(opts: { addresseeExists?: boolean } = {}) {
  const from = vi.fn((table: string) => {
    if (table !== "user_profiles") throw new Error("unexpected admin table " + table);
    return {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: opts.addresseeExists === false ? null : { id: bob }, error: null }),
    };
  });
  return { from };
}

function request(body: unknown) {
  return new Request("https://kebu.test/api/people/connections", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  builderRateLimit.mockReturnValue(null);
  assertSameOriginMutation.mockReturnValue(null);
  requireUser.mockResolvedValue({ user: { id: alice }, supabase: requesterClient() });
});

describe("POST /api/people/connections", () => {
  it("regression: looks up the addressee via the service-role client, not the requester's own RLS'd client — this used to 404 every real request", async () => {
    requireUser.mockResolvedValue({ user: { id: alice }, supabase: requesterClient() });
    createServiceClient.mockReturnValue(adminClient({ addresseeExists: true }));
    const response = await POST(request({ addresseeId: bob }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body.connection).toMatchObject({ requester_id: alice, addressee_id: bob, status: "pending" });
  });

  it("404s when the addressee genuinely does not exist", async () => {
    createServiceClient.mockReturnValue(adminClient({ addresseeExists: false }));
    const response = await POST(request({ addresseeId: bob }));
    expect(response.status).toBe(404);
  });

  it("503s rather than silently succeeding when the service client is unavailable", async () => {
    createServiceClient.mockReturnValue(null);
    const response = await POST(request({ addresseeId: bob }));
    expect(response.status).toBe(503);
  });

  it("rejects a request to yourself", async () => {
    createServiceClient.mockReturnValue(adminClient({ addresseeExists: true }));
    const response = await POST(request({ addresseeId: alice }));
    expect(response.status).toBe(400);
  });

  it("409s when a connection between the pair already exists", async () => {
    requireUser.mockResolvedValue({ user: { id: alice }, supabase: requesterClient({ existingConnection: { id: "conn-0", status: "accepted", requester_id: bob, addressee_id: alice } }) });
    createServiceClient.mockReturnValue(adminClient({ addresseeExists: true }));
    const response = await POST(request({ addresseeId: bob }));
    expect(response.status).toBe(409);
  });
});
