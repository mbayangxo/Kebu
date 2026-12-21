import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyStickerCollectionsRollout,
  asUser,
  createStickerCollectionsTestDb,
  dropStickerCollectionsTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/sticker-collections-local-pg";

let db: Db | null = null;
const owner = "00000000-0000-4000-8000-000000000001";
const teammate = "00000000-0000-4000-8000-000000000002";
const outsider = "00000000-0000-4000-8000-000000000003";
let businessId: string;
let collectionId: string;

async function seed() {
  await db!.pool.query(`INSERT INTO auth.users (id) VALUES ($1), ($2), ($3) ON CONFLICT DO NOTHING`, [owner, teammate, outsider]);
  const biz = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  businessId = biz.rows[0].id;
  await db!.pool.query(`INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'founder','active')`, [businessId, owner]);
  const items = JSON.stringify([{ id: "a1", spec: { faceShape: "circle", eyes: "happy", mouth: "smile" }, animation: "bounce", label: "Happy" }]);
  const col = await db!.pool.query(
    `INSERT INTO public.studio_sticker_collections (owner_id, business_id, name, items) VALUES ($1,$2,'Team set',$3::jsonb) RETURNING id`,
    [owner, businessId, items],
  );
  collectionId = col.rows[0].id;
}

describe("studio_sticker_collections — rollout", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createStickerCollectionsTestDb();
  });
  afterAll(async () => {
    if (db) await dropStickerCollectionsTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await applyStickerCollectionsRollout(db);
    await db.pool.query(`TRUNCATE public.studio_sticker_collections, public.business_members, public.businesses, auth.users CASCADE`);
    await seed();
  });

  it("lets an active business member read a teammate's business-scoped collection", async () => {
    await db!.pool.query(`INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'designer','active')`, [businessId, teammate]);
    const rows = await asUser(db!, teammate, (client) => client.query(`SELECT name FROM public.studio_sticker_collections WHERE id = $1`, [collectionId]));
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].name).toBe("Team set");
  });

  it("denies read to someone who is not a member of the business", async () => {
    const rows = await asUser(db!, outsider, (client) => client.query(`SELECT id FROM public.studio_sticker_collections WHERE id = $1`, [collectionId]));
    expect(rows.rows).toHaveLength(0);
  });

  it("keeps a personal (business_id null) collection visible only to its own owner", async () => {
    const personal = await db!.pool.query(`INSERT INTO public.studio_sticker_collections (owner_id, business_id, name) VALUES ($1, NULL, 'My own set') RETURNING id`, [owner]);
    const asOwner = await asUser(db!, owner, (client) => client.query(`SELECT id FROM public.studio_sticker_collections WHERE id = $1`, [personal.rows[0].id]));
    const asOutsider = await asUser(db!, outsider, (client) => client.query(`SELECT id FROM public.studio_sticker_collections WHERE id = $1`, [personal.rows[0].id]));
    expect(asOwner.rows).toHaveLength(1);
    expect(asOutsider.rows).toHaveLength(0);
  });

  it("still restricts writes to the owner — a teammate cannot edit or delete a shared collection", async () => {
    await db!.pool.query(`INSERT INTO public.business_members (business_id, user_id, role, status) VALUES ($1,$2,'designer','active')`, [businessId, teammate]);
    await expect(
      asUser(db!, teammate, (client) => client.query(`UPDATE public.studio_sticker_collections SET name = 'Hijacked' WHERE id = $1`, [collectionId])),
    ).resolves.toMatchObject({ rowCount: 0 });
    await expect(
      asUser(db!, teammate, (client) => client.query(`DELETE FROM public.studio_sticker_collections WHERE id = $1`, [collectionId])),
    ).resolves.toMatchObject({ rowCount: 0 });
    const stillThere = await db!.pool.query(`SELECT name FROM public.studio_sticker_collections WHERE id = $1`, [collectionId]);
    expect(stillThere.rows[0].name).toBe("Team set");
  });

  it("lets the owner update and delete their own collection", async () => {
    await asUser(db!, owner, (client) => client.query(`UPDATE public.studio_sticker_collections SET name = 'Renamed' WHERE id = $1`, [collectionId]));
    const renamed = await db!.pool.query(`SELECT name, updated_at, created_at FROM public.studio_sticker_collections WHERE id = $1`, [collectionId]);
    expect(renamed.rows[0].name).toBe("Renamed");
    expect(new Date(renamed.rows[0].updated_at).getTime()).toBeGreaterThanOrEqual(new Date(renamed.rows[0].created_at).getTime());
    await asUser(db!, owner, (client) => client.query(`DELETE FROM public.studio_sticker_collections WHERE id = $1`, [collectionId]));
    const gone = await db!.pool.query(`SELECT id FROM public.studio_sticker_collections WHERE id = $1`, [collectionId]);
    expect(gone.rows).toHaveLength(0);
  });

  it("rejects a collection with more than 200 items", async () => {
    const tooMany = JSON.stringify(Array.from({ length: 201 }, (_, i) => ({ id: `s${i}` })));
    await expect(
      db!.pool.query(`INSERT INTO public.studio_sticker_collections (owner_id, items) VALUES ($1, $2::jsonb)`, [owner, tooMany]),
    ).rejects.toThrow();
  });

  it("rejects a non-array items value", async () => {
    await expect(
      db!.pool.query(`INSERT INTO public.studio_sticker_collections (owner_id, items) VALUES ($1, '{}'::jsonb)`, [owner]),
    ).rejects.toThrow();
  });

  it("cannot be forged for another owner_id", async () => {
    await expect(
      asUser(db!, outsider, (client) => client.query(`INSERT INTO public.studio_sticker_collections (owner_id, name) VALUES ($1, 'Forged')`, [owner])),
    ).rejects.toThrow();
  });
});
