/**
 * Real local-Postgres regression test for the two new `kebu_code_workspaces`
 * columns (`components`, `instances`) that back section E's reusable
 * components with editable properties.
 *
 * Migration under test: 20261224040000_kebu_code_components.sql, applied
 * here after its real prerequisites — the exact lineage this table has
 * actually gone through: supabase/migrations_archive/legacy/004_create_projects.sql
 * (kebu_code_store_connection's FK target), 20261120051423_kebu_code_workspaces.sql,
 * 20261120052712_kebu_code_store_connection.sql.
 *
 * Required env var: DATABASE_URL (admin postgres:// URL). Self-skips otherwise.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Pool } from "pg";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_code_components_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;
let ownerId: string;

describe.skipIf(SKIP)("kebu_code_workspaces components/instances columns (real Postgres)", () => {
  beforeAll(async () => {
    adminPool = new Pool({ connectionString: ADMIN_URL, max: 2 });
    await adminPool.query(`CREATE DATABASE "${DB_NAME}"`);
    pool = new Pool({ connectionString: disposableDbUrl(ADMIN_URL!), max: 4 });
    const c = await pool.connect();
    try {
      await c.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
      await c.query(`CREATE SCHEMA IF NOT EXISTS auth`);
      await c.query(`
        CREATE TABLE IF NOT EXISTS auth.users (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          email text,
          created_at timestamptz DEFAULT now()
        )
      `);
      await c.query(`
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
        $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$
      `);
      // The exact migration history kebu_code_workspaces actually went through.
      await c.query(sql("supabase/migrations_archive/legacy/004_create_projects.sql"));
      await c.query(sql("supabase/migrations/20261120051423_kebu_code_workspaces.sql"));
      await c.query(sql("supabase/migrations/20261120052712_kebu_code_store_connection.sql"));
      await c.query(sql("supabase/migrations/20261224040000_kebu_code_components.sql"));

      const owner = await c.query(
        `INSERT INTO auth.users (email) VALUES ('kebu-code-components-probe@example.test') RETURNING id`,
      );
      ownerId = owner.rows[0].id as string;
    } finally {
      c.release();
    }
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    const c = await adminPool.connect();
    try {
      await c.query(`DROP DATABASE IF EXISTS "${DB_NAME}" WITH (FORCE)`);
    } finally {
      c.release();
      await adminPool.end();
    }
  });

  it("defaults a newly created workspace to empty component/instance arrays", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const result = await c.query(
        `INSERT INTO kebu_code_workspaces (owner_id, title, files)
         VALUES ($1, 'Probe workspace', '{"index.html":"<html></html>","styles.css":"","app.js":""}'::jsonb)
         RETURNING components, instances`,
        [ownerId],
      );
      expect(result.rows[0].components).toEqual([]);
      expect(result.rows[0].instances).toEqual([]);
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });

  it("accepts a real component library and instance list within the shape/size the app writes", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const components = JSON.stringify([
        { id: "c1", name: "Call to action", html: "<a href=\"{{href}}\">{{label}}</a>", css: ".{{scopeClass}} a { color: red; }", props: [{ key: "href", label: "Link", type: "url", default: "#" }, { key: "label", label: "Label", type: "text", default: "Go" }] },
      ]);
      const instances = JSON.stringify([{ id: "11111111-1111-4111-8111-111111111111", componentId: "c1", values: { href: "https://example.test", label: "Shop now" } }]);
      const result = await c.query(
        `INSERT INTO kebu_code_workspaces (owner_id, title, files, components, instances)
         VALUES ($1, 'Probe with components', '{"index.html":"<html></html>","styles.css":"","app.js":""}'::jsonb, $2::jsonb, $3::jsonb)
         RETURNING components, instances`,
        [ownerId, components, instances],
      );
      expect(result.rows[0].components).toHaveLength(1);
      expect(result.rows[0].instances[0].componentId).toBe("c1");
    } finally {
      await c.query("ROLLBACK");
      c.release();
    }
  });

  it("still rejects a components value that is not a JSON array (constraint is not simply decorative)", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await expect(
        c.query(
          `INSERT INTO kebu_code_workspaces (owner_id, title, files, components)
           VALUES ($1, 'Should fail', '{"index.html":"<html></html>","styles.css":"","app.js":""}'::jsonb, '{"not":"an array"}'::jsonb)`,
          [ownerId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
  });

  it("rejects more than 20 components and more than 60 instances (the app's own limits, enforced again at the database)", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      const tooManyComponents = JSON.stringify(Array.from({ length: 21 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, html: "<span></span>", css: "", props: [] })));
      await expect(
        c.query(
          `INSERT INTO kebu_code_workspaces (owner_id, title, files, components)
           VALUES ($1, 'Too many components', '{"index.html":"<html></html>","styles.css":"","app.js":""}'::jsonb, $2::jsonb)`,
          [ownerId, tooManyComponents],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
    const c2 = await pool.connect();
    try {
      await c2.query("BEGIN");
      const tooManyInstances = JSON.stringify(Array.from({ length: 61 }, (_, i) => ({ id: `i${i}`, componentId: "c1", values: {} })));
      await expect(
        c2.query(
          `INSERT INTO kebu_code_workspaces (owner_id, title, files, instances)
           VALUES ($1, 'Too many instances', '{"index.html":"<html></html>","styles.css":"","app.js":""}'::jsonb, $2::jsonb)`,
          [ownerId, tooManyInstances],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await c2.query("ROLLBACK").catch(() => {});
      c2.release();
    }
  });

  it("leaves zero rows behind (every probe above rolled back)", async () => {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM kebu_code_workspaces WHERE title LIKE 'Probe%' OR title LIKE '%Should fail%' OR title LIKE 'Too many%'`,
    );
    expect(rows[0].n).toBe(0);
  });
});
