import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const owner = "00000000-0000-4000-8000-000000000001";
const first = "00000000-0000-4000-8000-000000000002";
const second = "00000000-0000-4000-8000-000000000003";

it.skipIf(!root)("reserves one job per request, enforces a global limit, and keeps history behind the server", async () => {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  const reserve = (key: string, fingerprint: string) => db.query(
    "select * from reserve_studio_ai_media_job($1,$2,'video',$3,1)", [owner, key, fingerprint],
  );
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      insert into auth.users values ('${owner}');`);
    await db.exec(readFileSync("supabase/migrations/20261220060000_studio_ai_media_jobs.sql", "utf8"));
    await db.exec("set role service_role");
    const original = (await reserve(first, "same")).rows[0] as { job_id: string };
    expect(original).toMatchObject({ is_new: true });
    expect((await reserve(first, "same")).rows).toEqual([{ job_id: original.job_id, is_new: false }]);
    await expect(reserve(first, "different")).rejects.toMatchObject({ code: "23505" });
    await expect(reserve(second, "same")).rejects.toMatchObject({ code: "P0001" });
    await db.exec("reset role; set role authenticated");
    await expect(reserve(second, "same")).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("select * from studio_ai_media_jobs")).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
}, 20_000);
