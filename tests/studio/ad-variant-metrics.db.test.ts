/**
 * Real local-Postgres regression test for supabase/migrations/20261229010000_studio_ad_variant_metrics.sql —
 * Advertising & Campaign Studio's basic A/B variant-comparison table. Self-skips without a
 * reachable local Postgres (LOCAL_PG_TEST_URL, default
 * postgres://postgres:localtest@127.0.0.1:5432/postgres), same convention as every other
 * *.db.test.ts in this directory.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Db,
  applyAdVariantMetricsMigration,
  createAdVariantMetricsTestDb,
  dropAdVariantMetricsTestDb,
  isLocalPgReachable,
} from "./db/ad-variant-metrics-local-pg";

let db: Db | null = null;
const ownerId = "00000000-0000-4000-8000-000000000002";
let campaignId: string;
let designId: string;

describe("studio_ad_variant_metrics migration", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createAdVariantMetricsTestDb();
    await applyAdVariantMetricsMigration(db);
  });
  afterAll(async () => {
    await dropAdVariantMetricsTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(`TRUNCATE public.studio_ad_variant_metrics, public.studio_campaign_projects, public.create_designs, auth.users CASCADE`);
    await db.pool.query(`INSERT INTO auth.users (id) VALUES ($1)`, [ownerId]);
    const campaign = await db.pool.query(`INSERT INTO public.studio_campaign_projects (owner_id, title) VALUES ($1,'Launch') RETURNING id`, [ownerId]);
    campaignId = campaign.rows[0].id;
    const design = await db.pool.query(`INSERT INTO public.create_designs (owner_id, title) VALUES ($1,'Hero concept') RETURNING id`, [ownerId]);
    designId = design.rows[0].id;
  });

  it("accepts a real row with all three numbers and a note", async () => {
    const result = await db!.pool.query(
      `INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id, concept_group_id, impressions, clicks, conversions, note)
       VALUES ($1,$2,$3,'cg1',1000,40,4,'Ran on Meta') RETURNING impressions, clicks, conversions, note`,
      [ownerId, campaignId, designId],
    );
    expect(result.rows[0]).toMatchObject({ impressions: "1000", clicks: "40", conversions: "4", note: "Ran on Meta" });
  });

  it("defaults impressions/clicks/conversions/note when omitted — honestly 'no data yet'", async () => {
    const result = await db!.pool.query(
      `INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id) VALUES ($1,$2,$3) RETURNING impressions, clicks, conversions, note`,
      [ownerId, campaignId, designId],
    );
    expect(result.rows[0]).toMatchObject({ impressions: "0", clicks: "0", conversions: "0", note: "" });
  });

  it("rejects a negative or absurdly large count", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id, impressions) VALUES ($1,$2,$3,-1)`, [ownerId, campaignId, designId]),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      db!.pool.query(`INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id, impressions) VALUES ($1,$2,$3,9999999999)`, [ownerId, campaignId, designId]),
    ).rejects.toThrow();
  });

  it("enforces exactly one row per design (unique design_id) — one variant, one record", async () => {
    await db!.pool.query(`INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id) VALUES ($1,$2,$3)`, [ownerId, campaignId, designId]);
    await expect(
      db!.pool.query(`INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id) VALUES ($1,$2,$3)`, [ownerId, campaignId, designId]),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("cascades delete when the design is deleted — never an orphaned metrics row", async () => {
    await db!.pool.query(`INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id) VALUES ($1,$2,$3)`, [ownerId, campaignId, designId]);
    await db!.pool.query(`DELETE FROM public.create_designs WHERE id = $1`, [designId]);
    const remaining = await db!.pool.query(`SELECT count(*) FROM public.studio_ad_variant_metrics WHERE design_id = $1`, [designId]);
    expect(Number(remaining.rows[0].count)).toBe(0);
  });

  it("real trigger keeps updated_at current on an UPDATE", async () => {
    const inserted = await db!.pool.query(
      `INSERT INTO public.studio_ad_variant_metrics (owner_id, campaign_id, design_id) VALUES ($1,$2,$3) RETURNING updated_at`,
      [ownerId, campaignId, designId],
    );
    const before = inserted.rows[0].updated_at as Date;
    await new Promise((r) => setTimeout(r, 20));
    const updated = await db!.pool.query(
      `UPDATE public.studio_ad_variant_metrics SET clicks = 5 WHERE design_id = $1 RETURNING updated_at`,
      [designId],
    );
    expect(new Date(updated.rows[0].updated_at as Date).getTime()).toBeGreaterThan(new Date(before).getTime());
  });
});
