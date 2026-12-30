/**
 * Real local-Postgres regression test for supabase/migrations/20261229010001_studio_creative_review.sql —
 * Creative Review Room's core review-item table. Self-skips without a reachable local
 * Postgres (LOCAL_PG_TEST_URL), same convention as every other *.db.test.ts in this directory.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Db,
  applyCreativeReviewRollout,
  createCreativeReviewTestDb,
  dropCreativeReviewTestDb,
  isLocalPgReachable,
} from "./db/creative-review-local-pg";

let db: Db | null = null;
const ownerId = "00000000-0000-4000-8000-000000000001";
let designId: string;

describe("studio_creative_review_items rollout", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createCreativeReviewTestDb();
    await applyCreativeReviewRollout(db);
  });
  afterAll(async () => {
    await dropCreativeReviewTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(
      `TRUNCATE public.studio_creative_review_items, public.studio_design_collaborators, public.create_designs, auth.users CASCADE`,
    );
    await db.pool.query(`INSERT INTO auth.users (id) VALUES ($1)`, [ownerId]);
    const design = await db.pool.query(`INSERT INTO public.create_designs (owner_id, title) VALUES ($1,'Hero concept') RETURNING id`, [ownerId]);
    designId = design.rows[0].id;
  });

  it("accepts a pending review item with every field defaulted honestly", async () => {
    const result = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by) VALUES ($1,$2)
       RETURNING decision, decision_note, is_favorite, archived_at, locked_layer_ids, decided_at, group_id, derived_from_id`,
      [designId, ownerId],
    );
    expect(result.rows[0]).toMatchObject({
      decision: "pending",
      decision_note: "",
      is_favorite: false,
      archived_at: null,
      decided_at: null,
      group_id: null,
      derived_from_id: null,
    });
    expect(result.rows[0].locked_layer_ids).toEqual([]);
  });

  it("rejects an invalid decision value", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.studio_creative_review_items (design_id, created_by, decision) VALUES ($1,$2,'maybe')`, [designId, ownerId]),
    ).rejects.toThrow();
  });

  it("rejects a 'pending' row that already has a decided_at (decision/decided_at must move together)", async () => {
    await expect(
      db!.pool.query(
        `INSERT INTO public.studio_creative_review_items (design_id, created_by, decision, decided_at) VALUES ($1,$2,'pending',now())`,
        [designId, ownerId],
      ),
    ).rejects.toThrow();
  });

  it("rejects an 'approved' row with no decided_at (same lockstep check, the other direction)", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.studio_creative_review_items (design_id, created_by, decision) VALUES ($1,$2,'approved')`, [designId, ownerId]),
    ).rejects.toThrow();
  });

  it("accepts a real decision with decided_at, decided_by and a note", async () => {
    const result = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by, decision, decision_note, decided_by, decided_at)
       VALUES ($1,$2,'rejected','Palette clashes with brand kit',$2,now()) RETURNING decision, decision_note, decided_by`,
      [designId, ownerId],
    );
    expect(result.rows[0]).toMatchObject({ decision: "rejected", decision_note: "Palette clashes with brand kit", decided_by: ownerId });
  });

  it("rejects locked_layer_ids that is not a JSON array", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.studio_creative_review_items (design_id, created_by, locked_layer_ids) VALUES ($1,$2,'{"not":"an array"}')`, [
        designId,
        ownerId,
      ]),
    ).rejects.toThrow();
  });

  it("accepts a real locked_layer_ids array", async () => {
    const result = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by, locked_layer_ids) VALUES ($1,$2,'["cta","headline"]'::jsonb) RETURNING locked_layer_ids`,
      [designId, ownerId],
    );
    expect(result.rows[0].locked_layer_ids).toEqual(["cta", "headline"]);
  });

  it("links a branch to its parent via derived_from_id, sharing a group_id", async () => {
    const parent = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by, group_id) VALUES ($1,$2,'cg_1') RETURNING id`,
      [designId, ownerId],
    );
    const parentId = parent.rows[0].id;
    const branchDesign = await db!.pool.query(`INSERT INTO public.create_designs (owner_id, title) VALUES ($1,'Revision') RETURNING id`, [ownerId]);
    const branch = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by, group_id, derived_from_id) VALUES ($1,$2,'cg_1',$3) RETURNING derived_from_id, group_id`,
      [branchDesign.rows[0].id, ownerId, parentId],
    );
    expect(branch.rows[0]).toMatchObject({ derived_from_id: parentId, group_id: "cg_1" });
  });

  it("deleting the parent review item sets a child's derived_from_id to null, never orphaning a broken FK", async () => {
    const parent = await db!.pool.query(`INSERT INTO public.studio_creative_review_items (design_id, created_by) VALUES ($1,$2) RETURNING id`, [
      designId,
      ownerId,
    ]);
    const branchDesign = await db!.pool.query(`INSERT INTO public.create_designs (owner_id, title) VALUES ($1,'Revision') RETURNING id`, [ownerId]);
    const branch = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by, derived_from_id) VALUES ($1,$2,$3) RETURNING id`,
      [branchDesign.rows[0].id, ownerId, parent.rows[0].id],
    );
    await db!.pool.query(`DELETE FROM public.studio_creative_review_items WHERE id=$1`, [parent.rows[0].id]);
    const after = await db!.pool.query(`SELECT derived_from_id FROM public.studio_creative_review_items WHERE id=$1`, [branch.rows[0].id]);
    expect(after.rows[0].derived_from_id).toBeNull();
  });

  it("deleting the design cascades to its review items instead of leaving orphaned rows", async () => {
    await db!.pool.query(`INSERT INTO public.studio_creative_review_items (design_id, created_by) VALUES ($1,$2)`, [designId, ownerId]);
    await db!.pool.query(`DELETE FROM public.create_designs WHERE id=$1`, [designId]);
    const orphaned = await db!.pool.query(`SELECT 1 FROM public.studio_creative_review_items WHERE design_id=$1`, [designId]);
    expect(orphaned.rows).toHaveLength(0);
  });

  it("real updated_at trigger fires on update", async () => {
    const inserted = await db!.pool.query(
      `INSERT INTO public.studio_creative_review_items (design_id, created_by) VALUES ($1,$2) RETURNING id, updated_at`,
      [designId, ownerId],
    );
    await new Promise((r) => setTimeout(r, 10));
    const updated = await db!.pool.query(`UPDATE public.studio_creative_review_items SET is_favorite = true WHERE id=$1 RETURNING updated_at`, [
      inserted.rows[0].id,
    ]);
    expect(new Date(updated.rows[0].updated_at).getTime()).toBeGreaterThan(new Date(inserted.rows[0].updated_at).getTime());
  });

  it("rejects decision_note longer than 1000 chars", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.studio_creative_review_items (design_id, created_by, decision_note) VALUES ($1,$2,$3)`, [
        designId,
        ownerId,
        "x".repeat(1001),
      ]),
    ).rejects.toThrow();
  });
});
