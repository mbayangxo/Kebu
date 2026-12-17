/**
 * Prepared GLB storage rollout [PostgreSQL integration]. Runs
 * supabase/rollouts/site-assets-glb-models.sql against a disposable storage.buckets
 * table. Requires DATABASE_URL (skipped otherwise, like the other *.db.test.ts suites).
 */
import { readFileSync } from "fs";
import { join } from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error — @types/pg is not in devDependencies; pg itself is present
import { Pool } from "pg";
import { teardownDisposableDatabase } from "./qa-harness/disposable-db.js";

const ADMIN_URL = process.env.DATABASE_URL;
const DB_NAME = `_kebutest_${Math.random().toString(36).slice(2, 10)}`;
const SQL = readFileSync(join(__dirname, "../../supabase/rollouts/site-assets-glb-models.sql"), "utf8");
const IMAGE_ONLY = ["image/jpeg", "image/png", "video/mp4", "audio/mpeg"];

describe.skipIf(!ADMIN_URL)("site-assets GLB rollout [PostgreSQL integration]", () => {
  let admin: Pool, pool: Pool;
  beforeAll(async () => {
    admin = new Pool({ connectionString: ADMIN_URL });
    await admin.query(`create database ${DB_NAME}`);
    pool = new Pool({ connectionString: ADMIN_URL!.replace(/\/[^/?]+(\?.*)?$/, `/${DB_NAME}$1`) });
    await pool.query(`create schema storage;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  });
  afterAll(async () => { await teardownDisposableDatabase({ pools: [pool], adminPool: admin, name: DB_NAME }); });

  const reset = async () => {
    await pool.query("delete from storage.buckets");
    await pool.query(`insert into storage.buckets values
      ('site-assets','site-assets',true,52428800,$1),
      ('private-docs','private-docs',false,1000,$2),
      ('open','open',true,10,null)`, [IMAGE_ONLY, ["application/pdf"]]);
  };
  const row = async (id: string) => (await pool.query("select * from storage.buckets where id=$1", [id])).rows[0];

  it("adds only model/gltf-binary to site-assets and keeps everything else", async () => {
    await reset();
    await pool.query(SQL);
    const site = await row("site-assets");
    expect([...site.allowed_mime_types].sort()).toEqual([...IMAGE_ONLY, "model/gltf-binary"].sort());
    expect(site.public).toBe(true);
    expect(Number(site.file_size_limit)).toBe(52428800);
    expect((await row("private-docs")).allowed_mime_types).toEqual(["application/pdf"]);
    expect((await row("open")).allowed_mime_types).toBeNull();
  });

  it("is idempotent", async () => {
    await reset();
    await pool.query(SQL);
    await pool.query(SQL);
    const site = await row("site-assets");
    expect(site.allowed_mime_types.filter((m: string) => m === "model/gltf-binary")).toHaveLength(1);
  });
});
