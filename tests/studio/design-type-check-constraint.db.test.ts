/**
 * Real local-Postgres regression test for `create_designs_design_type_check`.
 *
 * Root cause found during the AI-native Builder/Studio completion pass:
 * `STUDIO_DESIGN_TYPES` (lib/studio/canvas-document.ts) lists 30 design
 * types, and Studio's own "Formats" picker (STUDIO_CREATE_PRESETS,
 * app/studio/new/page.tsx) already offers all 30 to real users as
 * "Open canvas" buttons — but `create_designs_design_type_check` was last
 * widened on 2026-09-20 (20260920114000_studio_design_type_alignment.sql) to
 * only 9 of them. Confirmed directly against a running local Postgres
 * (`\d+ create_designs`) before writing the fix: every other type —
 * pitch_deck_slide, proposal, resume, invoice, digital_planner, menu,
 * tiktok_video_cover, linkedin_post, linkedin_banner, pinterest_pin,
 * twitter_post, youtube_thumbnail, youtube_banner, spotify_banner,
 * album_cover, book_cover, invitation, newsletter, certificate_landscape,
 * email_header, postcard, lesson_plan — failed with Postgres 23514, which
 * app/api/create/designs/route.ts maps to "This design format is not
 * enabled in Studio yet.". tests/studio/create-presets.test.ts never caught
 * this because it only builds the in-memory canvas (blankCanvasForPreset)
 * and never exercises the real insert. This test exercises the real insert,
 * for every current STUDIO_DESIGN_TYPES value, against the real
 * constraint — so the next time a design type is added to the TS enum
 * without widening the SQL constraint, this test (not just a reader
 * tracing both files by hand) fails.
 *
 * Migrations under test: 20261223120000_studio_design_type_check_expansion.sql
 * and 20261224020000_studio_moodboard_design_type.sql (applied here after
 * their real prerequisites: 004_create_projects.sql,
 * 20260919101806_kebu_id_draft_business.sql,
 * 20260919101808_site_products_and_create_designs.sql,
 * 20260920114000_studio_design_type_alignment.sql — the exact migration
 * history this table actually went through).
 *
 * Required env var: DATABASE_URL (admin postgres:// URL). Self-skips otherwise.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
// @ts-expect-error — @types/pg not in devDependencies; pg itself is present
import { Pool } from "pg";
import { STUDIO_DESIGN_TYPES } from "@/lib/studio/canvas-document";

const ADMIN_URL = process.env.DATABASE_URL;
const SKIP = !ADMIN_URL;

const DB_NAME = `_kebtest_design_type_check_${Math.random().toString(36).slice(2, 10)}`;
const REPO_ROOT = join(__dirname, "../..");
const sql = (p: string) => readFileSync(join(REPO_ROOT, p), "utf8");

function disposableDbUrl(adminUrl: string): string {
  return adminUrl.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`);
}

let adminPool: Pool;
let pool: Pool;
let ownerId: string;

describe.skipIf(SKIP)("create_designs_design_type_check (real Postgres)", () => {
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
      // The exact migration history create_designs actually went through.
      await c.query(sql("supabase/migrations_archive/legacy/004_create_projects.sql"));
      await c.query(sql("supabase/migrations/20260919101806_kebu_id_draft_business.sql"));
      await c.query(sql("supabase/migrations/20260919101808_site_products_and_create_designs.sql"));
      await c.query(sql("supabase/migrations/20260920114000_studio_design_type_alignment.sql"));
      await c.query(sql("supabase/migrations/20261223120000_studio_design_type_check_expansion.sql"));
      await c.query(sql("supabase/migrations/20261224020000_studio_moodboard_design_type.sql"));
      await c.query(sql("supabase/migrations/20261224030000_studio_magazine_design_type.sql"));
      await c.query(sql("supabase/migrations/20261224110000_studio_design_type_full_alignment.sql"));

      const owner = await c.query(
        `INSERT INTO auth.users (email) VALUES ('design-type-probe@example.test') RETURNING id`,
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

  it("accepts every current STUDIO_DESIGN_TYPES value", async () => {
    expect(STUDIO_DESIGN_TYPES.length).toBeGreaterThanOrEqual(30);
    for (const designType of STUDIO_DESIGN_TYPES) {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const result = await c.query(
          `INSERT INTO create_designs (owner_id, design_type, title, canvas)
           VALUES ($1, $2, $3, '{}'::jsonb) RETURNING design_type`,
          [ownerId, designType, `Probe — ${designType}`],
        );
        expect(result.rows[0].design_type, designType).toBe(designType);
      } finally {
        await c.query("ROLLBACK");
        c.release();
      }
    }
  });

  it("still rejects a design_type outside the real enum (constraint is not simply disabled)", async () => {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await expect(
        c.query(
          `INSERT INTO create_designs (owner_id, design_type, title, canvas)
           VALUES ($1, 'not_a_real_design_type', 'Should fail', '{}'::jsonb)`,
          [ownerId],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    } finally {
      await c.query("ROLLBACK").catch(() => {});
      c.release();
    }
  });

  it("leaves zero rows behind (every probe above rolled back)", async () => {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM create_designs WHERE title LIKE 'Probe — %'`,
    );
    expect(rows[0].n).toBe(0);
  });
});
