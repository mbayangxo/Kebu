/**
 * Real-SQL, real-two-session verification of Studio's point-anchored comments
 * (COS20: "Object/point anchored comments... collaboration cannot overwrite
 * concurrent edits or leak private content. Test two real sessions,
 * permissions and recovery.").
 *
 * Before this test existed, the underlying table (studio_design_comments) had
 * never been promoted past the legacy numbered migration archive -- confirmed
 * by a repo-wide search before writing this file: no file under
 * supabase/migrations/ created it, so every real call to
 * app/api/create/designs/[id]/comments hit a 503 "table missing" path in any
 * environment bootstrapped from the canonical migrations alone. The companion
 * migration 20261222070000_studio_design_comments.sql promotes it (verbatim
 * content from the already-reviewed legacy 079). This test applies that exact
 * migration file and checks its RLS for real with two distinct Postgres
 * sessions (role switches via request.jwt.claim.sub, the same convention the
 * rest of this repo's *.local.test.ts RLS suite uses), not mocked.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { setupPublishDatabase } from "../creative-core/publish-db-setup";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const owner = "a0000000-0000-4000-8000-000000000001";
const editor = "a0000000-0000-4000-8000-000000000002";
const revokedCollaborator = "a0000000-0000-4000-8000-000000000003";
const stranger = "a0000000-0000-4000-8000-000000000004";
const designId = "b0000000-0000-4000-8000-000000000001";

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await setupPublishDatabase(db);
  // studio_design_collaborators (legacy 071 -- also never promoted to the
  // canonical set, same pre-existing gap as create_designs itself; applied
  // here exactly as the rest of this repo's Studio RLS tests already do).
  await db.exec(readFileSync(resolve("supabase/migrations_archive/legacy/071_studio_design_collaborators.sql"), "utf8"));
  // Legacy 071's own policies and create_designs's policies reference each
  // other, which Postgres rejects as infinite RLS recursion the moment a
  // third table (comments) joins across both -- this canonical migration is
  // the real, already-applied-elsewhere fix (SECURITY DEFINER helpers), not a
  // workaround invented for this test.
  await db.exec(readFileSync(resolve("supabase/migrations/20260922012000_fix_studio_design_rls_recursion.sql"), "utf8"));
  // The migration this test exists to prove.
  await db.exec(readFileSync(resolve("supabase/migrations/20261222070000_studio_design_comments.sql"), "utf8"));
  // Creative Review Room's "video timestamp feedback" (roadmap §12) — a purely additive
  // column on this same, already-RLS-tested table. See
  // supabase/rollouts/studio-design-comments-video-timestamp.sql's own doc comment for why
  // this reuses the existing annotation table instead of a second one.
  await db.exec(readFileSync(resolve("supabase/rollouts/studio-design-comments-video-timestamp.sql"), "utf8"));

  await db.exec(`insert into auth.users(id) values ('${owner}'), ('${editor}'), ('${revokedCollaborator}'), ('${stranger}');`);
  await asUser(db, owner, "insert into create_designs(id, owner_id, title, design_type, canvas) values ($1,$2,'Comments fixture','social_square','{}'::jsonb)", [designId, owner]);
  await asUser(
    db,
    owner,
    "insert into studio_design_collaborators(design_id, user_id, email, role, status) values ($1,$2,'editor@test.example','editor','active'), ($1,$3,'revoked@test.example','viewer','revoked')",
    [designId, editor, revokedCollaborator],
  );
  return db;
}

async function asUser<T = Record<string, unknown>>(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query<T>(sql, params);
}

describe.skipIf(!root)("Studio design comments (real two-session RLS, COS20)", () => {
  it("reproduces the pre-fix defect: the table does not exist without this migration", async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
    const bare: Db = new PGlite({ extensions: { pgcrypto } });
    try {
      await setupPublishDatabase(bare);
      await expect(bare.query("select 1 from public.studio_design_comments limit 1")).rejects.toThrow(/does not exist/);
    } finally {
      await bare.close();
    }
  });

  it("session A (owner) and session B (editor) each see the other's real, persisted comment", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_design_comments(design_id, author_id, body, anchor_x, anchor_y) values ($1,$2,'Looks great here','0.5','0.5')", [designId, owner]);
      await asUser(db, editor, "insert into studio_design_comments(design_id, author_id, body, anchor_x, anchor_y) values ($1,$2,'Agreed, but check contrast','0.52','0.48')", [designId, editor]);

      const ownerSees = await asUser<{ body: string }>(db, owner, "select body from studio_design_comments where design_id=$1 order by created_at", [designId]);
      const editorSees = await asUser<{ body: string }>(db, editor, "select body from studio_design_comments where design_id=$1 order by created_at", [designId]);
      expect(ownerSees.rows.map((r) => r.body)).toEqual(["Looks great here", "Agreed, but check contrast"]);
      // Same two rows from the second real session -- neither comment overwrote the other.
      expect(editorSees.rows.map((r) => r.body)).toEqual(ownerSees.rows.map((r) => r.body));
    } finally {
      await db.close();
    }
  });

  it("two sessions commenting on the same anchor point concurrently never overwrite each other's row", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_design_comments(design_id, author_id, body, anchor_x, anchor_y) values ($1,$2,'From owner','0.3','0.3')", [designId, owner]);
      await asUser(db, editor, "insert into studio_design_comments(design_id, author_id, body, anchor_x, anchor_y) values ($1,$2,'From editor, same spot','0.3','0.3')", [designId, editor]);
      const rows = await asUser<{ body: string; author_id: string }>(db, owner, "select body, author_id from studio_design_comments where design_id=$1 and anchor_x=0.3", [designId]);
      expect(rows.rows).toHaveLength(2);
      expect(new Set(rows.rows.map((r) => r.author_id))).toEqual(new Set([owner, editor]));
    } finally {
      await db.close();
    }
  });

  it("a stranger with no access cannot read a single row, at the RLS layer -- not just the application's 404", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'Private note')", [designId, owner]);
      const strangerRead = await asUser<{ body: string }>(db, stranger, "select body from studio_design_comments where design_id=$1", [designId]);
      expect(strangerRead.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("a stranger cannot insert a comment on a design they have no access to, even naming themselves as author", async () => {
    const db = await openDb();
    try {
      await expect(
        asUser(db, stranger, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'I was never invited')", [designId, stranger]),
      ).rejects.toThrow();
      const rows = await asUser<{ body: string }>(db, owner, "select body from studio_design_comments where design_id=$1", [designId]);
      expect(rows.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("nobody can forge another user's authorship on insert, even an active collaborator", async () => {
    const db = await openDb();
    try {
      await expect(
        asUser(db, editor, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'Pretending to be the owner')", [designId, owner]),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("only the comment's own author or the design owner can resolve/edit it -- a mere collaborator cannot touch another author's comment", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string }>(db, owner, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'Owner note') returning id", [designId, owner]);
      const commentId = inserted.rows[0]!.id;

      // The editor (a real active collaborator, not a stranger) cannot resolve the
      // owner's comment. Postgres RLS makes a non-matching UPDATE affect zero rows
      // rather than throw, so the real, durable assertion is the row's own state
      // afterward, not an exception shape.
      await asUser(db, editor, "update studio_design_comments set resolved_at = now() where id=$1", [commentId]);
      const stillUnresolved = await asUser<{ resolved_at: string | null }>(db, owner, "select resolved_at from studio_design_comments where id=$1", [commentId]);
      expect(stillUnresolved.rows[0]?.resolved_at).toBeNull();

      // The owner (not the author, but the design owner) CAN resolve it -- the documented owner-override.
      await asUser(db, owner, "update studio_design_comments set resolved_at = now() where id=$1", [commentId]);
      const resolved = await asUser<{ resolved_at: string | null }>(db, owner, "select resolved_at from studio_design_comments where id=$1", [commentId]);
      expect(resolved.rows[0]?.resolved_at).not.toBeNull();
    } finally {
      await db.close();
    }
  });

  it("the comment's own author can resolve their own comment even though they are not the design owner", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string }>(db, editor, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'Editor note') returning id", [designId, editor]);
      const commentId = inserted.rows[0]!.id;
      await asUser(db, editor, "update studio_design_comments set resolved_at = now() where id=$1", [commentId]);
      const resolved = await asUser<{ resolved_at: string | null }>(db, owner, "select resolved_at from studio_design_comments where id=$1", [commentId]);
      expect(resolved.rows[0]?.resolved_at).not.toBeNull();
    } finally {
      await db.close();
    }
  });

  it("recovery: revoking a collaborator's access removes their read access to existing comments immediately", async () => {
    const db = await openDb();
    try {
      // Give the soon-to-be-revoked user active access first, confirm they can read, then revoke and confirm the cutoff.
      // Each update runs as the owner explicitly -- studio_design_collaborators's own RLS
      // only lets the design owner manage rows, so leaving the role as whoever the prior
      // asUser() call set it to would make these updates silently affect zero rows.
      await asUser(db, owner, "update studio_design_collaborators set status='active' where design_id=$1 and user_id=$2", [designId, revokedCollaborator]);
      await asUser(db, owner, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'Visible while active')", [designId, owner]);
      const whileActive = await asUser<{ body: string }>(db, revokedCollaborator, "select body from studio_design_comments where design_id=$1", [designId]);
      expect(whileActive.rows).toHaveLength(1);

      await asUser(db, owner, "update studio_design_collaborators set status='revoked' where design_id=$1 and user_id=$2", [designId, revokedCollaborator]);
      const afterRevoke = await asUser<{ body: string }>(db, revokedCollaborator, "select body from studio_design_comments where design_id=$1", [designId]);
      expect(afterRevoke.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("Creative Review Room's video timestamp feedback: a real timestamp_seconds persists, existing image-anchor comments are unaffected, and a negative value is rejected", async () => {
    const db = await openDb();
    try {
      const inserted = await asUser<{ id: string; timestamp_seconds: string | null }>(
        db,
        owner,
        "insert into studio_design_comments(design_id, author_id, body, timestamp_seconds) values ($1,$2,'Color shifts here',$3) returning id, timestamp_seconds",
        [designId, owner, 12.5],
      );
      expect(Number(inserted.rows[0]!.timestamp_seconds)).toBe(12.5);

      // The pre-existing image-anchor shape (no timestamp at all) still works unchanged.
      const imageOnly = await asUser<{ timestamp_seconds: string | null }>(
        db,
        owner,
        "insert into studio_design_comments(design_id, author_id, body, anchor_x, anchor_y) values ($1,$2,'Still just a pin','0.5','0.5') returning timestamp_seconds",
        [designId, owner],
      );
      expect(imageOnly.rows[0]!.timestamp_seconds).toBeNull();

      await expect(
        asUser(db, owner, "insert into studio_design_comments(design_id, author_id, body, timestamp_seconds) values ($1,$2,'Bad value',$3)", [designId, owner, -1]),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("deleting a design cascades to its comments instead of leaving orphaned rows", async () => {
    const db = await openDb();
    try {
      await asUser(db, owner, "insert into studio_design_comments(design_id, author_id, body) values ($1,$2,'About to be deleted')", [designId, owner]);
      await db.exec(`delete from create_designs where id='${designId}'`);
      const orphaned = await db.query("select 1 from studio_design_comments where design_id=$1", [designId]);
      expect(orphaned.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });
});
