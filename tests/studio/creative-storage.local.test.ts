import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const owner = "11111111-1111-4111-8111-111111111111";
const stranger = "22222222-2222-4222-8222-222222222222";
const business = "33333333-3333-4333-8333-333333333333";

it.skipIf(!root)("isolates boards and receipts across anonymous, owner, member and service roles", async () => {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${owner}'), ('${stranger}');
      create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
      grant usage on schema auth to authenticated;
      create table businesses(id uuid primary key);
      insert into businesses values ('${business}');
      create table business_members(user_id uuid,business_id uuid,status text,role text);
      insert into business_members values ('${owner}','${business}','active','designer');
      grant select on business_members to authenticated;
      create function set_updated_at() returns trigger language plpgsql as $$
        begin new.updated_at = now(); return new; end; $$;
    `);
    for (const migration of ["20261224100000_studio_creative_director", "20261226130000_complimentary_registrations"]) {
      await db.exec(readFileSync("supabase/migrations/" + migration + ".sql", "utf8"));
    }
    await db.exec(`set role service_role;
      insert into complimentary_registrations(event_key,receipt_digest,answers)
      values('kd001',repeat('a',64),'{"name":"Aïssatou"}') on conflict do nothing;`);
    expect((await db.query("select answers from complimentary_registrations")).rows).toEqual([{ answers: { name: "Aïssatou" } }]);
    await expect(db.exec("delete from complimentary_registrations")).rejects.toThrow();
    await db.exec("set role anon");
    await expect(db.exec("select * from complimentary_registrations")).rejects.toThrow();
    await db.exec(`set role authenticated; set app.uid='${owner}'`);
    await expect(db.exec("select * from complimentary_registrations")).rejects.toThrow();
    await db.exec(`insert into studio_creative_director_boards(owner_id,business_id,title)
      values ('${owner}',null,'Private'), ('${owner}','${business}','Team')`);
    await expect(db.exec(`insert into studio_creative_director_boards(owner_id,business_id)
      values ('${stranger}','${business}')`)).rejects.toThrow();
    await db.exec(`update studio_creative_director_boards set items='[{"kind":"note","text":"Dawn"}]' where title='Team'`);
    expect((await db.query("select items from studio_creative_director_boards where title='Team'")).rows[0].items[0].text).toBe("Dawn");
    await db.exec(`set app.uid='${stranger}'`);
    expect((await db.query("select * from studio_creative_director_boards")).rows).toHaveLength(0);
    expect((await db.query("update studio_creative_director_boards set title='Other' returning id")).rows).toHaveLength(0);
  } finally { await db.close(); }
}, 30000);
