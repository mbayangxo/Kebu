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
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    await db.exec(`
      create extension pgcrypto;
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
      create table storage.objects(bucket_id text, name text);
      alter table storage.objects enable row level security;
      create policy legacy_read on storage.objects for select to authenticated using (true);
      grant usage on schema storage to authenticated;
      grant select on storage.objects to authenticated;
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
    const migrate = (name: string) => db.exec(readFileSync(`supabase/migrations/${name}.sql`, "utf8"));
    await migrate("20261224100000_studio_creative_director");
    await migrate("20261226130000_complimentary_registrations");
    await db.exec(`set role service_role;
      insert into complimentary_registrations(event_key,receipt_digest,answers)
      values('kd001',repeat('a',64),'{"name":"Aïssatou"}');
      reset role;`);
    await migrate("20261226140000_registration_identity_dedup");
    await migrate("20261226150000_creative_reference_archive");
    await migrate("20261229010002_registration_public_verification");
    await db.exec("set role service_role");
    const receiptRead = `select r.answers, r.verification_id
      from complimentary_registration_receipts s
      join complimentary_registrations r on r.id = s.registration_id
      where s.event_key = 'kd001' and s.receipt_digest = repeat('a',64)`;
    expect((await db.query(receiptRead)).rows).toEqual([
      { answers: { name: "Aïssatou" }, verification_id: expect.any(String) },
    ]);
    await expect(db.exec("delete from complimentary_registrations")).rejects.toThrow();
    await db.exec("set role anon");
    await expect(db.exec("select * from complimentary_registrations")).rejects.toThrow();
    await expect(db.query(receiptRead)).rejects.toThrow();
    await db.exec(`set role authenticated; set app.uid='${owner}'`);
    await expect(db.exec("select * from complimentary_registrations")).rejects.toThrow();
    await expect(db.query(receiptRead)).rejects.toThrow();
    await db.exec(`insert into studio_creative_director_boards(owner_id,business_id,title)
      values ('${owner}',null,'Private'), ('${owner}','${business}','Team')`);
    await expect(db.exec(`insert into studio_creative_director_boards(owner_id,business_id)
      values ('${stranger}','${business}')`)).rejects.toThrow();
    await db.exec(`update studio_creative_director_boards set items='[{"kind":"note","text":"Dawn"}]' where title='Team'`);
    expect((await db.query("select items from studio_creative_director_boards where title='Team'")).rows[0].items[0].text).toBe("Dawn");
    await db.exec(`reset role;
      insert into storage.objects values ('creative-references','private'),('public-images','ordinary');
      insert into creative_references(board_id,creator_id,kind,notes)
        select id, owner_id, 'rejected', 'Keep the old direction for comparison' from studio_creative_director_boards;
      set role authenticated;`);
    expect((await db.query("select name from storage.objects")).rows).toEqual([{name:"ordinary"}]);
    expect((await db.query("select notes from creative_references")).rows).toHaveLength(2);
    await expect(db.exec("delete from creative_references")).rejects.toThrow();
    await expect(db.exec("update creative_references set notes='changed'")).rejects.toThrow();
    await db.exec(`set app.uid='${stranger}'`);
    expect((await db.query("select notes from creative_references")).rows).toHaveLength(0);
    expect((await db.query("select * from studio_creative_director_boards")).rows).toHaveLength(0);
    expect((await db.query("update studio_creative_director_boards set title='Other' returning id")).rows).toHaveLength(0);
  } finally { await db.close(); }
}, 30000);
