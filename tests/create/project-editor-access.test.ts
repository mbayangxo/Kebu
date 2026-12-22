import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertProjectEditorAccess,
  ProjectAccessQueryError,
} from "@/lib/create/project-access";

const createServiceClient = vi.fn();
const resolveSupportAuthorization = vi.fn();

vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: (...args: unknown[]) => createServiceClient(...args),
}));

vi.mock("@/lib/create/support-access", () => ({
  logSupportAccess: vi.fn(),
  resolveSupportAuthorization: (...args: unknown[]) => resolveSupportAuthorization(...args),
}));

vi.mock("@/lib/create/support-session", () => ({
  currentSupportSession: vi.fn(),
}));

function makeOwnerLookup(result: { data: unknown; error: { message: string } | null }) {
  const query: Record<string, unknown> = {};
  query.select = vi.fn().mockReturnValue(query);
  query.eq = vi.fn().mockReturnValue(query);
  query.maybeSingle = vi.fn().mockResolvedValue(result);

  return {
    from: vi.fn().mockReturnValue(query),
  } as unknown as SupabaseClient;
}

describe("assertProjectEditorAccess", () => {
  it("fails closed when a foreign project cannot be checked server-side", async () => {
    createServiceClient.mockReturnValueOnce(null);
    const client = makeOwnerLookup({ data: null, error: null });

    await expect(
      assertProjectEditorAccess(client, {
        userId: "foreign-user",
        projectId: "project-1",
      }),
    ).resolves.toBeNull();
  });

  it("returns owner access when the owned project query succeeds", async () => {
    const project = { id: "project-1", owner_id: "owner-1" };
    const client = makeOwnerLookup({ data: project, error: null });

    await expect(
      assertProjectEditorAccess(client, {
        userId: "owner-1",
        projectId: "project-1",
      }),
    ).resolves.toEqual({ project, via: "owner" });
  });

  it("does not disguise a database query failure as missing access", async () => {
    const client = makeOwnerLookup({
      data: null,
      error: { message: "column projects.site_password_enabled does not exist" },
    });

    await expect(
      assertProjectEditorAccess(client, {
        userId: "owner-1",
        projectId: "project-1",
      }),
    ).rejects.toEqual(
      expect.objectContaining<ProjectAccessQueryError>({
        name: "ProjectAccessQueryError",
        message:
          "Project access owner lookup failed: column projects.site_password_enabled does not exist",
      }),
    );
  });

  it.each([
    ["no membership", null],
    ["an unauthorized role", { role: "viewer" }],
  ])("denies a foreign tenant with %s", async (_description, membership) => {
    const projectQuery: Record<string, unknown> = {};
    projectQuery.select = vi.fn().mockReturnValue(projectQuery);
    projectQuery.eq = vi.fn().mockReturnValue(projectQuery);
    projectQuery.maybeSingle = vi.fn().mockResolvedValue({
      data: { id: "project-1", owner_id: "owner-1", business_id: "business-1" },
      error: null,
    });

    // project_members has no row for this caller in these scenarios — a distinct table
    // from business_members so a stray match on one can never leak into the other.
    const projectMembersQuery: Record<string, unknown> = {};
    projectMembersQuery.select = vi.fn().mockReturnValue(projectMembersQuery);
    projectMembersQuery.eq = vi.fn().mockReturnValue(projectMembersQuery);
    projectMembersQuery.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });

    const membershipQuery: Record<string, unknown> = {};
    membershipQuery.select = vi.fn().mockReturnValue(membershipQuery);
    membershipQuery.eq = vi.fn().mockReturnValue(membershipQuery);
    membershipQuery.maybeSingle = vi.fn().mockResolvedValue({ data: membership, error: null });

    const service = {
      from: vi.fn((table: string) =>
        table === "projects"
          ? projectQuery
          : table === "project_members"
            ? projectMembersQuery
            : membershipQuery,
      ),
    } as unknown as SupabaseClient;
    createServiceClient.mockReturnValueOnce(service);
    resolveSupportAuthorization.mockResolvedValueOnce(null);
    const client = makeOwnerLookup({ data: null, error: null });

    await expect(
      assertProjectEditorAccess(client, {
        userId: "foreign-user",
        projectId: "project-1",
      }),
    ).resolves.toBeNull();
    expect(resolveSupportAuthorization).toHaveBeenCalled();
  });

  function makeServiceWithMember(opts: {
    project?: { id: string; owner_id: string; business_id?: string | null };
    member: { role: string } | null;
  }) {
    const projectQuery: Record<string, unknown> = {};
    projectQuery.select = vi.fn().mockReturnValue(projectQuery);
    projectQuery.eq = vi.fn().mockReturnValue(projectQuery);
    projectQuery.maybeSingle = vi.fn().mockResolvedValue({
      data: opts.project ?? { id: "project-1", owner_id: "owner-1", business_id: null },
      error: null,
    });

    const projectMembersQuery: Record<string, unknown> = {};
    projectMembersQuery.select = vi.fn().mockReturnValue(projectMembersQuery);
    projectMembersQuery.eq = vi.fn().mockReturnValue(projectMembersQuery);
    projectMembersQuery.maybeSingle = vi.fn().mockResolvedValue({
      data: opts.member,
      error: null,
    });

    const businessMembersQuery: Record<string, unknown> = {};
    businessMembersQuery.select = vi.fn().mockReturnValue(businessMembersQuery);
    businessMembersQuery.eq = vi.fn().mockReturnValue(businessMembersQuery);
    businessMembersQuery.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });

    return {
      from: vi.fn((table: string) =>
        table === "projects"
          ? projectQuery
          : table === "project_members"
            ? projectMembersQuery
            : businessMembersQuery,
      ),
    } as unknown as SupabaseClient;
  }

  it("grants access via project_members for an active admin collaborator", async () => {
    const service = makeServiceWithMember({ member: { role: "admin" } });
    createServiceClient.mockReturnValueOnce(service);
    const client = makeOwnerLookup({ data: null, error: null });

    await expect(
      assertProjectEditorAccess(client, { userId: "collaborator-1", projectId: "project-1" }),
    ).resolves.toEqual({
      project: { id: "project-1", owner_id: "owner-1", business_id: null },
      via: "member",
      role: "admin",
    });
  });

  it("grants access via project_members for an active editor collaborator", async () => {
    const service = makeServiceWithMember({ member: { role: "editor" } });
    createServiceClient.mockReturnValueOnce(service);
    const client = makeOwnerLookup({ data: null, error: null });

    await expect(
      assertProjectEditorAccess(client, { userId: "collaborator-1", projectId: "project-1" }),
    ).resolves.toMatchObject({ via: "member", role: "editor" });
  });

  it("denies a plain viewer collaborator the default editor-level access", async () => {
    const service = makeServiceWithMember({ member: { role: "viewer" } });
    createServiceClient.mockReturnValueOnce(service);
    resolveSupportAuthorization.mockResolvedValueOnce(null);
    const client = makeOwnerLookup({ data: null, error: null });

    await expect(
      assertProjectEditorAccess(client, { userId: "collaborator-1", projectId: "project-1" }),
    ).resolves.toBeNull();
  });

  it("grants a viewer collaborator read access when minimumRole is explicitly 'viewer'", async () => {
    const service = makeServiceWithMember({ member: { role: "viewer" } });
    createServiceClient.mockReturnValueOnce(service);
    const client = makeOwnerLookup({ data: null, error: null });

    await expect(
      assertProjectEditorAccess(client, {
        userId: "collaborator-1",
        projectId: "project-1",
        minimumRole: "viewer",
      }),
    ).resolves.toMatchObject({ via: "member", role: "viewer" });
  });

  it("removing a project_members row denies access on the next check (no stale grant)", async () => {
    const serviceStillMember = makeServiceWithMember({ member: { role: "editor" } });
    createServiceClient.mockReturnValueOnce(serviceStillMember);
    const client = makeOwnerLookup({ data: null, error: null });
    await expect(
      assertProjectEditorAccess(client, { userId: "collaborator-1", projectId: "project-1" }),
    ).resolves.toMatchObject({ via: "member" });

    const serviceRemoved = makeServiceWithMember({ member: null });
    createServiceClient.mockReturnValueOnce(serviceRemoved);
    resolveSupportAuthorization.mockResolvedValueOnce(null);
    await expect(
      assertProjectEditorAccess(client, { userId: "collaborator-1", projectId: "project-1" }),
    ).resolves.toBeNull();
  });
});
