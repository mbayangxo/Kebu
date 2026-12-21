import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyCreativeAssetsReviewRollout,
  asUser,
  createCreativeAssetsTestDb,
  dropCreativeAssetsTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/creative-assets-review-local-pg";

let db: Db | null = null;
const reviewer = "00000000-0000-4000-8000-000000000001";
const developerUser = "00000000-0000-4000-8000-000000000002";
const outsider = "00000000-0000-4000-8000-000000000003";
let developerProfileId: string;
let pendingAssetId: string;
let publishedAssetId: string;

/** Baseline seed, valid both before and after the rollout (kind='pattern', status='published'/'draft'). */
async function seed() {
  await db!.pool.query(`INSERT INTO auth.users (id) VALUES ($1), ($2), ($3) ON CONFLICT DO NOTHING`, [reviewer, developerUser, outsider]);
  const dev = await db!.pool.query(
    `INSERT INTO public.developer_profiles (user_id, display_name, status) VALUES ($1,'A Developer','approved') RETURNING id`,
    [developerUser],
  );
  developerProfileId = dev.rows[0].id;
  const published = await db!.pool.query(
    `INSERT INTO public.marketplace_creative_assets (developer_id, slug, kind, name, status) VALUES ($1,'pattern-kente','pattern','Kente pattern','published') RETURNING id`,
    [developerProfileId],
  );
  publishedAssetId = published.rows[0].id;
}

/**
 * Only valid once the rollout has been applied (kind='model', status='pending_review').
 * 'model' is one of REVIEWED_CREATIVE_ASSET_KINDS, which matters for the self-approval
 * trigger tests below — a non-reviewed kind would never realistically be pending_review.
 */
async function seedPendingModel() {
  const pending = await db!.pool.query(
    `INSERT INTO public.marketplace_creative_assets (developer_id, slug, kind, name, status) VALUES ($1,'market-stall-model','model','Market stall 3D model','pending_review') RETURNING id`,
    [developerProfileId],
  );
  pendingAssetId = pending.rows[0].id;
}

describe("Creative Assets Marketplace — quality-review rollout", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createCreativeAssetsTestDb();
  });
  afterAll(async () => {
    if (db) await dropCreativeAssetsTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(`TRUNCATE public.marketplace_creative_assets, public.developer_profiles, public.platform_staff_roles, public.privileged_audit_events, auth.users CASCADE`);
    await seed();
  });

  it("confirms the bug exists on the original, unmodified table: 'sticker' is not an allowed kind and 'pending_review' is not an allowed status", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.marketplace_creative_assets (developer_id, slug, kind, name) VALUES ($1,'x','sticker','X')`, [developerProfileId]),
    ).rejects.toThrow();
    await expect(
      db!.pool.query(`UPDATE public.marketplace_creative_assets SET status = 'pending_review' WHERE id = $1`, [publishedAssetId]),
    ).rejects.toThrow();
  });

  describe("after applying the rollout", () => {
    beforeEach(async () => {
      await applyCreativeAssetsReviewRollout(db!);
      await seedPendingModel();
    });

    it("accepts every new kind and rejects an unknown one", async () => {
      for (const kind of ["model", "environment", "animation", "transition", "template", "sticker", "effect"]) {
        await db!.pool.query(`INSERT INTO public.marketplace_creative_assets (developer_id, slug, kind, name) VALUES ($1,$2,$3,'X')`, [developerProfileId, `k-${kind}`, kind]);
      }
      await expect(
        db!.pool.query(`INSERT INTO public.marketplace_creative_assets (developer_id, slug, kind, name) VALUES ($1,'bad','not-a-real-kind','X')`, [developerProfileId]),
      ).rejects.toThrow();
    });

    it("defaults license_type to free-use and rejects an unknown license", async () => {
      const row = await db!.pool.query(`SELECT license_type FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]);
      expect(row.rows[0].license_type).toBe("free-use");
      await expect(
        db!.pool.query(`UPDATE public.marketplace_creative_assets SET license_type = 'whatever-i-want' WHERE id = $1`, [pendingAssetId]),
      ).rejects.toThrow();
    });

    it("lets the developer see their own pending_review and rejected submissions", async () => {
      const rows = await asUser(db!, developerUser, (client) => client.query(`SELECT id FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]));
      expect(rows.rows).toHaveLength(1);
    });

    it("hides a pending_review submission from an outsider who is not a reviewer", async () => {
      const rows = await asUser(db!, outsider, (client) => client.query(`SELECT id FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]));
      expect(rows.rows).toHaveLength(0);
    });

    it("lets an active support/admin reviewer see a pending_review submission that isn't theirs", async () => {
      await db!.pool.query(`INSERT INTO public.platform_staff_roles (user_id, role, active) VALUES ($1,'support',true)`, [reviewer]);
      const rows = await asUser(db!, reviewer, (client) => client.query(`SELECT id FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]));
      expect(rows.rows).toHaveLength(1);
    });

    it("rejects review_creative_asset from a non-reviewer", async () => {
      await expect(
        asUser(db!, outsider, (client) => client.query(`SELECT public.review_creative_asset($1, 'approve', null)`, [pendingAssetId])),
      ).rejects.toThrow(/not authorized/i);
    });

    it("lets a reviewer approve a pending submission, stamping reviewed_by/reviewed_at", async () => {
      await db!.pool.query(`INSERT INTO public.platform_staff_roles (user_id, role, active) VALUES ($1,'support',true)`, [reviewer]);
      await asUser(db!, reviewer, (client) => client.query(`SELECT public.review_creative_asset($1, 'approve', null)`, [pendingAssetId]));
      const row = await db!.pool.query(`SELECT status, reviewed_by, reviewed_at FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]);
      expect(row.rows[0].status).toBe("published");
      expect(row.rows[0].reviewed_by).toBe(reviewer);
      expect(row.rows[0].reviewed_at).not.toBeNull();
      const audit = await db!.pool.query(`SELECT action, metadata FROM public.privileged_audit_events WHERE action = 'creative_asset.review'`);
      expect(audit.rows).toHaveLength(1);
      expect(audit.rows[0].metadata.decision).toBe("approve");
    });

    it("blocks a developer from self-approving their own pending submission by writing status='published' directly — RLS alone would allow this, the trigger is the actual defense", async () => {
      await expect(
        asUser(db!, developerUser, (client) => client.query(`UPDATE public.marketplace_creative_assets SET status = 'published' WHERE id = $1`, [pendingAssetId])),
      ).rejects.toThrow(/only a kebu reviewer/i);
      const row = await db!.pool.query(`SELECT status FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]);
      expect(row.rows[0].status).toBe("pending_review");
    });

    it("still lets the developer move their own pending/rejected submission back to draft (to edit and resubmit)", async () => {
      await asUser(db!, developerUser, (client) => client.query(`UPDATE public.marketplace_creative_assets SET status = 'draft' WHERE id = $1`, [pendingAssetId]));
      const row = await db!.pool.query(`SELECT status FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]);
      expect(row.rows[0].status).toBe("draft");
    });

    it("does not block an ordinary kind's self-publish (the trigger only ever applies to model/environment/template)", async () => {
      const sticker = await db!.pool.query(`INSERT INTO public.marketplace_creative_assets (developer_id, slug, kind, name, status) VALUES ($1,'sticker-draft','sticker','Star sticker','draft') RETURNING id`, [developerProfileId]);
      await asUser(db!, developerUser, (client) => client.query(`UPDATE public.marketplace_creative_assets SET status = 'published' WHERE id = $1`, [sticker.rows[0].id]));
      const row = await db!.pool.query(`SELECT status FROM public.marketplace_creative_assets WHERE id = $1`, [sticker.rows[0].id]);
      expect(row.rows[0].status).toBe("published");
    });

    it("requires a reason to reject, and records it", async () => {
      await db!.pool.query(`INSERT INTO public.platform_staff_roles (user_id, role, active) VALUES ($1,'support',true)`, [reviewer]);
      await expect(
        asUser(db!, reviewer, (client) => client.query(`SELECT public.review_creative_asset($1, 'reject', null)`, [pendingAssetId])),
      ).rejects.toThrow(/reason/i);
      await asUser(db!, reviewer, (client) => client.query(`SELECT public.review_creative_asset($1, 'reject', 'Textures are low resolution')`, [pendingAssetId]));
      const row = await db!.pool.query(`SELECT status, rejection_reason FROM public.marketplace_creative_assets WHERE id = $1`, [pendingAssetId]);
      expect(row.rows[0].status).toBe("rejected");
      expect(row.rows[0].rejection_reason).toBe("Textures are low resolution");
    });

    it("refuses to review something that isn't pending_review (already published)", async () => {
      await db!.pool.query(`INSERT INTO public.platform_staff_roles (user_id, role, active) VALUES ($1,'support',true)`, [reviewer]);
      await expect(
        asUser(db!, reviewer, (client) => client.query(`SELECT public.review_creative_asset($1, 'approve', null)`, [publishedAssetId])),
      ).rejects.toThrow(/awaiting review/i);
    });

    it("list_pending_creative_asset_reviews returns the queue for a reviewer and nothing for anyone else", async () => {
      await db!.pool.query(`INSERT INTO public.platform_staff_roles (user_id, role, active) VALUES ($1,'support',true)`, [reviewer]);
      const asReviewer = await asUser(db!, reviewer, (client) => client.query(`SELECT * FROM public.list_pending_creative_asset_reviews()`));
      expect(asReviewer.rows.map((r) => r.id)).toEqual([pendingAssetId]);
      const asOutsider = await asUser(db!, outsider, (client) => client.query(`SELECT * FROM public.list_pending_creative_asset_reviews()`));
      expect(asOutsider.rows).toHaveLength(0);
    });

    it("leaves the existing free-acquire boundary (status='published', price_cents=0) semantically unchanged", async () => {
      const row = await db!.pool.query(`SELECT status FROM public.marketplace_creative_assets WHERE id = $1 AND status = 'published' AND price_cents = 0`, [publishedAssetId]);
      expect(row.rows).toHaveLength(1);
    });
  });
});
