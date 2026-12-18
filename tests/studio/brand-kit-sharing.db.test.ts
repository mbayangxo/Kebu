import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyTeamSharingRollout,
  asUser,
  createBrandKitTestDb,
  dropBrandKitTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/brand-kit-local-pg";

let db: Db | null = null;
const owner = "00000000-0000-0000-0000-000000000001";
const teammate = "00000000-0000-0000-0000-000000000002";
const outsider = "00000000-0000-0000-0000-000000000003";
let businessId: string;
let kitId: string;

async function seed() {
  await db!.pool.query(`INSERT INTO auth.users (id) VALUES ($1), ($2), ($3) ON CONFLICT DO NOTHING`, [owner, teammate, outsider]);
  const { rows } = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  businessId = rows[0].id;
  await db!.pool.query(
    `INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'founder','active')`,
    [businessId, owner],
  );
  const kit = await db!.pool.query(
    `INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Team kit') RETURNING id`,
    [owner, businessId],
  );
  kitId = kit.rows[0].id;
}

describe("business_brand_kits RLS — team sharing rollout", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createBrandKitTestDb();
  });
  afterAll(async () => {
    if (db) await dropBrandKitTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(`TRUNCATE public.business_brand_kits, public.business_members, public.businesses, auth.users CASCADE`);
    await seed();
  });

  it("confirms the bug exists on the original, unmodified policy: a teammate cannot see the shared kit", async () => {
    await db!.pool.query(`INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'creative','active')`, [businessId, teammate]);
    const rows = await asUser(db!, teammate, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [kitId]));
    expect(rows.rows).toHaveLength(0);
  });

  describe("after applying the rollout", () => {
    beforeEach(async () => {
      await applyTeamSharingRollout(db!);
      await db!.pool.query(`INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'creative','active')`, [businessId, teammate]);
    });

    it("lets an active business member read a teammate's business-scoped kit", async () => {
      const rows = await asUser(db!, teammate, (client) => client.query(`SELECT id, name FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      expect(rows.rows).toHaveLength(1);
      expect(rows.rows[0].name).toBe("Team kit");
    });

    it("still denies read to someone who is not a member of the business", async () => {
      const rows = await asUser(db!, outsider, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      expect(rows.rows).toHaveLength(0);
    });

    it("keeps a personal (business_id null) kit visible only to its own owner", async () => {
      const personal = await db!.pool.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1, NULL, 'Personal kit') RETURNING id`, [owner]);
      const asOwner = await asUser(db!, owner, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [personal.rows[0].id]));
      const asTeammate = await asUser(db!, teammate, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [personal.rows[0].id]));
      expect(asOwner.rows).toHaveLength(1);
      expect(asTeammate.rows).toHaveLength(0);
    });

    it("still restricts UPDATE and DELETE to the owner — a teammate cannot edit or remove the shared kit", async () => {
      await expect(
        asUser(db!, teammate, (client) => client.query(`UPDATE public.business_brand_kits SET name = 'Hijacked' WHERE id = $1`, [kitId])),
      ).resolves.toMatchObject({ rowCount: 0 }); // RLS silently filters the target row rather than erroring
      await expect(
        asUser(db!, teammate, (client) => client.query(`DELETE FROM public.business_brand_kits WHERE id = $1`, [kitId])),
      ).resolves.toMatchObject({ rowCount: 0 });
      const stillThere = await db!.pool.query(`SELECT name FROM public.business_brand_kits WHERE id = $1`, [kitId]);
      expect(stillThere.rows[0].name).toBe("Team kit");
    });

    it("still lets the owner update and delete their own kit", async () => {
      await asUser(db!, owner, (client) => client.query(`UPDATE public.business_brand_kits SET name = 'Renamed' WHERE id = $1`, [kitId]));
      const renamed = await db!.pool.query(`SELECT name FROM public.business_brand_kits WHERE id = $1`, [kitId]);
      expect(renamed.rows[0].name).toBe("Renamed");
      await asUser(db!, owner, (client) => client.query(`DELETE FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      const gone = await db!.pool.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [kitId]);
      expect(gone.rows).toHaveLength(0);
    });
  });
});
