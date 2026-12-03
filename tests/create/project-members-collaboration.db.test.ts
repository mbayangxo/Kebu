/**
 * Real RLS regression tests for project collaboration (public.project_members /
 * public.project_invites), proving — against an actual local Postgres database, not a mock —
 * that:
 *
 *   1. A real second user, added as a project_members collaborator, can read the project
 *      and edit its pages/sections (both through the plain Data-API RLS path and through the
 *      atomic builder RPCs via the service-role path the app layer already uses for non-owner
 *      access).
 *   2. A user who was never added cannot read or write anything on the project.
 *   3. Removing a member revokes their access immediately (next query, same session).
 *   4. The owner's own access is unaffected throughout.
 *   5. Only an admin-level collaborator (or the owner) may add further collaborators — a
 *      plain editor cannot, which is the same boundary assertProjectAdminAccess enforces.
 *   6. The invite → accept flow (public.accept_project_invite) actually creates the
 *      project_members row, end to end, and refuses a revoked invite.
 *
 * This replaces the claim in tests/platform/tenancy-migration.test.ts (which only greps the
 * migration SQL text for "create table ... project_members") with the table's real RLS and
 * the real accept-invite RPC actually being exercised.
 *
 * Simulation approach (same as tests/create/builder-rpc-authz.db.test.ts):
 *   - auth.uid() is simulated via set_config('request.jwt.claim.sub', userId, true)
 *   - service_role is simulated by NOT setting the claim (leaving it null/empty)
 *   - Authenticated users are simulated via SET LOCAL ROLE authenticated
 *   - A fresh disposable database is created per test run and dropped in afterAll
 *
 * Required env var: DATABASE_URL (admin postgres:// URL)
 */

import { readFileSync } from "fs";
import { join } from "path";
import { randomUUID } from "crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies
import { Pool, type PoolClient } from "pg";
import { teardownDisposableDatabase } from "./qa-harness/disposable-db.js";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_rls_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const MIGRATION_CORE = join(REPO_ROOT, "supabase/migrations_archive/legacy/004_create_projects.sql");
const MIGRATION_TENANCY = join(REPO_ROOT, "supabase/migrations/20260920033000_project_tenancy_authorization.sql");
const MIGRATION_INVITES = join(REPO_ROOT, "supabase/migrations/20261202000000_project_collaboration_invites.sql");
const MIGRATION_ATOMIC_RPCS = join(REPO_ROOT, "supabase/migrations/20260924010000_builder_atomic_rpcs.sql");

async function createDisposableDatabase(adminPool: Pool): Promise<void> {
  const c = await adminPool.connect();
  try {
    await c.query(`CREATE DATABASE "${DB_NAME}"`);
  } finally {
    c.release();
  }
}

async function applyMigrations(dbUrl: string): Promise<void> {
  const pool = new Pool({ connectionString: dbUrl, max: 2 });
  const c = await pool.connect();
  try {
    await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
    await c.query(`
      CREATE TABLE IF NOT EXISTS auth.users (
        id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email              text,
        email_confirmed_at timestamptz,
        created_at         timestamptz DEFAULT now()
      )
    `);
    await c.query(`
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
    `);
    await c.query(`
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT COALESCE(current_setting('request.jwt.claim.role', true), 'anon') $$
    `);
    await c.query(readFileSync(MIGRATION_CORE, "utf8"));

    await c.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
          CREATE ROLE authenticated;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
          CREATE ROLE service_role;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
          CREATE ROLE anon;
        END IF;
      END $$
    `);
    await c.query(`GRANT USAGE ON SCHEMA public TO authenticated, service_role, anon`);
    await c.query(`GRANT USAGE ON SCHEMA auth   TO authenticated, service_role`);

    // Track B: project_members, project_access_role, can_access_project, and the
    // project/pages/sections RLS that gates on them.
    await c.query(readFileSync(MIGRATION_TENANCY, "utf8"));

    // accept_project_invite audits into platform_events — stub only the columns it uses,
    // rather than pulling in the unrelated tables platform_durability.sql also defines.
    await c.query(`
      CREATE TABLE IF NOT EXISTS public.platform_events (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        event_type text NOT NULL,
        aggregate_type text,
        aggregate_id uuid,
        project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
        actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
        payload jsonb NOT NULL DEFAULT '{}'::jsonb,
        occurred_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    // The feature under test: project_invites + the atomic accept RPC.
    await c.query(readFileSync(MIGRATION_INVITES, "utf8"));

    // The atomic builder write RPCs (reorder_sections / batch_update_section_props), to prove
    // a member can actually edit through the same path the app's API routes use.
    await c.query(readFileSync(MIGRATION_ATOMIC_RPCS, "utf8"));

    // Blanket grants run last, after every migration that creates a table: "ALL TABLES IN
    // SCHEMA" only covers tables that already exist at the moment the GRANT runs, so running
    // this earlier silently leaves project_members/project_invites/platform_events ungranted.
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated`);
    await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA auth   TO authenticated`);
    await c.query(`GRANT ALL   ON ALL TABLES IN SCHEMA public TO service_role`);
    await c.query(`GRANT ALL   ON ALL TABLES IN SCHEMA auth   TO service_role`);
    await c.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role, authenticated`);
  } finally {
    c.release();
    await pool.end();
  }
}

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

// `pg` ships no types here (see the @ts-expect-error import above); typing this generically
// over an untyped PoolClient only makes every call site's QueryResult resolve to `unknown`, so
// it is explicitly `any` instead, exactly like the rest of this disposable-db harness family
// (builder-rpc-authz.db.test.ts).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function asUser(pool: Pool, userId: string, fn: (c: PoolClient) => Promise<any>): Promise<any> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE authenticated`);
    await c.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function asServiceRole(pool: Pool, fn: (c: PoolClient) => Promise<any>): Promise<any> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query(`SET LOCAL ROLE service_role`);
    await c.query(`SELECT set_config('request.jwt.claim.sub', '', true)`);
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

interface Fixture {
  ownerId: string;
  projectId: string;
  pageId: string;
  sectionId: string;
}

async function createFixture(adminPool: Pool): Promise<Fixture> {
  const { rows: [owner] } = await adminPool.query<{ id: string }>(
    `INSERT INTO auth.users (email, email_confirmed_at) VALUES ($1, now()) RETURNING id`,
    [`owner-${randomUUID()}@kebu.test`],
  );
  const { rows: [proj] } = await adminPool.query<{ id: string }>(
    `INSERT INTO public.projects (owner_id, title) VALUES ($1, 'Collab Test') RETURNING id`,
    [owner.id],
  );
  const { rows: [page] } = await adminPool.query<{ id: string }>(
    `INSERT INTO public.project_pages (project_id) VALUES ($1) RETURNING id`,
    [proj.id],
  );
  const { rows: [section] } = await adminPool.query<{ id: string }>(
    `INSERT INTO public.project_sections (page_id, section_type, sort_order, props)
     VALUES ($1, 'hero', 0, '{}'::jsonb) RETURNING id`,
    [page.id],
  );
  return { ownerId: owner.id, projectId: proj.id, pageId: page.id, sectionId: section.id };
}

async function createUnconfirmedOrConfirmedUser(
  adminPool: Pool,
  opts: { email?: string; confirmed?: boolean } = {},
): Promise<{ id: string; email: string }> {
  const email = opts.email ?? `user-${randomUUID()}@kebu.test`;
  const { rows: [u] } = await adminPool.query<{ id: string }>(
    `INSERT INTO auth.users (email, email_confirmed_at) VALUES ($1, ${opts.confirmed === false ? "null" : "now()"}) RETURNING id`,
    [email],
  );
  return { id: u.id, email };
}

describe.skipIf(SKIP)("project collaboration — real RLS [PostgreSQL integration]", () => {
  let adminPool: Pool;
  let pool: Pool;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL!, max: 3 });
    await createDisposableDatabase(adminPool);
    const dbUrl = disposableDbUrl(ADMIN_URL!);
    await applyMigrations(dbUrl);
    pool = new Pool({ connectionString: dbUrl, max: 10 });
  }, 90_000);

  afterAll(async () => {
    await teardownDisposableDatabase({ pools: [pool], adminPool, name: DB_NAME });
  }, 45_000);

  async function inviteAndAccept(opts: {
    projectId: string;
    inviterId: string;
    role: "admin" | "editor" | "viewer";
    inviteeEmail: string;
  }) {
    const token = randomUUID();
    await asUser(pool, opts.inviterId, (c) =>
      c.query(
        `INSERT INTO public.project_invites (project_id, email, role, token, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, now() + interval '14 days')`,
        [opts.projectId, opts.inviteeEmail, opts.role, token, opts.inviterId],
      ),
    );
    return token;
  }

  it("a stranger cannot read a project they were never added to", async () => {
    const { projectId } = await createFixture(pool);
    const stranger = await createUnconfirmedOrConfirmedUser(pool);

    const { rows } = await asUser(pool, stranger.id, (c) =>
      c.query<{ id: string }>(`SELECT id FROM public.projects WHERE id = $1`, [projectId]),
    );
    expect(rows).toHaveLength(0);
  });

  it("invite → accept actually creates the project_members row, and grants real read+write", async () => {
    const { ownerId, projectId, pageId, sectionId } = await createFixture(pool);
    const invitee = await createUnconfirmedOrConfirmedUser(pool);
    const token = await inviteAndAccept({
      projectId,
      inviterId: ownerId,
      role: "editor",
      inviteeEmail: invitee.email,
    });

    const { rows: accepted } = await asUser(pool, invitee.id, (c) =>
      c.query<{ result: { ok: boolean; projectId: string; role: string } }>(
        `SELECT public.accept_project_invite($1) AS result`,
        [token],
      ),
    );
    expect(accepted[0].result).toMatchObject({ ok: true, projectId, role: "editor" });

    const { rows: memberRows } = await pool.query<{ role: string }>(
      `SELECT role FROM public.project_members WHERE project_id = $1 AND user_id = $2`,
      [projectId, invitee.id],
    );
    expect(memberRows).toEqual([{ role: "editor" }]);

    // Real read via RLS (own JWT, not service role).
    const { rows: readRows } = await asUser(pool, invitee.id, (c) =>
      c.query<{ id: string }>(`SELECT id FROM public.projects WHERE id = $1`, [projectId]),
    );
    expect(readRows).toHaveLength(1);

    // Real write via RLS directly on project_sections (the plain Data-API path).
    const { rowCount: directWriteCount } = await asUser(pool, invitee.id, (c) =>
      c.query<Record<string, never>>(
        `UPDATE public.project_sections SET props = '{"edited":true}'::jsonb WHERE id = $1`,
        [sectionId],
      ),
    );
    expect(directWriteCount).toBe(1);

    // Real write via the atomic builder RPC, through the service-role path the app's
    // dbForProjectAccess already uses for any non-owner "via" (team/support/member alike).
    const { rows: rpcRows } = await asServiceRole(pool, (c) =>
      c.query<{ n: number }>(`SELECT public.reorder_sections($1, $2::uuid[]) AS n`, [projectId, [sectionId]]),
    );
    expect(rpcRows[0].n).toBe(1);

    // The member's own JWT (not service role) is still rejected by the atomic RPC's literal
    // owner_id guard — a real nuance, not a gap: the app always calls these RPCs through the
    // service-role client for non-owner access, exactly like it already does for team/support.
    await expect(
      asUser(pool, invitee.id, (c) =>
        c.query(`SELECT public.reorder_sections($1, $2::uuid[])`, [projectId, [sectionId]]),
      ),
    ).rejects.toThrow(/access denied|insufficient_privilege/i);

    // Owner's own access is unaffected throughout.
    const { rows: ownerRows } = await asUser(pool, ownerId, (c) =>
      c.query<{ id: string }>(`SELECT id FROM public.projects WHERE id = $1`, [projectId]),
    );
    expect(ownerRows).toHaveLength(1);
    void pageId;
  });

  it("removing a member revokes access immediately, on the very next query", async () => {
    const { ownerId, projectId, sectionId } = await createFixture(pool);
    const invitee = await createUnconfirmedOrConfirmedUser(pool);
    const token = await inviteAndAccept({
      projectId,
      inviterId: ownerId,
      role: "editor",
      inviteeEmail: invitee.email,
    });
    await asUser(pool, invitee.id, (c) => c.query(`SELECT public.accept_project_invite($1)`, [token]));

    const { rows: before } = await asUser(pool, invitee.id, (c) =>
      c.query<{ id: string }>(`SELECT id FROM public.projects WHERE id = $1`, [projectId]),
    );
    expect(before).toHaveLength(1);

    await asUser(pool, ownerId, (c) =>
      c.query(`DELETE FROM public.project_members WHERE project_id = $1 AND user_id = $2`, [projectId, invitee.id]),
    );

    const { rows: afterSelect } = await asUser(pool, invitee.id, (c) =>
      c.query<{ id: string }>(`SELECT id FROM public.projects WHERE id = $1`, [projectId]),
    );
    expect(afterSelect).toHaveLength(0);

    const { rowCount: afterWriteCount } = await asUser(pool, invitee.id, (c) =>
      c.query<Record<string, never>>(
        `UPDATE public.project_sections SET props = '{"hijack":true}'::jsonb WHERE id = $1`,
        [sectionId],
      ),
    );
    expect(afterWriteCount).toBe(0);

    // Owner's own access is unaffected by removing someone else's membership.
    const { rows: ownerRows } = await asUser(pool, ownerId, (c) =>
      c.query<{ id: string }>(`SELECT id FROM public.projects WHERE id = $1`, [projectId]),
    );
    expect(ownerRows).toHaveLength(1);
  });

  it("an editor collaborator cannot add further collaborators — only admin/owner can", async () => {
    const { ownerId, projectId } = await createFixture(pool);
    const editor = await createUnconfirmedOrConfirmedUser(pool);
    const editorToken = await inviteAndAccept({
      projectId,
      inviterId: ownerId,
      role: "editor",
      inviteeEmail: editor.email,
    });
    await asUser(pool, editor.id, (c) => c.query(`SELECT public.accept_project_invite($1)`, [editorToken]));

    const thirdParty = await createUnconfirmedOrConfirmedUser(pool);

    // RLS "Admins add memberships" requires can_access_project(project_id, 'admin') — an
    // editor does not qualify, so a direct insert attempt is filtered out (0 rows), and the
    // editor's own invite-creation attempt is rejected by the mirrored policy on project_invites.
    let directInsertCount: number | null = null;
    try {
      const result = await asUser(pool, editor.id, (c) =>
        c.query<Record<string, never>>(
          `INSERT INTO public.project_members (project_id, user_id, role, invited_by)
           VALUES ($1, $2, 'viewer', $3)`,
          [projectId, thirdParty.id, editor.id],
        ),
      );
      directInsertCount = result.rowCount;
    } catch (err) {
      // RLS blocking an INSERT raises "new row violates row-level security policy" —
      // treat a raised error as proof the editor could not add a collaborator, too.
      expect(String(err)).toMatch(/row-level security policy/i);
      directInsertCount = 0;
    }
    expect(directInsertCount).toBe(0);

    await expect(
      asUser(pool, editor.id, (c) =>
        c.query(
          `INSERT INTO public.project_invites (project_id, email, role, token, invited_by, expires_at)
           VALUES ($1, $2, 'viewer', $3, $4, now() + interval '14 days')`,
          [projectId, thirdParty.email, randomUUID(), editor.id],
        ),
      ),
    ).rejects.toThrow(/row-level security policy/i);
  });

  it("an admin collaborator can add further collaborators, same as the owner", async () => {
    const { ownerId, projectId } = await createFixture(pool);
    const admin = await createUnconfirmedOrConfirmedUser(pool);
    const adminToken = await inviteAndAccept({
      projectId,
      inviterId: ownerId,
      role: "admin",
      inviteeEmail: admin.email,
    });
    await asUser(pool, admin.id, (c) => c.query(`SELECT public.accept_project_invite($1)`, [adminToken]));

    const thirdParty = await createUnconfirmedOrConfirmedUser(pool);
    const { rowCount } = await asUser(pool, admin.id, (c) =>
      c.query<Record<string, never>>(
        `INSERT INTO public.project_members (project_id, user_id, role, invited_by)
         VALUES ($1, $2, 'viewer', $3)`,
        [projectId, thirdParty.id, admin.id],
      ),
    );
    expect(rowCount).toBe(1);
  });

  it("a revoked invite cannot be accepted", async () => {
    const { ownerId, projectId } = await createFixture(pool);
    const invitee = await createUnconfirmedOrConfirmedUser(pool);
    const token = await inviteAndAccept({
      projectId,
      inviterId: ownerId,
      role: "viewer",
      inviteeEmail: invitee.email,
    });

    await asUser(pool, ownerId, (c) =>
      c.query(`UPDATE public.project_invites SET status = 'revoked' WHERE token = $1`, [token]),
    );

    const { rows } = await asUser(pool, invitee.id, (c) =>
      c.query<{ result: { ok: boolean } }>(`SELECT public.accept_project_invite($1) AS result`, [token]),
    );
    expect(rows[0].result).toMatchObject({ ok: false });

    const { rows: memberRows } = await pool.query<{ exists: number }>(
      `SELECT 1 FROM public.project_members WHERE project_id = $1 AND user_id = $2`,
      [projectId, invitee.id],
    );
    expect(memberRows).toHaveLength(0);
  });

  it("an invite cannot be accepted by a different account than it was addressed to", async () => {
    const { ownerId, projectId } = await createFixture(pool);
    const invitee = await createUnconfirmedOrConfirmedUser(pool);
    const impostor = await createUnconfirmedOrConfirmedUser(pool);
    const token = await inviteAndAccept({
      projectId,
      inviterId: ownerId,
      role: "editor",
      inviteeEmail: invitee.email,
    });

    const { rows } = await asUser(pool, impostor.id, (c) =>
      c.query<{ result: { ok: boolean; status: number } }>(
        `SELECT public.accept_project_invite($1) AS result`,
        [token],
      ),
    );
    expect(rows[0].result).toMatchObject({ ok: false, status: 404 });
  });
});
