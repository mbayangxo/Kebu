import { describe, expect, it, vi } from "vitest";
import {
  BRAND_KIT_ADMIN_ROLES,
  canCreateBusinessBrandKit,
  canEditBusinessBrandKit,
  roleCanEditBrandKit,
  roleCanManageBrandKitEditors,
} from "@/lib/studio/brand-kit-permissions";

const userId = "11111111-1111-4111-8111-111111111111";
const otherId = "22222222-2222-4222-8222-222222222222";
const businessId = "33333333-3333-4333-8333-333333333333";

function supabaseWithGrant(hasGrant: boolean) {
  return {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: hasGrant ? { user_id: userId } : null, error: null }),
    })),
  } as unknown as Parameters<typeof canEditBusinessBrandKit>[0];
}

describe("roleCanEditBrandKit / roleCanManageBrandKitEditors", () => {
  it("only the designated admin tier can edit by role alone", () => {
    expect(BRAND_KIT_ADMIN_ROLES).toEqual(["founder", "administrator", "brand_manager"]);
    for (const role of BRAND_KIT_ADMIN_ROLES) expect(roleCanEditBrandKit(role)).toBe(true);
    for (const role of ["employee", "viewer", "developer", "designer", "manager", "creative", null, undefined]) {
      expect(roleCanEditBrandKit(role)).toBe(false);
    }
  });

  it("only founder/administrator may manage explicit editor grants — not even a brand_manager", () => {
    expect(roleCanManageBrandKitEditors("founder")).toBe(true);
    expect(roleCanManageBrandKitEditors("administrator")).toBe(true);
    expect(roleCanManageBrandKitEditors("brand_manager")).toBe(false);
    expect(roleCanManageBrandKitEditors("employee")).toBe(false);
    expect(roleCanManageBrandKitEditors(null)).toBe(false);
  });
});

describe("canEditBusinessBrandKit — existing-row write check", () => {
  it("a personal kit (businessId null) is owner-only, regardless of role", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(canEditBusinessBrandKit(supabase, { userId, businessId: null, ownerId: userId, callerRole: null })).resolves.toBe(true);
    await expect(canEditBusinessBrandKit(supabase, { userId: otherId, businessId: null, ownerId: userId, callerRole: "founder" })).resolves.toBe(false);
  });

  it("the kit's own creator may always edit it, even with a plain role and no grant", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(
      canEditBusinessBrandKit(supabase, { userId, businessId, ownerId: userId, callerRole: "employee" }),
    ).resolves.toBe(true);
  });

  it("an admin-tier role may edit a teammate's kit without needing a grant row", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(
      canEditBusinessBrandKit(supabase, { userId: otherId, businessId, ownerId: userId, callerRole: "administrator" }),
    ).resolves.toBe(true);
    expect(supabase.from).not.toHaveBeenCalled(); // settled by role alone — no wasted query
  });

  it("a plain role with an explicit grant row may edit a teammate's kit", async () => {
    const supabase = supabaseWithGrant(true);
    await expect(
      canEditBusinessBrandKit(supabase, { userId: otherId, businessId, ownerId: userId, callerRole: "employee" }),
    ).resolves.toBe(true);
  });

  it("a plain role with no grant and no ownership is refused", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(
      canEditBusinessBrandKit(supabase, { userId: otherId, businessId, ownerId: userId, callerRole: "employee" }),
    ).resolves.toBe(false);
  });
});

describe("canCreateBusinessBrandKit — new-row check", () => {
  it("never takes an owner-id shortcut — the creator always equals the would-be owner, so this must check role/grant for real", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(canCreateBusinessBrandKit(supabase, { userId, businessId, callerRole: "employee" })).resolves.toBe(false);
  });

  it("allows creation for the admin tier", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(canCreateBusinessBrandKit(supabase, { userId, businessId, callerRole: "brand_manager" })).resolves.toBe(true);
  });

  it("allows creation for a grant-holder with a plain role", async () => {
    const supabase = supabaseWithGrant(true);
    await expect(canCreateBusinessBrandKit(supabase, { userId, businessId, callerRole: "viewer" })).resolves.toBe(true);
  });

  it("a personal kit (businessId null) needs no special permission beyond being signed in", async () => {
    const supabase = supabaseWithGrant(false);
    await expect(canCreateBusinessBrandKit(supabase, { userId, businessId: null, callerRole: null })).resolves.toBe(true);
  });
});
