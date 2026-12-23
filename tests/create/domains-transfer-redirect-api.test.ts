import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requireUser = vi.fn();

vi.mock("@/lib/create/auth", () => ({
  requireUser: (...args: unknown[]) => requireUser(...args),
  logCreate: vi.fn(),
}));

vi.mock("@/lib/api-guard", () => ({
  builderRateLimit: () => null,
}));

import { POST as transferDomain } from "@/app/api/projects/[id]/domains/[domainId]/transfer/route";
import { PUT as putRedirect, DELETE as deleteRedirect } from "@/app/api/projects/[id]/domains/[domainId]/redirect/route";
import { invalidateCustomDomainCache } from "@/lib/create/resolve-custom-domain";

const PROJECT_A = "11111111-1111-4111-8111-111111111111"; // source
const PROJECT_B = "22222222-2222-4222-8222-222222222222"; // destination, same owner
const PROJECT_C = "44444444-4444-4444-8444-444444444444"; // not owned by the caller
const DOMAIN_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_DOMAIN_ID = "55555555-5555-4555-8555-555555555555";
const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function authError(status = 401) {
  return {
    error: new Response(JSON.stringify({ error: "Sign in required." }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  };
}

type ProjectRow = { id: string; owner_id: string; subdomain: string | null };
type DomainRow = {
  id: string;
  project_id: string;
  hostname: string;
  status: string;
  is_primary: boolean;
  redirect_to_hostname?: string | null;
};

function mockSupabase(opts: {
  projects: ProjectRow[];
  domains: DomainRow[];
  destinationDomainCount?: number;
}) {
  const projects = opts.projects;
  const domains = [...opts.domains];

  return {
    from(table: string) {
      if (table === "projects") {
        return {
          select: () => ({
            eq: (_c: string, id: string) => ({
              eq: (_c2: string, uid: string) => ({
                maybeSingle: async () => ({
                  data: projects.find((p) => p.id === id && p.owner_id === uid) ?? null,
                }),
              }),
            }),
          }),
        };
      }

      if (table === "site_domains") {
        return {
          select: (cols?: string) => ({
            eq: (col1: string, val1: string) => {
              // GET by hostname (redirect target lookup) — single .eq then maybeSingle
              if (col1 === "hostname") {
                return {
                  maybeSingle: async () => ({
                    data: domains.find((d) => d.hostname === val1) ?? null,
                  }),
                };
              }
              // count query for destination domain count: .eq("project_id", x) with head:true
              if (col1 === "project_id" && cols === "id") {
                return Promise.resolve({ count: opts.destinationDomainCount ?? 0 });
              }
              return {
                eq: (col2: string, val2: string) => ({
                  maybeSingle: async () => {
                    const row = domains.find(
                      (d) => (d as Record<string, unknown>)[col1] === val1 && d.project_id === val2,
                    );
                    return { data: row ?? null };
                  },
                }),
              };
            },
          }),
          update: (patch: Partial<DomainRow>) => ({
            eq: (col1: string, val1: string) => ({
              eq: (col2: string, val2: string) => ({
                select: () => ({
                  single: async () => {
                    const row = domains.find((d) => d.id === val1 && d.project_id === val2);
                    if (!row) return { data: null, error: { message: "not found" } };
                    const merged = { ...row, ...patch };
                    return { data: merged, error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    },
  };
}

const originalServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

describe("Domain transfer", () => {
  beforeEach(() => {
    requireUser.mockReset();
    // Access-denied cases fall through assertProjectEditorAccess's
    // not-owned path to a real createServiceClient() — without this, that
    // would attempt a live network call to whatever Supabase URL is in this
    // environment's .env and hang until timeout. Deleting the key makes
    // createServiceClient() return null immediately (same as production
    // behavior when service credentials genuinely aren't configured).
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  afterAll(() => {
    if (originalServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
  });

  it("rejects logged-out users", async () => {
    requireUser.mockResolvedValue(authError());
    const res = await transferDomain(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ toProjectId: PROJECT_B }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(401);
  });

  it("rejects a destination project the caller cannot access", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [{ id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" }],
        domains: [{ id: DOMAIN_ID, project_id: PROJECT_A, hostname: "mybrand.com", status: "verified", is_primary: true }],
      }),
    });
    const res = await transferDomain(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ toProjectId: PROJECT_C }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(404);
  });

  it("moves the domain to the destination project with no DNS step, and becomes primary when the destination had none", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [
          { id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" },
          { id: PROJECT_B, owner_id: USER_A, subdomain: "brand-new" },
        ],
        domains: [{ id: DOMAIN_ID, project_id: PROJECT_A, hostname: "mybrand.com", status: "verified", is_primary: true }],
        destinationDomainCount: 0,
      }),
    });
    const res = await transferDomain(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ toProjectId: PROJECT_B }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.domain.project_id).toBe(PROJECT_B);
    expect(body.domain.is_primary).toBe(true);
    expect(body.message).toMatch(/No DNS change needed/);
  });

  it("does not become primary when the destination already has a domain", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [
          { id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" },
          { id: PROJECT_B, owner_id: USER_A, subdomain: "brand-new" },
        ],
        domains: [{ id: DOMAIN_ID, project_id: PROJECT_A, hostname: "mybrand.com", status: "verified", is_primary: true }],
        destinationDomainCount: 1,
      }),
    });
    const res = await transferDomain(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ toProjectId: PROJECT_B }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.domain.is_primary).toBe(false);
  });

  it("rejects transferring to the same project", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [{ id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" }],
        domains: [{ id: DOMAIN_ID, project_id: PROJECT_A, hostname: "mybrand.com", status: "verified", is_primary: true }],
      }),
    });
    const res = await transferDomain(
      new Request("http://localhost", { method: "POST", body: JSON.stringify({ toProjectId: PROJECT_A }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(400);
  });
});

describe("Domain redirect", () => {
  beforeEach(() => {
    requireUser.mockReset();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  afterEach(() => {
    invalidateCustomDomainCache();
  });

  afterAll(() => {
    if (originalServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalServiceKey;
  });

  it("rejects a redirect target the caller does not control", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [{ id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" }],
        domains: [
          { id: DOMAIN_ID, project_id: PROJECT_A, hostname: "old.com", status: "verified", is_primary: true },
          { id: OTHER_DOMAIN_ID, project_id: PROJECT_C, hostname: "someoneelse.com", status: "verified", is_primary: true },
        ],
      }),
    });
    const res = await putRedirect(
      new Request("http://localhost", { method: "PUT", body: JSON.stringify({ toHostname: "someoneelse.com" }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(400);
  });

  it("rejects redirecting a domain to itself", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [{ id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" }],
        domains: [{ id: DOMAIN_ID, project_id: PROJECT_A, hostname: "old.com", status: "verified", is_primary: true }],
      }),
    });
    const res = await putRedirect(
      new Request("http://localhost", { method: "PUT", body: JSON.stringify({ toHostname: "old.com" }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(400);
  });

  it("sets a redirect to another of the caller's own verified domains", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [
          { id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" },
          { id: PROJECT_B, owner_id: USER_A, subdomain: "brand-new" },
        ],
        domains: [
          { id: DOMAIN_ID, project_id: PROJECT_A, hostname: "old.com", status: "verified", is_primary: true },
          { id: OTHER_DOMAIN_ID, project_id: PROJECT_B, hostname: "new.com", status: "verified", is_primary: true },
        ],
      }),
    });
    const res = await putRedirect(
      new Request("http://localhost", { method: "PUT", body: JSON.stringify({ toHostname: "new.com" }) }),
      { params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.domain.redirect_to_hostname).toBe("new.com");
  });

  it("clears a redirect", async () => {
    requireUser.mockResolvedValue({
      user: { id: USER_A },
      supabase: mockSupabase({
        projects: [{ id: PROJECT_A, owner_id: USER_A, subdomain: "brand-old" }],
        domains: [
          {
            id: DOMAIN_ID,
            project_id: PROJECT_A,
            hostname: "old.com",
            status: "verified",
            is_primary: true,
            redirect_to_hostname: "new.com",
          },
        ],
      }),
    });
    const res = await deleteRedirect(new Request("http://localhost", { method: "DELETE" }), {
      params: Promise.resolve({ id: PROJECT_A, domainId: DOMAIN_ID }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.domain.redirect_to_hostname).toBeNull();
  });
});
