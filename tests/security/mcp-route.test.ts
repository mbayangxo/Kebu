import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

type FakeRow = Record<string, unknown>;

/**
 * Minimal chainable Supabase query-builder fake, enough for this route's
 * calls. Deliberately lazy: `.eq()`/`.update()`/`.delete()`/`.insert()` only
 * record intent, and the real filtering + mutation happens once in `.then()`
 * — because the real route calls them in an order (e.g. `.update(x).eq(...)`)
 * where the filter is registered *after* the mutation method, and a fake that
 * applied the mutation eagerly would silently ignore the filter.
 */
function makeSupabaseFake(tables: Record<string, FakeRow[]>) {
  function builderFor(table: string) {
    let op: "select" | "insert" | "update" | "delete" = "select";
    let payload: FakeRow | undefined;
    let singleRequested = false;
    const filters: Array<(r: FakeRow) => boolean> = [];

    const builder = {
      select: () => builder,
      order: () => builder,
      limit: () => builder,
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      ilike: () => builder,
      or: () => builder,
      gte: () => builder,
      single() {
        singleRequested = true;
        return builder;
      },
      insert(row: FakeRow) {
        op = "insert";
        payload = row;
        return builder;
      },
      update(fields: FakeRow) {
        op = "update";
        payload = fields;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      then(resolve: (v: { data: unknown; error: { message: string } | null }) => unknown) {
        const current = tables[table] ?? [];

        if (op === "insert") {
          const created = { id: `new-${current.length + 1}`, ...payload };
          tables[table] = [...current, created];
          return resolve({ data: singleRequested ? created : [created], error: null });
        }

        const matched = current.filter((r) => filters.every((f) => f(r)));

        if (op === "update") {
          const updatedIds = new Set(matched.map((r) => r.id));
          const updatedRows = matched.map((r) => ({ ...r, ...payload }));
          tables[table] = current.map((r) => updatedRows.find((u) => u.id === r.id && updatedIds.has(r.id)) ?? r);
          const data = singleRequested ? (updatedRows[0] ?? null) : updatedRows;
          const error = singleRequested && !updatedRows[0] ? { message: "Row not found" } : null;
          return resolve({ data, error });
        }

        if (op === "delete") {
          const deletedIds = new Set(matched.map((r) => r.id));
          tables[table] = current.filter((r) => !deletedIds.has(r.id));
          return resolve({ data: singleRequested ? (matched[0] ?? null) : matched, error: null });
        }

        const data = singleRequested ? (matched[0] ?? null) : matched;
        const error = singleRequested && !matched[0] ? { message: "Row not found" } : null;
        return resolve({ data, error });
      },
    };
    return builder;
  }

  return {
    from: (table: string) => builderFor(table),
    auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } },
  };
}

const ORIGINAL_ENV = { ...process.env };
const FULL_TOKEN = "kebu-mcp-test-full-token-at-least-32-chars";
const OWNER_A_TOKEN = "kebu-mcp-test-owner-a-token-32-chars-min";
const OWNER_B_TOKEN = "kebu-mcp-test-owner-b-token-32-chars-min";
const OWNER_A_ID = "11111111-1111-1111-1111-111111111111";
const OWNER_B_ID = "22222222-2222-2222-2222-222222222222";

let fakeTables: Record<string, FakeRow[]>;

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => makeSupabaseFake(fakeTables)),
}));

vi.mock("@/lib/api-guard", () => ({
  authRateLimit: vi.fn(() => null),
}));

import { authRateLimit } from "@/lib/api-guard";
import { GET, POST } from "@/app/api/mcp/route";

function request(authorization: string | undefined, method: string, params?: unknown): NextRequest {
  return new Request("https://kebu.test/api/mcp", {
    method: "POST",
    headers: {
      ...(authorization ? { authorization } : {}),
      "content-type": "application/json",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }) as NextRequest;
}

async function callTool(authorization: string | undefined, name: string, args: Record<string, unknown>) {
  const res = await POST(request(authorization, "tools/call", { name, arguments: args }));
  const body = (await res.json()) as {
    result?: { content: [{ text: string }] };
    error?: { code: number; message: string };
  };
  return { status: res.status, body };
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
  process.env.MCP_ENABLED = "true";
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://fake.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role-key";
  delete process.env.MCP_BEARER_TOKEN;
  delete process.env.MCP_SCOPED_TOKENS;
  vi.mocked(authRateLimit).mockReset();
  vi.mocked(authRateLimit).mockReturnValue(null);
  fakeTables = {
    projects: [
      { id: "proj-a", owner_id: OWNER_A_ID, title: "Owner A's shop", project_type: "store" },
      { id: "proj-b", owner_id: OWNER_B_ID, title: "Owner B's shop", project_type: "store" },
    ],
    products: [{ id: "prod-a", project_id: "proj-a", name: "Widget" }],
    businesses: [{ id: "biz-a", owner_id: OWNER_A_ID, name: "A Co" }],
  };
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.restoreAllMocks();
});

describe("MCP privileged endpoint — enable/auth boundary (unchanged behavior)", () => {
  it("fails closed with 404 when MCP is not explicitly enabled", async () => {
    delete process.env.MCP_ENABLED;
    process.env.MCP_BEARER_TOKEN = FULL_TOKEN;

    const getResponse = await GET();
    const postResponse = await POST(request(`Bearer ${FULL_TOKEN}`, "ping"));

    expect(getResponse.status).toBe(404);
    expect(postResponse.status).toBe(404);
    expect(authRateLimit).not.toHaveBeenCalled();
  });

  it("rejects a missing bearer token when MCP is enabled", async () => {
    process.env.MCP_BEARER_TOKEN = FULL_TOKEN;
    const response = await POST(request(undefined, "ping"));
    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({ error: { code: -32001 } });
  });

  it("rejects configured bearer tokens shorter than 32 characters", async () => {
    process.env.MCP_BEARER_TOKEN = "too-short";
    const response = await POST(request("Bearer too-short", "ping"));
    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({ error: { code: -32001 } });
  });

  it("rejects an incorrect bearer token", async () => {
    process.env.MCP_BEARER_TOKEN = FULL_TOKEN;
    const response = await POST(request("Bearer definitely-the-wrong-token-xxxxxxxxxxxx", "ping"));
    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({ error: { code: -32001 } });
  });

  it("accepts the configured full-access bearer token and reaches MCP handling", async () => {
    process.env.MCP_BEARER_TOKEN = FULL_TOKEN;
    const response = await POST(request(`Bearer ${FULL_TOKEN}`, "ping"));
    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(404);
    expect(authRateLimit).toHaveBeenCalledOnce();
  });

  it("returns the rate-limit response before authenticating or handling MCP", async () => {
    process.env.MCP_BEARER_TOKEN = FULL_TOKEN;
    vi.mocked(authRateLimit).mockReturnValue(
      new Response(JSON.stringify({ error: "Too many requests." }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );
    const response = await POST(request(`Bearer ${FULL_TOKEN}`, "ping"));
    expect(response.status).toBe(429);
    expect(authRateLimit).toHaveBeenCalledOnce();
  });
});

describe("MCP per-caller scoped tokens (real tenant isolation, not all-or-nothing)", () => {
  beforeEach(() => {
    process.env.MCP_SCOPED_TOKENS = JSON.stringify([
      { token: OWNER_A_TOKEN, owner_id: OWNER_A_ID },
      { token: OWNER_B_TOKEN, owner_id: OWNER_B_ID },
    ]);
  });

  it("a scoped token can read its own project", async () => {
    const { status, body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "get_project", { project_id: "proj-a" });
    expect(status).toBe(200);
    expect(body.error).toBeUndefined();
    expect(JSON.parse(body.result!.content[0].text)).toMatchObject({ id: "proj-a" });
  });

  it("a scoped token is refused for another owner's project (not silently empty — an explicit authorization error)", async () => {
    const { body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "get_project", { project_id: "proj-b" });
    expect(body.error?.code).toBe(-32001);
    expect(body.error?.message).toMatch(/not authorized/i);
  });

  it("list_projects forces the scoped token's own owner_id even if the caller asks for a different one", async () => {
    const { body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "list_projects", { owner_id: OWNER_B_ID });
    const rows = JSON.parse(body.result!.content[0].text) as Array<{ owner_id: string }>;
    expect(rows.every((r) => r.owner_id === OWNER_A_ID)).toBe(true);
  });

  it("a scoped token cannot update another owner's project", async () => {
    const { body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "update_project", {
      project_id: "proj-b",
      title: "Hijacked",
    });
    expect(body.error?.code).toBe(-32001);
  });

  it("a scoped token cannot read a product that belongs to another owner's project", async () => {
    fakeTables.products.push({ id: "prod-b", project_id: "proj-b", name: "Someone else's widget" });
    const { body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "get_product", { product_id: "prod-b" });
    expect(body.error?.code).toBe(-32001);
  });

  it("a scoped token can read its own product", async () => {
    const { status, body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "get_product", { product_id: "prod-a" });
    expect(status).toBe(200);
    expect(body.error).toBeUndefined();
  });

  it("list_users is refused outright for a scoped token, even with no arguments restricting it", async () => {
    const { body } = await callTool(`Bearer ${OWNER_A_TOKEN}`, "list_users", {});
    expect(body.error?.code).toBe(-32001);
    expect(body.error?.message).toMatch(/full-access/i);
  });

  it("a full-access token is unaffected by scoping (back-compat for the one trusted operator)", async () => {
    process.env.MCP_BEARER_TOKEN = FULL_TOKEN;
    const { status, body } = await callTool(`Bearer ${FULL_TOKEN}`, "get_project", { project_id: "proj-b" });
    expect(status).toBe(200);
    expect(body.error).toBeUndefined();
  });

  it("malformed MCP_SCOPED_TOKENS entries are dropped, not widened to full access", async () => {
    process.env.MCP_SCOPED_TOKENS = JSON.stringify([{ token: "short", owner_id: OWNER_A_ID }]);
    const response = await POST(request("Bearer short", "ping"));
    expect(response.status).not.toBe(200);
    await expect(response.json()).resolves.toMatchObject({ error: { code: -32001 } });
  });
});
