import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  access: vi.fn(),
  adminAccess: vi.fn(),
  listMembers: vi.fn(),
  listInvites: vi.fn(),
  createInvite: vi.fn(),
  revokeInvite: vi.fn(),
  updateRole: vi.fn(),
  removeMember: vi.fn(),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser: mocks.auth, logCreate: vi.fn() }));
vi.mock("@/lib/create/project-access", () => ({ assertProjectEditorAccess: mocks.access }));
vi.mock("@/lib/create/project-members", () => ({
  assertProjectAdminAccess: mocks.adminAccess,
  isProjectMemberRole: (v: unknown) => v === "admin" || v === "editor" || v === "viewer",
  listProjectMembers: mocks.listMembers,
  projectMemberRoleLabel: (r: string) => r,
  PROJECT_MEMBER_ROLES: ["admin", "editor", "viewer"],
  updateProjectMemberRole: mocks.updateRole,
  removeProjectMember: mocks.removeMember,
}));
vi.mock("@/lib/create/project-invites", () => ({
  createProjectInvite: mocks.createInvite,
  listProjectInvites: mocks.listInvites,
  revokeProjectInvite: mocks.revokeInvite,
}));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));

import { GET, POST, PATCH, DELETE } from "@/app/api/projects/[id]/collaborators/route";

const projectId = "11111111-1111-4111-8111-111111111111";
const ownerId = "22222222-2222-4222-8222-222222222222";
const ctx = { params: Promise.resolve({ id: projectId }) };

function req(method: string, body?: unknown) {
  return new NextRequest(`https://kebu.test/api/projects/${projectId}/collaborators`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.auth.mockResolvedValue({ user: { id: ownerId, email: "owner@kebu.test" }, supabase: {} });
});

describe("GET /api/projects/[id]/collaborators", () => {
  it("requires at least viewer-level project access", async () => {
    mocks.access.mockResolvedValue(null);
    const res = await GET(req("GET"), ctx);
    expect(res.status).toBe(404);
  });

  it("lets the owner see members, invites and the manage flag", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId }, via: "owner" });
    mocks.listMembers.mockResolvedValue({ members: [{ user_id: "u1", role: "editor" }] });
    mocks.listInvites.mockResolvedValue({ invites: [{ id: "inv1", email: "a@b.com", role: "editor", status: "pending", message: null, expires_at: "2099-01-01", token: "tok" }] });

    const res = await GET(req("GET"), ctx);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.canManage).toBe(true);
    expect(data.yourRole).toBe("owner");
    expect(data.members).toHaveLength(1);
    expect(data.invites).toHaveLength(1);
  });

  it("hides invites from a non-admin editor collaborator", async () => {
    mocks.access.mockResolvedValue({ project: { id: projectId, owner_id: ownerId }, via: "member", role: "editor" });
    mocks.listMembers.mockResolvedValue({ members: [] });

    const res = await GET(req("GET"), ctx);
    const data = await res.json();
    expect(data.canManage).toBe(false);
    expect(data.invites).toEqual([]);
    expect(mocks.listInvites).not.toHaveBeenCalled();
  });
});

describe("POST /api/projects/[id]/collaborators (invite)", () => {
  it("rejects a non-admin caller", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: false });
    const res = await POST(req("POST", { email: "a@b.com", role: "editor" }), ctx);
    expect(res.status).toBe(403);
    expect(mocks.createInvite).not.toHaveBeenCalled();
  });

  it("rejects an invalid role before touching the database", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: true, isOwner: true, project: { id: projectId, owner_id: ownerId } });
    const res = await POST(req("POST", { email: "a@b.com", role: "superuser" }), ctx);
    expect(res.status).toBe(400);
    expect(mocks.createInvite).not.toHaveBeenCalled();
  });

  it("creates an invite for an admin caller", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: true, isOwner: true, project: { id: projectId, owner_id: ownerId } });
    const supabase = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({ eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: { id: projectId, title: "My Site" } }) })) })),
      })),
    };
    mocks.auth.mockResolvedValue({ user: { id: ownerId, email: "owner@kebu.test" }, supabase });
    mocks.createInvite.mockResolvedValue({ ok: true, inviteId: "inv1", token: "tok", acceptUrl: "https://kebu.test/invite/project/tok", emailed: false });

    const res = await POST(req("POST", { email: "friend@kebu.test", role: "editor" }), ctx);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(mocks.createInvite).toHaveBeenCalledWith(
      supabase,
      expect.objectContaining({ projectId, email: "friend@kebu.test", role: "editor", invitedBy: ownerId }),
    );
  });
});

describe("PATCH /api/projects/[id]/collaborators", () => {
  it("rejects a non-admin caller", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: false });
    const res = await PATCH(req("PATCH", { action: "revoke", inviteId: "x" }), ctx);
    expect(res.status).toBe(403);
  });

  it("revokes a pending invite", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: true, isOwner: true, project: { id: projectId, owner_id: ownerId } });
    mocks.revokeInvite.mockResolvedValue({ ok: true });
    const inviteId = "33333333-3333-4333-8333-333333333333";
    const res = await PATCH(req("PATCH", { action: "revoke", inviteId }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.revokeInvite).toHaveBeenCalledWith(expect.anything(), { projectId, inviteId });
  });

  it("changes a collaborator's role", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: true, isOwner: true, project: { id: projectId, owner_id: ownerId } });
    mocks.updateRole.mockResolvedValue({ ok: true });
    const targetUserId = "44444444-4444-4444-8444-444444444444";
    const res = await PATCH(req("PATCH", { action: "update_role", userId: targetUserId, role: "admin" }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.updateRole).toHaveBeenCalledWith(expect.anything(), { projectId, userId: targetUserId, role: "admin" });
  });
});

describe("DELETE /api/projects/[id]/collaborators", () => {
  it("rejects a non-admin caller", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: false });
    const targetUserId = "55555555-5555-4555-8555-555555555555";
    const res = await DELETE(req("DELETE", { userId: targetUserId }), ctx);
    expect(res.status).toBe(403);
    expect(mocks.removeMember).not.toHaveBeenCalled();
  });

  it("removes a collaborator for an admin caller", async () => {
    mocks.adminAccess.mockResolvedValue({ ok: true, isOwner: true, project: { id: projectId, owner_id: ownerId } });
    mocks.removeMember.mockResolvedValue({ ok: true });
    const targetUserId = "55555555-5555-4555-8555-555555555555";
    const res = await DELETE(req("DELETE", { userId: targetUserId }), ctx);
    expect(res.status).toBe(200);
    expect(mocks.removeMember).toHaveBeenCalledWith(expect.anything(), { projectId, userId: targetUserId });
  });
});
