/**
 * Real local-Postgres regression test for supabase/rollouts/studio-ugc-submissions.sql —
 * Advertising & Campaign Studio's UGC submission intake. Self-skips without a reachable local
 * Postgres (LOCAL_PG_TEST_URL, default postgres://postgres:localtest@127.0.0.1:5432/postgres).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Db,
  applyUgcSubmissionsRollout,
  createUgcSubmissionsTestDb,
  dropUgcSubmissionsTestDb,
  isLocalPgReachable,
} from "./db/ugc-submissions-local-pg";

let db: Db | null = null;
const ownerId = "00000000-0000-4000-8000-000000000002";
const submitterId = "00000000-0000-4000-8000-000000000003";
let campaignId: string;

describe("studio_ugc_submissions rollout", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createUgcSubmissionsTestDb();
    await applyUgcSubmissionsRollout(db);
  });
  afterAll(async () => {
    await dropUgcSubmissionsTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(`TRUNCATE public.studio_ugc_submissions, public.studio_campaign_projects, auth.users CASCADE`);
    await db.pool.query(`INSERT INTO auth.users (id) VALUES ($1), ($2)`, [ownerId, submitterId]);
    const campaign = await db.pool.query(`INSERT INTO public.studio_campaign_projects (owner_id, title) VALUES ($1,'Launch') RETURNING id`, [ownerId]);
    campaignId = campaign.rows[0].id;
  });

  function insert(overrides: Record<string, unknown> = {}) {
    const base: Record<string, unknown> = {
      owner_id: ownerId,
      campaign_id: campaignId,
      submitter_user_id: submitterId,
      media_url: "https://example.com/a.jpg",
      media_kind: "image",
      consent_text: "I own this and give permission to use it.",
      ...overrides,
    };
    const columns = Object.keys(base);
    const values = Object.values(base);
    const placeholders = columns.map((_, i) => `$${i + 1}`);
    return db!.pool.query(
      `INSERT INTO public.studio_ugc_submissions (${columns.join(",")}) VALUES (${placeholders.join(",")}) RETURNING status, media_kind, consent_text`,
      values,
    );
  }

  it("accepts a real, complete submission", async () => {
    const result = await insert();
    expect(result.rows[0]).toMatchObject({ status: "pending", media_kind: "image", consent_text: "I own this and give permission to use it." });
  });

  it("rejects a submission with no consent text at all", async () => {
    await expect(insert({ consent_text: "" })).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects the business submitting its own content as UGC (submitter_user_id = owner_id)", async () => {
    await expect(insert({ submitter_user_id: ownerId })).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects an unrecognized media_kind", async () => {
    await expect(insert({ media_kind: "audio" })).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects an unrecognized status", async () => {
    await expect(insert({ status: "deleted" })).rejects.toMatchObject({ code: "23514" });
  });

  it("cascades delete when the campaign is deleted — never an orphaned submission", async () => {
    await insert();
    await db!.pool.query(`DELETE FROM public.studio_campaign_projects WHERE id = $1`, [campaignId]);
    const remaining = await db!.pool.query(`SELECT count(*) FROM public.studio_ugc_submissions WHERE campaign_id = $1`, [campaignId]);
    expect(Number(remaining.rows[0].count)).toBe(0);
  });

  it("real trigger keeps updated_at current on a review UPDATE", async () => {
    const inserted = await insert();
    void inserted;
    const row = await db!.pool.query(`SELECT id, updated_at FROM public.studio_ugc_submissions LIMIT 1`);
    const before = row.rows[0].updated_at as Date;
    await new Promise((r) => setTimeout(r, 20));
    const updated = await db!.pool.query(`UPDATE public.studio_ugc_submissions SET status = 'approved' WHERE id = $1 RETURNING updated_at`, [row.rows[0].id]);
    expect(new Date(updated.rows[0].updated_at as Date).getTime()).toBeGreaterThan(new Date(before).getTime());
  });
});
