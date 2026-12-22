import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { setupKebuFirstLoginDatabase } from "./kebu-setup-fixture";
import { supabaseOverPg } from "../business/pg-supabase-shim";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;

type PgliteLike = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  exec: (sql: string) => Promise<unknown>;
  close: () => Promise<void>;
};

const requireUser = vi.fn();
vi.mock("@/lib/create/auth", () => ({
  requireUser: (...args: unknown[]) => requireUser(...args),
}));

/**
 * Real-SQL regression for "first login" — app/api/me/kebu-setup/route.ts's
 * onboardingComplete flag, the actual server-tracked signal the real
 * middleware/dashboard/welcome gate already relies on
 * (app/dashboard/page.tsx: `if (!homeData.summary.setup?.onboardingComplete)
 * router.replace("/welcome?next=/dashboard")`). Run against a real Postgres
 * engine (PGlite), calling the real, unmodified route handlers — nothing
 * here is reimplemented route logic, only the Postgres transport and the
 * Supabase auth lookup are adapted (same convention as
 * tests/business/store-onboarding.local.test.ts).
 */
describe.skipIf(!root)("First-login intent gate — real onboardingComplete persistence", () => {
  let db: PgliteLike;
  let userId: string;

  beforeAll(async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    db = new PGlite();
    await setupKebuFirstLoginDatabase(db);
    const { rows } = await db.query("insert into auth.users(email) values ('newcomer@example.test') returning id");
    userId = rows[0]!.id as string;
    // Mirrors what the real signup trigger (handle_new_user) leaves behind:
    // a profile row with no kebu_setup override yet, so the column's own
    // real default (onboardingComplete:false) is what a brand-new account
    // actually has — not a value this test fabricates.
    await db.query("insert into public.user_profiles(id) values ($1)", [userId]);
  });

  afterAll(async () => {
    await db.close();
  });

  beforeEach(() => {
    requireUser.mockReset();
    requireUser.mockResolvedValue({ user: { id: userId, email: "newcomer@example.test" }, supabase: supabaseOverPg(db) });
  });

  it("a brand-new account's real server-side flag starts false — not a client-only assumption", async () => {
    const { GET } = await import("@/app/api/me/kebu-setup/route");
    const res = await GET();
    const body = await res.json();
    expect(body.setup.onboardingComplete).toBe(false);
  });

  it("answering 'find work or hire' persists the real Liguey destination and flips the flag server-side", async () => {
    const { PATCH } = await import("@/app/api/me/kebu-setup/route");
    const req = new Request("http://localhost/api/me/kebu-setup", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        intents: ["find_work"],
        tools: ["liguey", "opportunities"],
        persona: "personal",
        workspaceName: "",
        onboardingComplete: true,
        version: "v2",
      }),
    });
    const res = await PATCH(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.setup.onboardingComplete).toBe(true);
    expect(body.setup.tools).toContain("liguey");

    // Real persistence, read back with a fresh query — not an in-memory echo.
    const row = await db.query("select kebu_setup from public.user_profiles where id=$1", [userId]);
    expect((row.rows[0]!.kebu_setup as { onboardingComplete: boolean }).onboardingComplete).toBe(true);
  });

  it("a second login never re-asks: the real flag stays true on the very next GET", async () => {
    const { GET } = await import("@/app/api/me/kebu-setup/route");
    const res = await GET();
    const body = await res.json();
    expect(body.setup.onboardingComplete).toBe(true);
    expect(body.setup.intents).toContain("find_work");
  });

  it("the paired Opportunity OS intake persists the real find_job goal Liguey maps to", async () => {
    const { PATCH } = await import("@/app/api/me/opportunity-profile/route");
    const req = new Request("http://localhost/api/me/opportunity-profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mainGoal: "find_job",
        goals: ["find_job"],
        interestPaths: ["creative_media"],
        resourceNeeds: ["country_intel"],
        startingBudgetBand: "not_sure",
        preferredCountryCodes: [],
        enjoyDoing: "",
        intakeComplete: true,
      }),
    });
    const res = await PATCH(req);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile.mainGoal).toBe("find_job");
    expect(body.profile.intakeComplete).toBe(true);

    const row = await db.query("select main_goal, intake_complete from public.opportunity_profiles where user_id=$1", [userId]);
    expect(row.rows[0]).toMatchObject({ main_goal: "find_job", intake_complete: true });
  });
});
