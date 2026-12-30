/**
 * Real two-session RLS verification for Creative Review Room's core table
 * (supabase/migrations/20261229010001_studio_creative_review.sql). Same convention as
 * tests/studio/design-comments-collaboration.local.test.ts: applies the real, unmodified
 * upstream migrations this migration's policies call
 * (can_access_studio_design/is_studio_design_owner), then the canonical migration itself, and
 * exercises RLS through real role switches — not mocked.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { setupPublishDatabase } from "../creative-core/publish-db-setup";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const owner = "c0000000-0000-4000-8000-000000000001";
const editorCollaborator = "c0000000-0000-4000-8000-000000000002";
const viewerCollaborator = "c0000000-0000-4000-8000-000000000003";
const stranger = "c0000000-0000-4000-8000-000000000004";
const designId = "d0000000-0000-4000-8000-000000000001";

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await setupPublishDatabase(db);
  await db.exec(readFileSync(resolve("supabase/migrations/20260922011900_studio_design_collaborators.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20260922012000_fix_studio_design_rls_recursion.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261229010001_studio_creative_review.sql"), "utf8"));

  await db.exec(`insert into auth.users(id) values ('${owner}'), ('${editorCollaborator}'), ('${viewerCollaborator}'), ('${stranger}');`);
  await asUser(db, owner, "insert into create_designs(id, owner_id, title, design_type, canvas) values ($1,$2,'Review fixture','social_square','{}'::jsonb)", [designId, owner]);
  await asUser(
    db,
    owner,
    "insert into studio_design_collaborators(design_id, user_id, email, role, status) values ($1,$2,'editor@test.example','editor','active'), ($1,$3,'viewer@test.example','viewer','active')",
    [designId, editorCollaborator, viewerCollaborator],
  );
  return db;
}

async function asUser<T = Record<string, unknown>>(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query<T>(sql, params);
}

describe.skipIf(!root)("Creative Review Room — real RLS (studio_creative_review_items)", () => {
  it("reproduces the pre-fix defect: the table does not exist without this migration", async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
    const bare: Db = new PGlite({ extensions: { pgcrypto } });
    try {
      await setupPublishDatabase(bare);
      await expect(bare.query("select 1 from public.studio_creative_review_items limit 1")).rejects.toThrow(/does not exist/);
    } finally {
      await bare.close();
    }
  });

  it("the owner can create, see, and decide on a review item for their own design", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string }>(
        db,
        owner,
        "insert into studio_creative_review_items(design_id, created_by) values ($1,$2) returning id",
        [designId, owner],
      );
      const itemId = inserted.rows[0]!.id;
      await asUser(db, owner, "update studio_creative_review_items set decision='approved', decided_by=$2, decided_at=now() where id=$1", [itemId, owner]);
      const seen = await asUser<{ decision: string }>(db, owner, "select decision from studio_creative_review_items where id=$1", [itemId]);
      expect(seen.rows[0]?.decision).toBe("approved");
    } finally {
      await db.close();
    }
  });

  it("an active editor collaborator can also create and decide on review items — a shared review workspace, not owner-only", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string }>(
        db,
        editorCollaborator,
        "insert into studio_creative_review_items(design_id, created_by) values ($1,$2) returning id",
        [designId, editorCollaborator],
      );
      const itemId = inserted.rows[0]!.id;
      await asUser(db, editorCollaborator, "update studio_creative_review_items set decision='rejected', decision_note='Too busy', decided_by=$2, decided_at=now() where id=$1", [
        itemId,
        editorCollaborator,
      ]);
      const seen = await asUser<{ decision: string; decision_note: string }>(db, owner, "select decision, decision_note from studio_creative_review_items where id=$1", [itemId]);
      expect(seen.rows[0]).toMatchObject({ decision: "rejected", decision_note: "Too busy" });
      await expect(asUser(db, editorCollaborator,
        "update studio_creative_review_items set created_by=$2 where id=$1", [itemId, owner],
      )).rejects.toMatchObject({ code: "42501" });
      const attribution = await asUser(db, editorCollaborator,
        "update studio_creative_review_items set decision_note='Keep the typography', decided_by=$2 where id=$1 returning decided_by",
        [itemId, owner],
      );
      expect(attribution.rows[0]?.decided_by).toBe(editorCollaborator);
    } finally {
      await db.close();
    }
  });

  it("a viewer-role collaborator can SEE the review queue but cannot create or decide — viewing is not deciding", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string }>(db, owner, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2) returning id", [designId, owner]);
      const itemId = inserted.rows[0]!.id;

      const viewerSees = await asUser<{ id: string }>(db, viewerCollaborator, "select id from studio_creative_review_items where design_id=$1", [designId]);
      expect(viewerSees.rows).toHaveLength(1);

      // Viewer's own INSERT is rejected outright (its own created_by + editor check fails the
      // WITH CHECK clause).
      await expect(
        asUser(db, viewerCollaborator, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2)", [designId, viewerCollaborator]),
      ).rejects.toThrow();

      // Viewer's UPDATE attempt affects zero rows (RLS filters it out of the USING clause,
      // the same real "zero rows, not an exception" behavior proven elsewhere in this repo's
      // RLS suite) — the durable assertion is the row's own state afterward.
      await asUser(db, viewerCollaborator, "update studio_creative_review_items set decision='approved', decided_by=$2, decided_at=now() where id=$1", [itemId, viewerCollaborator]);
      const stillPending = await asUser<{ decision: string }>(db, owner, "select decision from studio_creative_review_items where id=$1", [itemId]);
      expect(stillPending.rows[0]?.decision).toBe("pending");
    } finally {
      await db.close();
    }
  });

  it("a stranger with no access cannot see a single review item, at the RLS layer", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2)", [designId, owner]);
      const strangerSees = await asUser<{ id: string }>(db, stranger, "select id from studio_creative_review_items where design_id=$1", [designId]);
      expect(strangerSees.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("only the design owner can hard-delete a review item — an editor collaborator cannot", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string }>(db, owner, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2) returning id", [designId, owner]);
      const itemId = inserted.rows[0]!.id;
      await asUser(db, editorCollaborator, "delete from studio_creative_review_items where id=$1", [itemId]);
      const stillThere = await asUser<{ id: string }>(db, owner, "select id from studio_creative_review_items where id=$1", [itemId]);
      expect(stillThere.rows).toHaveLength(1);

      await asUser(db, owner, "delete from studio_creative_review_items where id=$1", [itemId]);
      const gone = await asUser<{ id: string }>(db, owner, "select id from studio_creative_review_items where id=$1", [itemId]);
      expect(gone.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("revoking a collaborator's access removes their review-queue visibility immediately", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2)", [designId, owner]);
      const whileActive = await asUser<{ id: string }>(db, editorCollaborator, "select id from studio_creative_review_items where design_id=$1", [designId]);
      expect(whileActive.rows).toHaveLength(1);

      await asUser(db, owner, "update studio_design_collaborators set status='revoked' where design_id=$1 and user_id=$2", [designId, editorCollaborator]);
      const afterRevoke = await asUser<{ id: string }>(db, editorCollaborator, "select id from studio_creative_review_items where design_id=$1", [designId]);
      expect(afterRevoke.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("deleting a design cascades to its review items instead of leaving orphaned rows", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2)", [designId, owner]);
      await db.exec(`delete from create_designs where id='${designId}'`);
      const orphaned = await db.query("select 1 from studio_creative_review_items where design_id=$1", [designId]);
      expect(orphaned.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("nobody can forge another user's created_by on insert, even an active editor collaborator", async () => {
    const db = await openDb();
    try {
      await expect(
        asUser(db, editorCollaborator, "insert into studio_creative_review_items(design_id, created_by) values ($1,$2)", [designId, owner]),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
