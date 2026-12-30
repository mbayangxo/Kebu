import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { AiDisabledError, assertAiEnabled, isAiEnabledForCaller } from "@/lib/yande/ai-independence";

type Row = { ai_enabled?: boolean } | null;

function fakeSupabase(opts: {
  userRow?: Row;
  userError?: { message: string } | null;
  projectRow?: Row;
  projectError?: { message: string } | null;
}): SupabaseClient {
  return {
    from(table: string) {
      const isUser = table === "user_profiles";
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        async maybeSingle() {
          if (isUser) return { data: opts.userRow ?? null, error: opts.userError ?? null };
          return { data: opts.projectRow ?? null, error: opts.projectError ?? null };
        },
      };
    },
  } as unknown as SupabaseClient;
}

describe("AI Independence — effective enablement", () => {
  it("is enabled by default when both rows have ai_enabled true", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: true }, projectRow: { ai_enabled: true } });
    const status = await isAiEnabledForCaller({ supabase, userId: "u1", projectId: "p1" });
    expect(status).toEqual({ enabled: true });
  });

  it("is enabled when no userId or projectId is given at all (system/unscoped caller)", async () => {
    const supabase = fakeSupabase({});
    const status = await isAiEnabledForCaller({ supabase, userId: null });
    expect(status).toEqual({ enabled: true });
  });

  it("account-level false disables AI even with no project given", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: false } });
    const status = await isAiEnabledForCaller({ supabase, userId: "u1" });
    expect(status).toEqual({ enabled: false, scope: "account" });
  });

  it("project-level false disables AI even when the account is enabled", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: true }, projectRow: { ai_enabled: false } });
    const status = await isAiEnabledForCaller({ supabase, userId: "u1", projectId: "p1" });
    expect(status).toEqual({ enabled: false, scope: "project" });
  });

  it("account-level false wins even when the project itself is enabled (narrows, never widens)", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: false }, projectRow: { ai_enabled: true } });
    const status = await isAiEnabledForCaller({ supabase, userId: "u1", projectId: "p1" });
    expect(status).toEqual({ enabled: false, scope: "account" });
  });

  it("fails OPEN (enabled) on a lookup error — never a new way for AI to break for everyone", async () => {
    const supabase = fakeSupabase({ userError: { message: "column ai_enabled does not exist" } });
    const status = await isAiEnabledForCaller({ supabase, userId: "u1" });
    expect(status).toEqual({ enabled: true });
  });

  it("fails OPEN when no row exists for the user yet", async () => {
    const supabase = fakeSupabase({ userRow: null });
    const status = await isAiEnabledForCaller({ supabase, userId: "u1" });
    expect(status).toEqual({ enabled: true });
  });

  it("requires a confirmed enabled setting for an opt-in workflow that can continue natively", async () => {
    const supabase = fakeSupabase({ userError: { message: "Profile lookup unavailable" } });
    await expect(isAiEnabledForCaller({ supabase, userId: "u1", requireConfirmedPreference: true }))
      .resolves.toEqual({ enabled: false, scope: "account" });
    const configured = fakeSupabase({ userRow: { ai_enabled: true } });
    await expect(isAiEnabledForCaller({ supabase: configured, userId: "u1", requireConfirmedPreference: true }))
      .resolves.toEqual({ enabled: true });
  });

  it("assertAiEnabled resolves silently when enabled", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: true } });
    await expect(assertAiEnabled({ supabase, userId: "u1" })).resolves.toBeUndefined();
  });

  it("assertAiEnabled throws AiDisabledError with the right scope and a clear, actionable message", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: false } });
    await expect(assertAiEnabled({ supabase, userId: "u1" })).rejects.toSatisfy((e: unknown) => {
      expect(e).toBeInstanceOf(AiDisabledError);
      expect((e as AiDisabledError).scope).toBe("account");
      expect((e as Error).message).toMatch(/account settings/i);
      return true;
    });
  });

  it("assertAiEnabled reports project scope distinctly from account scope", async () => {
    const supabase = fakeSupabase({ userRow: { ai_enabled: true }, projectRow: { ai_enabled: false } });
    await expect(assertAiEnabled({ supabase, userId: "u1", projectId: "p1" })).rejects.toSatisfy((e: unknown) => {
      expect(e).toBeInstanceOf(AiDisabledError);
      expect((e as AiDisabledError).scope).toBe("project");
      expect((e as Error).message).toMatch(/project settings/i);
      return true;
    });
  });
});
