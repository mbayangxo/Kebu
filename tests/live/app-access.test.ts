import { afterEach, describe, expect, it, vi } from "vitest";
import { builtinsEnabled, ligueyEnabled, palaverEnabled, qaOrigin } from "@/lib/live/app-access";

const realProductionOrigin = "https://tnygqgcqlnlsmjpygrca.supabase.co";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("builtinsEnabled (Live Rooms + Friends)", () => {
  it("stays off against today's real, unmigrated production database even when VERCEL_ENV is production", () => {
    vi.stubEnv("KEBU_PUBLIC_LIVE_QA", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", realProductionOrigin);
    expect(builtinsEnabled()).toBe(false);
  });

  it("turns on for the migrated QA origin regardless of VERCEL_ENV — this is the regression guard: a blanket VERCEL_ENV===production check would wrongly keep this off forever even once the schema is really there", () => {
    vi.stubEnv("KEBU_PUBLIC_LIVE_QA", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", qaOrigin);
    expect(builtinsEnabled()).toBe(true);
  });

  it("stays off without the explicit flag, even on the migrated origin", () => {
    vi.stubEnv("KEBU_PUBLIC_LIVE_QA", "false");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", qaOrigin);
    expect(builtinsEnabled()).toBe(false);
  });

  it("works against a local loopback database for the local-fixture test harness", () => {
    vi.stubEnv("KEBU_PUBLIC_LIVE_QA", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    expect(builtinsEnabled()).toBe(true);
  });

  it("stays off for an unrelated real-looking https origin", () => {
    vi.stubEnv("KEBU_PUBLIC_LIVE_QA", "true");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://some-other-project.supabase.co");
    expect(builtinsEnabled()).toBe(false);
  });
});

describe("ligueyEnabled", () => {
  it("stays off against today's real production database even when VERCEL_ENV is production", () => {
    vi.stubEnv("KEBU_LIGUEY_QA", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", realProductionOrigin);
    expect(ligueyEnabled()).toBe(false);
  });

  it("turns on for the migrated QA origin regardless of VERCEL_ENV", () => {
    vi.stubEnv("KEBU_LIGUEY_QA", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", qaOrigin);
    expect(ligueyEnabled()).toBe(true);
  });

  it("works against localhost for the local-fixture test harness, independent of VERCEL_ENV", () => {
    vi.stubEnv("KEBU_LIGUEY_QA", "true");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:3000");
    expect(ligueyEnabled()).toBe(true);
  });

  it("stays off without the explicit flag", () => {
    vi.stubEnv("KEBU_LIGUEY_QA", "false");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", qaOrigin);
    expect(ligueyEnabled()).toBe(false);
  });
});

describe("palaverEnabled", () => {
  it("stays off against today's real production database even when VERCEL_ENV is production", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", realProductionOrigin);
    vi.stubEnv("KEBU_PALAVER_PILOT_SITE", "pilot-business-1");
    expect(palaverEnabled()).toBe(false);
  });

  it("turns on for the migrated QA origin with a pilot site configured, regardless of VERCEL_ENV", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", qaOrigin);
    vi.stubEnv("KEBU_PALAVER_PILOT_SITE", "pilot-business-1");
    expect(palaverEnabled()).toBe(true);
  });

  it("stays off without a pilot site configured, even on the migrated origin", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", qaOrigin);
    vi.stubEnv("KEBU_PALAVER_PILOT_SITE", "");
    expect(palaverEnabled()).toBe(false);
  });
});
