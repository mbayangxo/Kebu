import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({})),
}));

vi.mock("@/lib/api-guard", () => ({
  authRateLimit: vi.fn(() => null),
}));

import { createClient } from "@supabase/supabase-js";
import { authRateLimit } from "@/lib/api-guard";
import { GET, POST } from "@/app/api/mcp/route";

const ORIGINAL_ENV = { ...process.env };
const STRONG_TOKEN = "kebu-mcp-test-token-that-is-at-least-32-chars";
const OWNER_TOKEN = "kebu-mcp-owner-scoped-token-32-chars-minimum";
const OWNER_USER_ID = "11111111-1111-1111-1111-111111111111";
const OTHER_USER_ID = "22222222-2222-2222-2222-222222222222";
const OWNED_PROJECT_ID = "33333333-3333-3333-3333-333333333333";
const FOREIGN_PROJECT_ID = "44444444-4444-4444-4444-444444444444";

function request(authorization?: string, body?: unknown): NextRequest {
  return new Request("https://kebu.test/api/mcp", {
    method: "POST",
    headers: {
      ...(authorization ? { authorization } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  }) as NextRequest;
}

/** A minimal chainable fake matching exactly the query shapes app/api/mcp/route.ts issues. */
function fakeSupabase(opts: { projectOwners: Record<string, string>; auditInsert?: ReturnType<typeof vi.fn> }) {
  const auditInsert = opts.auditInsert ?? vi.fn(async () => ({ error: null }));
  const from = (table: string) => {
    if (table === "mcp_tool_audit") {
      return { insert: auditInsert };
    }
    if (table === "projects") {
      return {
        select: () => ({
          eq: (_col: string, id: string) => ({
            maybeSingle: async () => ({ data: opts.projectOwners[id] ? { owner_id: opts.projectOwners[id] } : null, error: null }),
          }),
        }),
      };
    }
    throw new Error(`fakeSupabase: unexpected table "${table}"`);
  };
  const listUsers = vi.fn(async () => ({ data: { users: [] }, error: null }));
  return { from, auditInsert, auth: { admin: { listUsers } } };
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  delete process.env.MCP_ENABLED;
  delete process.env.MCP_BEARER_TOKEN;
  delete process.env.MCP_TOKENS;
  // The client is mocked. Supply local fixture values so scoped calls reach the authorization check.
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "mocked-service-role-key";
  vi.mocked(authRateLimit).mockReset();
  vi.mocked(authRateLimit).mockReturnValue(null);
  vi.mocked(createClient).mockReset();
  vi.mocked(createClient).mockReturnValue({} as never);
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("MCP privileged endpoint security boundary", () => {
  it("fails closed with 404 when MCP is not explicitly enabled", async () => {
    process.env.MCP_BEARER_TOKEN = STRONG_TOKEN;

    const getResponse = await GET();
    const postResponse = await POST(request(`Bearer ${STRONG_TOKEN}`));

    expect(getResponse.status).toBe(404);
    expect(postResponse.status).toBe(404);
    expect(authRateLimit).not.toHaveBeenCalled();
  });

  it("rejects a missing bearer token when MCP is enabled", async () => {
    process.env.MCP_ENABLED = "true";

    const response = await POST(request());

    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: -32001 },
    });
  });

  it("rejects configured bearer tokens shorter than 32 characters", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_BEARER_TOKEN = "too-short";

    const response = await POST(request("Bearer too-short"));

    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: -32001 },
    });
  });

  it("rejects an incorrect bearer token", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_BEARER_TOKEN = STRONG_TOKEN;

    const response = await POST(request("Bearer definitely-the-wrong-token-xxxxxxxxxxxx"));

    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: -32001 },
    });
  });

  it("accepts the configured strong bearer token and reaches MCP handling", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_BEARER_TOKEN = STRONG_TOKEN;

    const response = await POST(request(`Bearer ${STRONG_TOKEN}`));

    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(403);
    expect(response.status).not.toBe(404);
    expect(authRateLimit).toHaveBeenCalledOnce();
  });

  it("returns the rate-limit response before authenticating or handling MCP", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_BEARER_TOKEN = STRONG_TOKEN;
    vi.mocked(authRateLimit).mockReturnValue(
      new Response(JSON.stringify({ error: "Too many requests." }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const response = await POST(request(`Bearer ${STRONG_TOKEN}`));

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toEqual({ error: "Too many requests." });
    expect(authRateLimit).toHaveBeenCalledOnce();
  });
});

describe("MCP tool annotations and discovery (D50)", () => {
  it("exposes title + annotations for every tool, all closed-world", async () => {
    process.env.MCP_ENABLED = "true";

    const response = await GET();
    const body = (await response.json()) as { tools: Array<{ name: string; title?: string; annotations?: Record<string, unknown> }> };

    expect(body.tools.length).toBeGreaterThan(0);
    for (const tool of body.tools) {
      expect(tool.title, `${tool.name} is missing a title`).toBeTruthy();
      expect(tool.annotations, `${tool.name} is missing annotations`).toBeTruthy();
      expect(tool.annotations?.openWorldHint).toBe(false);
    }
  });

  it("discloses the real spec gap against the current MCP spec rather than claiming compliance", async () => {
    process.env.MCP_ENABLED = "true";

    const response = await GET();
    const body = (await response.json()) as { protocolVersion: string; specGapNotes: string[] };

    // Still truthfully negotiates 2024-11-05 — never silently claim a newer version number
    // without having implemented what it requires.
    expect(body.protocolVersion).toBe("2024-11-05");
    expect(body.specGapNotes.length).toBeGreaterThan(0);
  });

  it("marks delete_product destructive and every list_/get_ tool read-only", async () => {
    process.env.MCP_ENABLED = "true";
    const response = await GET();
    const body = (await response.json()) as { tools: Array<{ name: string; annotations?: { destructiveHint?: boolean; readOnlyHint?: boolean } } > };
    const byName = Object.fromEntries(body.tools.map((t) => [t.name, t.annotations]));

    expect(byName.delete_product?.destructiveHint).toBe(true);
    expect(byName.list_projects?.readOnlyHint).toBe(true);
    expect(byName.get_order?.readOnlyHint).toBe(true);
    expect(byName.update_business?.readOnlyHint).toBe(false);
  });
});

describe("MCP tenant-scoped tokens (D50 — owner-scoped tokens map to Kebu's real owner_id model)", () => {
  it("denies a tool call not in the scoped token's allowlist", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_TOKENS = JSON.stringify([
      { token: OWNER_TOKEN, label: "test-owner", kind: "owner", ownerId: OWNER_USER_ID, tools: ["list_projects"] },
    ]);
    const sb = fakeSupabase({ projectOwners: {} });
    vi.mocked(createClient).mockReturnValue(sb as never);

    const response = await POST(
      request(`Bearer ${OWNER_TOKEN}`, { id: 1, method: "tools/call", params: { name: "list_users", arguments: {} } }),
    );
    const body = (await response.json()) as { error?: { code: number; message: string } };

    expect(body.error?.code).toBe(-32003);
    expect(body.error?.message).toMatch(/not permitted/i);
    expect(sb.auditInsert).toHaveBeenCalledWith(expect.objectContaining({ status: "denied", tool_name: "list_users" }));
  });

  it("never allows an owner-scoped token to reach list_users, even if explicitly allowlisted", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_TOKENS = JSON.stringify([
      { token: OWNER_TOKEN, label: "test-owner", kind: "owner", ownerId: OWNER_USER_ID, tools: "*" },
    ]);
    const sb = fakeSupabase({ projectOwners: {} });
    vi.mocked(createClient).mockReturnValue(sb as never);

    const response = await POST(
      request(`Bearer ${OWNER_TOKEN}`, { id: 1, method: "tools/call", params: { name: "list_users", arguments: {} } }),
    );
    const body = (await response.json()) as { error?: { code: number; message: string } };

    expect(body.error?.code).toBe(-32003);
    expect(body.error?.message).toMatch(/admin-scoped/i);
    expect(sb.auth.admin.listUsers).not.toHaveBeenCalled();
  });

  it("denies an owner-scoped token from reading a project it does not own", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_TOKENS = JSON.stringify([
      { token: OWNER_TOKEN, label: "test-owner", kind: "owner", ownerId: OWNER_USER_ID, tools: "*" },
    ]);
    const sb = fakeSupabase({ projectOwners: { [FOREIGN_PROJECT_ID]: OTHER_USER_ID } });
    vi.mocked(createClient).mockReturnValue(sb as never);

    const response = await POST(
      request(`Bearer ${OWNER_TOKEN}`, {
        id: 1,
        method: "tools/call",
        params: { name: "get_project", arguments: { project_id: FOREIGN_PROJECT_ID } },
      }),
    );
    const body = (await response.json()) as { error?: { code: number; message: string } };

    expect(body.error?.code).toBe(-32003);
    expect(sb.auditInsert).toHaveBeenCalledWith(expect.objectContaining({ status: "denied", scope_owner_id: OWNER_USER_ID }));
  });

  it("denies a tool this file has no tenant-scoping rule for by default, for an owner-scoped token", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_TOKENS = JSON.stringify([
      { token: OWNER_TOKEN, label: "test-owner", kind: "owner", ownerId: OWNER_USER_ID, tools: "*" },
    ]);
    const sb = fakeSupabase({ projectOwners: {} });
    vi.mocked(createClient).mockReturnValue(sb as never);

    // get_analytics is a real tool with no entry in PROJECT_ID_TOOLS/PRODUCT_ID_TOOLS/etc in the
    // route — this test documents and locks in the fail-closed default, not a gap to leave open.
    const response = await POST(
      request(`Bearer ${OWNER_TOKEN}`, {
        id: 1,
        method: "tools/call",
        params: { name: "get_analytics", arguments: { project_id: OWNED_PROJECT_ID } },
      }),
    );
    const body = (await response.json()) as { error?: { code: number; message: string } };
    expect(body.error?.code).toBe(-32003);
    expect(body.error?.message).toMatch(/no tenant-scoping rule/i);
  });

  it("legacy MCP_BEARER_TOKEN still resolves to an unscoped admin token (backward compatible)", async () => {
    process.env.MCP_ENABLED = "true";
    process.env.MCP_BEARER_TOKEN = STRONG_TOKEN;
    const sb = fakeSupabase({ projectOwners: {} });
    vi.mocked(createClient).mockReturnValue(sb as never);

    const response = await POST(
      request(`Bearer ${STRONG_TOKEN}`, { id: 1, method: "tools/call", params: { name: "list_users", arguments: {} } }),
    );
    await expect(response.json()).resolves.toMatchObject({
      result: { content: [{ type: "text", text: "[]" }] },
    });
    expect(sb.auth.admin.listUsers).toHaveBeenCalledOnce();
    expect(sb.auditInsert).toHaveBeenCalledWith(expect.objectContaining({ status: "ok", tool_name: "list_users" }));
  });
});
