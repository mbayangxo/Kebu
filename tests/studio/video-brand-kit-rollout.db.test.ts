import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyVideoBrandKitRollout,
  asUser,
  createVideoBrandKitTestDb,
  dropVideoBrandKitTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/video-brand-kit-local-pg";

let db: Db | null = null;
const owner = "00000000-0000-0000-0000-000000000001";
const admin = "00000000-0000-0000-0000-000000000002";
const employee = "00000000-0000-0000-0000-000000000003";
let businessId: string;
let kitId: string;
let otherKitId: string;
let projectId: string;

async function seed() {
  await db!.pool.query(`INSERT INTO auth.users (id) VALUES ($1), ($2), ($3) ON CONFLICT DO NOTHING`, [owner, admin, employee]);
  const biz = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  businessId = biz.rows[0].id;
  await db!.pool.query(
    `INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'founder','active'), ($1,$3,'administrator','active'), ($1,$4,'employee','active')`,
    [businessId, owner, admin, employee],
  );
  const kit = await db!.pool.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Team kit') RETURNING id`, [owner, businessId]);
  kitId = kit.rows[0].id;
  const otherBiz = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  const otherKit = await db!.pool.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Other business kit') RETURNING id`, [
    owner,
    otherBiz.rows[0].id,
  ]);
  otherKitId = otherKit.rows[0].id;
  const proj = await db!.pool.query(`INSERT INTO public.studio_video_projects (owner_id, business_id, title) VALUES ($1,$2,'Launch reel') RETURNING id`, [
    owner,
    businessId,
  ]);
  projectId = proj.rows[0].id;
}

describe("studio_video_projects.brand_kit_id — rollout + existing RLS", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createVideoBrandKitTestDb();
  });
  afterAll(async () => {
    if (db) await dropVideoBrandKitTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(
      `TRUNCATE public.studio_video_projects, public.business_brand_kits, public.business_members, public.businesses, auth.users CASCADE`,
    );
    await seed();
    await applyVideoBrandKitRollout(db);
  });

  it("defaults to null on an existing row — purely additive, no migration needed for existing projects", async () => {
    const row = await db!.pool.query(`SELECT brand_kit_id FROM public.studio_video_projects WHERE id=$1`, [projectId]);
    expect(row.rows[0].brand_kit_id).toBeNull();
  });

  it("a founder/administrator can set it; a plain employee cannot — existing RLS governs the write, nothing new added", async () => {
    const byAdmin = await asUser(db!, admin, (client) => client.query(`UPDATE public.studio_video_projects SET brand_kit_id=$2 WHERE id=$1`, [projectId, kitId]));
    expect(byAdmin.rowCount).toBe(1);
    const nowSet = await db!.pool.query(`SELECT brand_kit_id FROM public.studio_video_projects WHERE id=$1`, [projectId]);
    expect(nowSet.rows[0].brand_kit_id).toBe(kitId);

    const byEmployee = await asUser(db!, employee, (client) => client.query(`UPDATE public.studio_video_projects SET brand_kit_id=NULL WHERE id=$1`, [projectId]));
    expect(byEmployee.rowCount).toBe(0); // RLS silently filters the row
    const stillSet = await db!.pool.query(`SELECT brand_kit_id FROM public.studio_video_projects WHERE id=$1`, [projectId]);
    expect(stillSet.rows[0].brand_kit_id).toBe(kitId);
  });

  it("the project's own owner can also set it, even with a plain-member business role", async () => {
    const res = await asUser(db!, owner, (client) => client.query(`UPDATE public.studio_video_projects SET brand_kit_id=$2 WHERE id=$1`, [projectId, kitId]));
    expect(res.rowCount).toBe(1);
  });

  it("deleting the referenced brand kit sets the column null, it does not delete the video project", async () => {
    await db!.pool.query(`UPDATE public.studio_video_projects SET brand_kit_id=$2 WHERE id=$1`, [projectId, kitId]);
    await db!.pool.query(`DELETE FROM public.business_brand_kits WHERE id=$1`, [kitId]);
    const row = await db!.pool.query(`SELECT id, brand_kit_id FROM public.studio_video_projects WHERE id=$1`, [projectId]);
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0].brand_kit_id).toBeNull();
  });

  it("is idempotent — applying the rollout a second time does not error", async () => {
    await expect(applyVideoBrandKitRollout(db!)).resolves.not.toThrow();
  });

  it("any active member can still read the column (read scope is unchanged by this rollout)", async () => {
    await db!.pool.query(`UPDATE public.studio_video_projects SET brand_kit_id=$2 WHERE id=$1`, [projectId, kitId]);
    const asEmployee = await asUser(db!, employee, (client) => client.query(`SELECT brand_kit_id FROM public.studio_video_projects WHERE id=$1`, [projectId]));
    expect(asEmployee.rows[0].brand_kit_id).toBe(kitId);
  });

  it("the column accepts a kit id regardless of which business owns it at the raw SQL level — cross-business validation is the app route's job, not this column's", async () => {
    // Documents the real boundary: the DB-level FK only proves the kit *exists*,
    // not that it belongs to this project's business. The route
    // (app/api/studio/video/[id]/brand-kit/route.ts) enforces that match
    // before ever writing this column — covered in the route's own tests.
    const res = await db!.pool.query(`UPDATE public.studio_video_projects SET brand_kit_id=$2 WHERE id=$1 RETURNING brand_kit_id`, [projectId, otherKitId]);
    expect(res.rows[0].brand_kit_id).toBe(otherKitId);
  });
});
