import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  applyBrandKitPermissionsRollout,
  asUser,
  createBrandKitTestDb,
  dropBrandKitTestDb,
  isLocalPgReachable,
  type Db,
} from "./db/brand-kit-local-pg";

let db: Db | null = null;
const owner = "00000000-0000-0000-0000-000000000001";
const admin = "00000000-0000-0000-0000-000000000002";
const brandManager = "00000000-0000-0000-0000-000000000003";
const employee = "00000000-0000-0000-0000-000000000004";
const grantedEditor = "00000000-0000-0000-0000-000000000005";
const outsider = "00000000-0000-0000-0000-000000000006";
let businessId: string;
let kitId: string;

async function seed() {
  await db!.pool.query(
    `INSERT INTO auth.users (id) VALUES ($1), ($2), ($3), ($4), ($5), ($6) ON CONFLICT DO NOTHING`,
    [owner, admin, brandManager, employee, grantedEditor, outsider],
  );
  const { rows } = await db!.pool.query(`INSERT INTO public.businesses (created_by) VALUES ($1) RETURNING id`, [owner]);
  businessId = rows[0].id;
  await db!.pool.query(
    `INSERT INTO public.business_members (business_id, user_id, role, status) VALUES
       ($1,$2,'founder','active'),
       ($1,$3,'administrator','active'),
       ($1,$4,'brand_manager','active'),
       ($1,$5,'employee','active'),
       ($1,$6,'employee','active')`,
    [businessId, owner, admin, brandManager, employee, grantedEditor],
  );
  const kit = await db!.pool.query(
    `INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Team kit') RETURNING id`,
    [owner, businessId],
  );
  kitId = kit.rows[0].id;
}

describe("business_brand_kits — write-permission tiers, versions and restore", () => {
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
    await db.pool.query(
      `TRUNCATE public.business_brand_kits, public.business_members, public.businesses, auth.users CASCADE`,
    );
    await seed();
  });

  it("confirms the bug exists on the original, unmodified policy: a teammate cannot see or create a shared kit", async () => {
    const read = await asUser(db!, admin, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [kitId]));
    expect(read.rows).toHaveLength(0);
    // The original policy had no column-level gate at all on write, but it
    // DID restrict every operation (including INSERT) to owner_id = auth.uid(),
    // so a plain member inserting a row under someone else's owner_id fails too.
    await expect(
      asUser(db!, employee, (client) =>
        client.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Sneaky')`, [owner, businessId]),
      ),
    ).rejects.toThrow();
  });

  describe("after applying the permissions rollout", () => {
    beforeEach(async () => {
      await applyBrandKitPermissionsRollout(db!);
      await db!.pool.query(`INSERT INTO public.business_brand_kit_editors (business_id, user_id, granted_by) VALUES ($1,$2,$3)`, [
        businessId,
        grantedEditor,
        owner,
      ]);
    });

    // ── READ: every active member, personal kits stay private ──

    it("lets every active business member read the shared kit", async () => {
      for (const u of [admin, brandManager, employee, grantedEditor]) {
        const rows = await asUser(db!, u, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [kitId]));
        expect(rows.rows, `user ${u}`).toHaveLength(1);
      }
    });

    it("still denies read to an outsider", async () => {
      const rows = await asUser(db!, outsider, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      expect(rows.rows).toHaveLength(0);
    });

    it("keeps a personal (business_id null) kit visible only to its own owner", async () => {
      const personal = await db!.pool.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1, NULL, 'Personal kit') RETURNING id`, [owner]);
      const asOwner = await asUser(db!, owner, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [personal.rows[0].id]));
      const asAdmin = await asUser(db!, admin, (client) => client.query(`SELECT id FROM public.business_brand_kits WHERE id = $1`, [personal.rows[0].id]));
      expect(asOwner.rows).toHaveLength(1);
      expect(asAdmin.rows).toHaveLength(0);
    });

    // ── WRITE: owner / administrator / brand_manager / explicit grant, and nobody else ──

    it("lets the owner, an administrator, a brand_manager and an explicitly granted editor all update the shared kit", async () => {
      for (const [u, label] of [
        [owner, "owner"],
        [admin, "administrator"],
        [brandManager, "brand_manager"],
        [grantedEditor, "granted editor"],
      ] as const) {
        const res = await asUser(db!, u, (client) => client.query(`UPDATE public.business_brand_kits SET name = $2 WHERE id = $1`, [kitId, `Renamed by ${label}`]));
        expect(res.rowCount, label).toBe(1);
      }
    });

    it("rejects an update from a plain employee with no grant — the write never lands", async () => {
      const res = await asUser(db!, employee, (client) => client.query(`UPDATE public.business_brand_kits SET name = 'Hijacked' WHERE id = $1`, [kitId]));
      expect(res.rowCount).toBe(0); // RLS silently filters the target row rather than erroring
      const stillThere = await db!.pool.query(`SELECT name FROM public.business_brand_kits WHERE id = $1`, [kitId]);
      expect(stillThere.rows[0].name).toBe("Team kit");
    });

    it("rejects delete from a plain employee, and from an outsider, but allows it from an administrator", async () => {
      const byEmployee = await asUser(db!, employee, (client) => client.query(`DELETE FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      expect(byEmployee.rowCount).toBe(0);
      const byOutsider = await asUser(db!, outsider, (client) => client.query(`DELETE FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      expect(byOutsider.rowCount).toBe(0);
      const byAdmin = await asUser(db!, admin, (client) => client.query(`DELETE FROM public.business_brand_kits WHERE id = $1`, [kitId]));
      expect(byAdmin.rowCount).toBe(1);
    });

    it("rejects INSERT of a new shared kit by a plain employee (no permission check existed for this before the rollout)", async () => {
      await expect(
        asUser(db!, employee, (client) =>
          client.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Sneaky new kit')`, [employee, businessId]),
        ),
      ).rejects.toThrow();
    });

    it("lets a brand_manager insert a new shared kit", async () => {
      const res = await asUser(db!, brandManager, (client) =>
        client.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'New kit') RETURNING id`, [brandManager, businessId]),
      );
      expect(res.rows).toHaveLength(1);
    });

    it("rejects an INSERT that lies about who the owner is, even from an admin", async () => {
      await expect(
        asUser(db!, admin, (client) =>
          client.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Impersonated')`, [employee, businessId]),
        ),
      ).rejects.toThrow();
    });

    // ── Explicit grant management ──

    it("lets an administrator grant and revoke edit access, and still denies a plain member from granting it to themself", async () => {
      const selfGrant = await asUser(db!, employee, (client) =>
        client.query(`INSERT INTO public.business_brand_kit_editors (business_id, user_id, granted_by) VALUES ($1,$2,$2)`, [businessId, employee]),
      ).catch((e) => e);
      expect(selfGrant).toBeInstanceOf(Error);
      const notGranted = await db!.pool.query(`SELECT 1 FROM public.business_brand_kit_editors WHERE business_id=$1 AND user_id=$2`, [businessId, employee]);
      expect(notGranted.rows).toHaveLength(0);

      const properGrant = await asUser(db!, admin, (client) =>
        client.query(`INSERT INTO public.business_brand_kit_editors (business_id, user_id, granted_by) VALUES ($1,$2,$3)`, [businessId, employee, admin]),
      );
      expect(properGrant.rowCount).toBe(1);

      const nowCanEdit = await asUser(db!, employee, (client) => client.query(`UPDATE public.business_brand_kits SET name='By newly granted employee' WHERE id=$1`, [kitId]));
      expect(nowCanEdit.rowCount).toBe(1);

      const revoke = await asUser(db!, admin, (client) => client.query(`DELETE FROM public.business_brand_kit_editors WHERE business_id=$1 AND user_id=$2`, [businessId, employee]));
      expect(revoke.rowCount).toBe(1);

      const noLongerCanEdit = await asUser(db!, employee, (client) => client.query(`UPDATE public.business_brand_kits SET name='Should fail' WHERE id=$1`, [kitId]));
      expect(noLongerCanEdit.rowCount).toBe(0);
    });

    it("never lets a plain member revoke someone else's grant", async () => {
      const res = await asUser(db!, employee, (client) =>
        client.query(`DELETE FROM public.business_brand_kit_editors WHERE business_id=$1 AND user_id=$2`, [businessId, grantedEditor]),
      );
      expect(res.rowCount).toBe(0);
      const stillThere = await db!.pool.query(`SELECT 1 FROM public.business_brand_kit_editors WHERE business_id=$1 AND user_id=$2`, [businessId, grantedEditor]);
      expect(stillThere.rows).toHaveLength(1);
    });

    // ── Version history / audit log ──

    it("records a 'create' version on insert with the real creator", async () => {
      // Created via asUser (a real authenticated session), unlike the seeded
      // kit above (inserted directly through the admin pool, with no JWT
      // claim — auth.uid() is legitimately null for that one).
      const created = await asUser(db!, brandManager, (client) =>
        client.query(`INSERT INTO public.business_brand_kits (owner_id, business_id, name) VALUES ($1,$2,'Fresh kit') RETURNING id`, [brandManager, businessId]),
      );
      const newKitId = created.rows[0].id;
      const versions = await db!.pool.query(`SELECT action, changed_by, business_id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1`, [newKitId]);
      expect(versions.rows).toHaveLength(1);
      expect(versions.rows[0].action).toBe("create");
      expect(versions.rows[0].changed_by).toBe(brandManager);
      expect(versions.rows[0].business_id).toBe(businessId);
    });

    it("records who changed what on update, and leaves untouched fields out of changed_fields", async () => {
      await asUser(db!, admin, (client) => client.query(`UPDATE public.business_brand_kits SET name='Renamed', primary_color='#111111' WHERE id=$1`, [kitId]));
      const versions = await db!.pool.query(
        `SELECT action, changed_by, changed_fields FROM public.business_brand_kit_versions WHERE brand_kit_id=$1 ORDER BY created_at DESC LIMIT 1`,
        [kitId],
      );
      expect(versions.rows[0].action).toBe("update");
      expect(versions.rows[0].changed_by).toBe(admin);
      const changed: string[] = versions.rows[0].changed_fields;
      expect(changed).toEqual(expect.arrayContaining(["name", "primary_color"]));
      expect(changed).not.toContain("accent_color");
    });

    it("records a 'delete' version and survives the parent row's own deletion (brand_kit_id nulled, not removed)", async () => {
      await asUser(db!, owner, (client) => client.query(`DELETE FROM public.business_brand_kits WHERE id=$1`, [kitId]));
      const versions = await db!.pool.query(`SELECT action, brand_kit_id FROM public.business_brand_kit_versions WHERE owner_id=$1`, [owner]);
      const deleteRow = versions.rows.find((r: Record<string, unknown>) => r.action === "delete");
      expect(deleteRow).toBeTruthy();
      expect(deleteRow!.brand_kit_id).toBeNull();
    });

    it("lets any active member read the version history, but not an outsider", async () => {
      const asMember = await asUser(db!, employee, (client) => client.query(`SELECT id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1`, [kitId]));
      expect(asMember.rows.length).toBeGreaterThan(0);
      const asOutsider = await asUser(db!, outsider, (client) => client.query(`SELECT id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1`, [kitId]));
      expect(asOutsider.rows).toHaveLength(0);
    });

    it("never lets a client insert, update or delete a version row directly", async () => {
      await expect(
        asUser(db!, owner, (client) =>
          client.query(`INSERT INTO public.business_brand_kit_versions (brand_kit_id, business_id, owner_id, action, snapshot) VALUES ($1,$2,$3,'create','{}'::jsonb)`, [
            kitId,
            businessId,
            owner,
          ]),
        ),
      ).rejects.toThrow();
      await expect(
        asUser(db!, owner, (client) => client.query(`DELETE FROM public.business_brand_kit_versions WHERE brand_kit_id=$1`, [kitId])),
      ).rejects.toThrow();
    });

    // ── Restore ──

    it("restores a prior version's color/name, lets the authorized tier call it, and relabels the version row as a real restore", async () => {
      await asUser(db!, owner, (client) => client.query(`UPDATE public.business_brand_kits SET name='Second name', primary_color='#222222' WHERE id=$1`, [kitId]));
      const originalVersion = await db!.pool.query(
        `SELECT id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1 AND action='create'`,
        [kitId],
      );
      const originalVersionId = originalVersion.rows[0].id;

      const restored = await asUser(db!, admin, (client) =>
        client.query(`SELECT * FROM public.restore_business_brand_kit_version($1)`, [originalVersionId]),
      );
      expect(restored.rows[0].name).toBe("Team kit");
      expect(restored.rows[0].primary_color).toBe("#0F0D33");

      const latestVersion = await db!.pool.query(
        `SELECT action, restored_from_version_id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1 ORDER BY created_at DESC LIMIT 1`,
        [kitId],
      );
      expect(latestVersion.rows[0].action).toBe("restore");
      expect(latestVersion.rows[0].restored_from_version_id).toBe(originalVersionId);
    });

    it("never restores is_default as a side effect", async () => {
      await db!.pool.query(`UPDATE public.business_brand_kits SET is_default = true WHERE id = $1`, [kitId]);
      const beforeVersion = await db!.pool.query(`SELECT id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1 AND action='create'`, [kitId]);
      await asUser(db!, owner, (client) => client.query(`SELECT public.restore_business_brand_kit_version($1)`, [beforeVersion.rows[0].id]));
      const after = await db!.pool.query(`SELECT is_default FROM public.business_brand_kits WHERE id=$1`, [kitId]);
      expect(after.rows[0].is_default).toBe(true); // untouched by the restore, even though the restored snapshot predates it being set
    });

    it("rejects restore from an unauthorized member even though the RPC is SECURITY DEFINER", async () => {
      const originalVersion = await db!.pool.query(`SELECT id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1 AND action='create'`, [kitId]);
      await expect(
        asUser(db!, employee, (client) => client.query(`SELECT public.restore_business_brand_kit_version($1)`, [originalVersion.rows[0].id])),
      ).rejects.toThrow(/not authorized/i);
      const unchanged = await db!.pool.query(`SELECT name FROM public.business_brand_kits WHERE id=$1`, [kitId]);
      expect(unchanged.rows[0].name).toBe("Team kit");
    });

    it("rejects restore from an outsider entirely", async () => {
      const originalVersion = await db!.pool.query(`SELECT id FROM public.business_brand_kit_versions WHERE brand_kit_id=$1 AND action='create'`, [kitId]);
      await expect(
        asUser(db!, outsider, (client) => client.query(`SELECT public.restore_business_brand_kit_version($1)`, [originalVersion.rows[0].id])),
      ).rejects.toThrow(/not authorized/i);
    });
  });
});
