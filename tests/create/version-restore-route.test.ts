/**
 * Regression test for `app/api/projects/[id]/versions/restore/route.ts`.
 *
 * Context (found during the Builder core completion audit, December 2026): this route had
 * NO test coverage at all before this file — neither for the legacy restore path nor for what
 * happens when the stored `website_versions.snapshot` is a KCD-native (operation-editing)
 * published snapshot (`{format:"kcd-1", document, ...}` — the shape
 * `lib/create/kcd-published-snapshot.ts`'s `createKcdPublishedSnapshot` writes, and that the
 * real `publish_kcd_document` SQL RPC inserts into `website_versions` on every KCD publish;
 * see `tests/creative-core/kcd-publish-sql.local.test.ts`).
 *
 * The real bug this found: `validateWebsiteDefinition` only understands the legacy
 * `WebsiteDefinition` shape. Handed a KCD-format snapshot, it always fails schema validation,
 * so the route replied "Saved version is no longer valid" (409) — which is FALSE. The version
 * is intact and was saved correctly; the route simply has no restore implementation for that
 * format yet (tracked as a real, not-yet-fixed gap in
 * docs/KEBU_DEFERRED_ITEMS_LEDGER.md, "Version History: KCD-native restore"). Restoring a
 * KCD-native version is a materially bigger change (the legacy
 * delete-rows/insert-rows `replaceWebsiteDefinition` path is explicitly blocked for
 * `document_schema_version === "kcd-1"` projects, and KCD's own write path only accepts
 * incremental per-node operations through `apply_node_ops`, not a whole-document replace) —
 * out of this fix's safe, verifiable scope. This test only asserts the dishonest-message bug
 * is fixed (an honest, accurately-worded "not yet supported" response) and that attempting it
 * has no destructive side effect, plus a regression guard that the pre-existing legacy
 * restore path is completely unaffected.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const VERSION_ID = "77777777-7777-4777-8777-777777777777";

type Row = Record<string, unknown>;

/** Same minimal chainable Supabase-shaped mock convention as shop-routes-collaborator-access.test.ts. */
function makeChainableClient(tables: Record<string, Row[]>): SupabaseClient {
  function builder(table: string) {
    let rows = [...(tables[table] ?? [])];
    const api = {
      select: (_cols?: string) => api,
      eq(col: string, val: unknown) {
        rows = rows.filter((r) => r[col] === val);
        return api;
      },
      order: () => api,
      limit: () => api,
      insert(row: Row | Row[]) {
        const toInsert = (Array.isArray(row) ? row : [row]).map((r) => ({
          id: `generated-${Math.random().toString(36).slice(2, 10)}`,
          created_at: new Date().toISOString(),
          ...r,
        }));
        tables[table] = [...(tables[table] ?? []), ...toInsert];
        rows = toInsert;
        return api;
      },
      delete() {
        tables[table] = (tables[table] ?? []).filter((r) => !rows.includes(r));
        return api;
      },
      update(patch: Row) {
        tables[table] = (tables[table] ?? []).map((r) => (rows.includes(r) ? { ...r, ...patch } : r));
        rows = rows.map((r) => ({ ...r, ...patch }));
        return api;
      },
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      single: async () => ({ data: rows[0] ?? null, error: null }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      then(resolve: any) {
        resolve({ data: rows, error: null });
        return Promise.resolve();
      },
    };
    return api;
  }
  return { from: builder } as unknown as SupabaseClient;
}

const KCD_SNAPSHOT = {
  format: "kcd-1",
  document: { id: PROJECT_ID, pages: [], nodes: {}, tokens: {}, meta: { documentSchemaVersion: "kcd-1" } },
  rendererRequirement: { renderer: "web-dom", minVersion: 2 },
  publishedAt: "2026-12-01T00:00:00.000Z",
  contentHash: "a".repeat(64),
};

const LEGACY_SNAPSHOT = {
  schemaVersion: "website-v1",
  title: "Legacy site",
  theme: {},
  pages: [{ slug: "home", title: "Home", sections: [{ type: "hero", props: { heading: "Hi", subheading: "" } }] }],
};

function seedTables(opts: { snapshot: unknown; documentSchemaVersion?: string | null }) {
  const tables: Record<string, Row[]> = {
    projects: [
      {
        id: PROJECT_ID,
        owner_id: OWNER_ID,
        title: "Builder project",
        document_schema_version: opts.documentSchemaVersion ?? null,
      },
    ],
    project_members: [],
    website_versions: [
      { id: VERSION_ID, version_number: 1, label: "Initial", snapshot: opts.snapshot, created_by: OWNER_ID, project_id: PROJECT_ID },
    ],
    project_pages: [],
    project_sections: [],
  };
  return tables;
}

const h = vi.hoisted(() => ({ requireUser: vi.fn() }));
vi.mock("@/lib/create/auth", () => ({
  requireUser: (...args: unknown[]) => h.requireUser(...args),
  logCreate: vi.fn(),
}));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));
vi.mock("@/lib/platform/flow-events", () => ({ recordProjectFlow: vi.fn() }));

import { POST as restore } from "@/app/api/projects/[id]/versions/restore/route";

const params = () => ({ params: Promise.resolve({ id: PROJECT_ID }) });
function postReq(body: unknown) {
  return new Request(`https://kebu.test/api/projects/${PROJECT_ID}/versions/restore`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
function authAs(userId: string, userClient: SupabaseClient) {
  h.requireUser.mockResolvedValue({ supabase: userClient, user: { id: userId, email: `${userId}@kebu.test` } });
}

describe("POST /api/projects/[id]/versions/restore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("KCD-native (operation-editing) version: replies honestly that restore is unsupported, not a false 'no longer valid'", async () => {
    const tables = seedTables({ snapshot: KCD_SNAPSHOT, documentSchemaVersion: "kcd-1" });
    const userClient = makeChainableClient(tables);
    authAs(OWNER_ID, userClient);

    const res = await restore(postReq({ versionId: VERSION_ID }), params());
    const body = await res.json();

    expect(res.status).toBe(501);
    expect(body.error).not.toMatch(/no longer valid/i);
    expect(body.error).toMatch(/not yet supported/i);
    expect(body.detail).toMatch(/intact/i);
  });

  it("KCD-native version restore attempt never touches project_pages/project_sections (no destructive side effect)", async () => {
    const tables = seedTables({ snapshot: KCD_SNAPSHOT, documentSchemaVersion: "kcd-1" });
    tables.project_pages = [{ id: "p1", project_id: PROJECT_ID, slug: "home" }];
    tables.project_sections = [{ id: "s1", page_id: "p1", section_type: "hero" }];
    const userClient = makeChainableClient(tables);
    authAs(OWNER_ID, userClient);

    await restore(postReq({ versionId: VERSION_ID }), params());

    expect(tables.project_pages).toEqual([{ id: "p1", project_id: PROJECT_ID, slug: "home" }]);
    expect(tables.project_sections).toEqual([{ id: "s1", page_id: "p1", section_type: "hero" }]);
    // No new checkpoint/version should be written for a request that was refused outright.
    expect(tables.website_versions).toHaveLength(1);
  });

  it("regression guard: a legacy (non-kcd) project's snapshot format is NOT mistaken for KCD and keeps its existing behavior", async () => {
    const tables = seedTables({ snapshot: LEGACY_SNAPSHOT, documentSchemaVersion: null });
    const userClient = makeChainableClient(tables);
    authAs(OWNER_ID, userClient);

    const res = await restore(postReq({ versionId: VERSION_ID }), params());
    const body = await res.json();

    // Legacy snapshots have no `format` field at all, so they must never hit the new
    // kcd-1 short-circuit — the already-working legacy restore path completes exactly as
    // before the fix: a real 200, with the project's draft replaced by the restored
    // definition and a fresh "Before restore"/"Restored version 1" checkpoint pair recorded.
    expect(res.status).toBe(200);
    expect(body.error).toBeUndefined();
    expect(body.ok).toBe(true);
    expect(tables.website_versions.length).toBeGreaterThan(1);
  });

  it("unknown versionId: still 404s, not the new kcd-1 message", async () => {
    const tables = seedTables({ snapshot: LEGACY_SNAPSHOT });
    const userClient = makeChainableClient(tables);
    authAs(OWNER_ID, userClient);

    const res = await restore(postReq({ versionId: "99999999-9999-4999-8999-999999999999" }), params());
    expect(res.status).toBe(404);
  });
});
