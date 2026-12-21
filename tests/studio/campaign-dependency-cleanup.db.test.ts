import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyDependencyCleanupRollout,
  createCampaignDependencyTestDb,
  dropCampaignDependencyTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/campaign-dependency-cleanup-local-pg";

let db: Db | null = null;
const owner = "00000000-0000-0000-0000-000000000001";
let businessId: string;

async function seed() {
  await db!.pool.query(`INSERT INTO auth.users (id) VALUES ($1) ON CONFLICT DO NOTHING`, [owner]);
  const { rows } = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  businessId = rows[0].id;
}

describe("studio_campaign_projects dependency cleanup — AFTER DELETE triggers", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createCampaignDependencyTestDb();
  });
  afterAll(async () => {
    if (db) await dropCampaignDependencyTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(
      `TRUNCATE public.studio_campaign_projects, public.studio_video_projects, public.create_designs, public.businesses, auth.users CASCADE`,
    );
    await seed();
  });

  it("confirms the gap exists before the rollout: deleting a referenced design leaves its id stuck in design_ids", async () => {
    const design = await db!.pool.query(
      `INSERT INTO public.create_designs (owner_id, business_id, title) VALUES ($1,$2,'Poster') RETURNING id`,
      [owner, businessId],
    );
    const designId = design.rows[0].id;
    const campaign = await db!.pool.query(
      `INSERT INTO public.studio_campaign_projects (owner_id, business_id, title, design_ids) VALUES ($1,$2,'Launch',ARRAY[$3]::uuid[]) RETURNING id`,
      [owner, businessId, designId],
    );
    const campaignId = campaign.rows[0].id;

    await db!.pool.query(`DELETE FROM public.create_designs WHERE id = $1`, [designId]);

    const after = await db!.pool.query(`SELECT design_ids FROM public.studio_campaign_projects WHERE id = $1`, [campaignId]);
    expect(after.rows[0].design_ids).toEqual([designId]); // still dangling — the bug this rollout fixes
  });

  describe("after applying the rollout", () => {
    beforeEach(async () => {
      await applyDependencyCleanupRollout(db!);
    });

    it("strips a deleted design's id from the campaign's design_ids, leaving other ids intact", async () => {
      const [designA, designB] = await Promise.all([
        db!.pool.query(`INSERT INTO public.create_designs (owner_id, business_id, title) VALUES ($1,$2,'Poster A') RETURNING id`, [owner, businessId]),
        db!.pool.query(`INSERT INTO public.create_designs (owner_id, business_id, title) VALUES ($1,$2,'Poster B') RETURNING id`, [owner, businessId]),
      ]);
      const idA = designA.rows[0].id;
      const idB = designB.rows[0].id;
      const campaign = await db!.pool.query(
        `INSERT INTO public.studio_campaign_projects (owner_id, business_id, title, design_ids) VALUES ($1,$2,'Launch',ARRAY[$3,$4]::uuid[]) RETURNING id`,
        [owner, businessId, idA, idB],
      );
      const campaignId = campaign.rows[0].id;

      await db!.pool.query(`DELETE FROM public.create_designs WHERE id = $1`, [idA]);

      const after = await db!.pool.query(`SELECT design_ids FROM public.studio_campaign_projects WHERE id = $1`, [campaignId]);
      expect(after.rows[0].design_ids).toEqual([idB]);
    });

    it("strips a deleted video project's id from the campaign's video_project_ids", async () => {
      const video = await db!.pool.query(
        `INSERT INTO public.studio_video_projects (owner_id, business_id, title) VALUES ($1,$2,'Reel') RETURNING id`,
        [owner, businessId],
      );
      const videoId = video.rows[0].id;
      const campaign = await db!.pool.query(
        `INSERT INTO public.studio_campaign_projects (owner_id, business_id, title, video_project_ids) VALUES ($1,$2,'Launch',ARRAY[$3]::uuid[]) RETURNING id`,
        [owner, businessId, videoId],
      );
      const campaignId = campaign.rows[0].id;

      await db!.pool.query(`DELETE FROM public.studio_video_projects WHERE id = $1`, [videoId]);

      const after = await db!.pool.query(`SELECT video_project_ids FROM public.studio_campaign_projects WHERE id = $1`, [campaignId]);
      expect(after.rows[0].video_project_ids).toEqual([]);
    });

    it("touches no campaign row when the deleted design is not referenced by any campaign", async () => {
      const unrelatedDesign = await db!.pool.query(
        `INSERT INTO public.create_designs (owner_id, business_id, title) VALUES ($1,$2,'Unused') RETURNING id`,
        [owner, businessId],
      );
      const referencedDesign = await db!.pool.query(
        `INSERT INTO public.create_designs (owner_id, business_id, title) VALUES ($1,$2,'Kept') RETURNING id`,
        [owner, businessId],
      );
      const campaign = await db!.pool.query(
        `INSERT INTO public.studio_campaign_projects (owner_id, business_id, title, design_ids, updated_at) VALUES ($1,$2,'Launch',ARRAY[$3]::uuid[],'2020-01-01') RETURNING id, updated_at`,
        [owner, businessId, referencedDesign.rows[0].id],
      );
      const campaignId = campaign.rows[0].id;
      const updatedAtBefore = campaign.rows[0].updated_at;

      await db!.pool.query(`DELETE FROM public.create_designs WHERE id = $1`, [unrelatedDesign.rows[0].id]);

      const after = await db!.pool.query(`SELECT design_ids, updated_at FROM public.studio_campaign_projects WHERE id = $1`, [campaignId]);
      expect(after.rows[0].design_ids).toEqual([referencedDesign.rows[0].id]);
      expect(new Date(after.rows[0].updated_at as string).getTime()).toBe(new Date(updatedAtBefore as string).getTime());
    });

    it("strips a deleted design's id from every campaign that references it, not just the first", async () => {
      const design = await db!.pool.query(
        `INSERT INTO public.create_designs (owner_id, business_id, title) VALUES ($1,$2,'Shared poster') RETURNING id`,
        [owner, businessId],
      );
      const designId = design.rows[0].id;
      const campaignX = await db!.pool.query(
        `INSERT INTO public.studio_campaign_projects (owner_id, business_id, title, design_ids) VALUES ($1,$2,'Campaign X',ARRAY[$3]::uuid[]) RETURNING id`,
        [owner, businessId, designId],
      );
      const campaignY = await db!.pool.query(
        `INSERT INTO public.studio_campaign_projects (owner_id, business_id, title, design_ids) VALUES ($1,$2,'Campaign Y',ARRAY[$3]::uuid[]) RETURNING id`,
        [owner, businessId, designId],
      );

      await db!.pool.query(`DELETE FROM public.create_designs WHERE id = $1`, [designId]);

      const rows = await db!.pool.query(
        `SELECT id, design_ids FROM public.studio_campaign_projects WHERE id = ANY($1::uuid[])`,
        [[campaignX.rows[0].id, campaignY.rows[0].id]],
      );
      for (const row of rows.rows) {
        expect(row.design_ids).toEqual([]);
      }
    });
  });
});
