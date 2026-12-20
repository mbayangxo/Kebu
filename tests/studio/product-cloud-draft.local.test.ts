import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const owner = "00000000-0000-4000-8000-000000000001";
const teammate = "00000000-0000-4000-8000-000000000002";
const business = "00000000-0000-4000-8000-000000000003";

it.skipIf(!root)("stores private artwork and settings, rejects stale saves, and enforces workspace membership", async () => {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  const as = (user: string) => db.exec(`reset role; set request.jwt.claim.sub = '${user}'; set role authenticated;`);
  const read = () => db.query("select scope_key, draft, revision from studio_product_cloud_drafts order by scope_key");
  const insert = (user: string, workspace: string | null, key: string, draft: string) => db.query(
    "insert into studio_product_cloud_drafts(user_id,business_id,scope_key,draft) values($1,$2,$3,$4)",
    [user, workspace, key, draft],
  );
  const artwork = JSON.stringify({ version: 1, p: { name: "Launch" }, art: "data:image/png;base64,aGVsbG8=" });
  try {
    await db.exec(`create role authenticated; create role anon; create schema auth;
      grant usage on schema auth,public to authenticated,anon;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.businesses(id uuid primary key);
      create table public.business_members(business_id uuid,user_id uuid,status text);
      grant select on public.business_members to authenticated;
      insert into auth.users values ('${owner}'),('${teammate}');
      insert into public.businesses values ('${business}');
      insert into public.business_members values ('${business}','${owner}','active'),('${business}','${teammate}','active');`);
    await db.exec(readFileSync("supabase/migrations/20261220050000_studio_product_cloud_drafts.sql", "utf8"));
    await as(owner);
    await insert(owner, null, "personal", artwork);
    await insert(owner, business, business, "business draft");
    await expect(insert(owner, business, "personal", artwork)).rejects.toThrow();
    await expect(insert(owner, null, "personal", artwork)).rejects.toMatchObject({ code: "23505" });
    const update = () => db.query("update studio_product_cloud_drafts set revision=2,draft=$1 where scope_key='personal' and revision=1 returning revision", [artwork]);
    expect((await update()).rows).toEqual([{ revision: 2 }]);
    expect((await update()).rows).toEqual([]);

    await as(teammate);
    expect((await read()).rows).toEqual([]);
    await expect(insert(owner, null, "personal", artwork)).rejects.toMatchObject({ code: "42501" });

    await db.exec("reset role; update business_members set status='inactive' where user_id='" + owner + "'");
    await as(owner);
    expect((await read()).rows).toEqual([{ scope_key: "personal", draft: artwork, revision: 2 }]);
    expect((await db.query("update studio_product_cloud_drafts set draft='forbidden' where scope_key=$1 returning revision", [business])).rows).toEqual([]);

    await db.exec("reset role; set role anon");
    await expect(read()).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
}, 20_000);
