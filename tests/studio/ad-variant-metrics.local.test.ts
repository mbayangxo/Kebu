/**
 * Real-SQL verification of supabase/migrations/20261229010000_studio_ad_variant_metrics.sql applied verbatim,
 * through its own real RLS policy — not a reimplementation. Same PGlite convention as
 * tests/studio/creative-assets-payload-kinds.local.test.ts.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const ownerA = "11111111-1111-4111-8111-111111111111";
const stranger = "33333333-3333-4333-8333-333333333333";

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create extension if not exists pgcrypto;
    create schema auth;
    create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    do $$begin
      if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end$$;
    alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;
    create or replace function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;
    create table public.businesses(id uuid primary key default gen_random_uuid(), created_by uuid not null references auth.users(id), created_at timestamptz default now());
    create table public.create_designs(id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id), business_id uuid, title text not null default 'Design', created_at timestamptz default now(), updated_at timestamptz default now());
    create table public.studio_campaign_projects(id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id), business_id uuid, title text not null default 'Campaign', design_ids uuid[] not null default '{}', created_at timestamptz default now(), updated_at timestamptz default now());
    insert into auth.users(id) values ('${ownerA}'), ('${stranger}');
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261229010000_studio_ad_variant_metrics.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

describe.skipIf(!root)("studio_ad_variant_metrics migration, through real RLS", () => {
  it("an owner can write and read their own variant metrics; a stranger sees none of it, under the real policy", async () => {
    const db = await openDb();
    try {
      const campaign = await asUser(db, ownerA, "insert into studio_campaign_projects(owner_id, title) values ($1,'Launch') returning id", [ownerA]);
      const campaignId = campaign.rows[0]!.id as string;
      const design = await asUser(db, ownerA, "insert into create_designs(owner_id, title) values ($1,'Hero concept') returning id", [ownerA]);
      const designId = design.rows[0]!.id as string;

      await expect(asUser(db, ownerA,
        "insert into studio_ad_variant_metrics(owner_id, campaign_id, design_id) values ($1,$2,$3)",
        [ownerA, campaignId, designId],
      )).rejects.toMatchObject({ code: "42501" });

      await asUser(db, ownerA, "update studio_campaign_projects set design_ids=array[$1::uuid] where id=$2", [designId, campaignId]);
      await expect(asUser(db, stranger,
        "insert into studio_ad_variant_metrics(owner_id, campaign_id, design_id) values ($1,$2,$3)",
        [stranger, campaignId, designId],
      )).rejects.toMatchObject({ code: "42501" });
      await asUser(
        db,
        ownerA,
        "insert into studio_ad_variant_metrics(owner_id, campaign_id, design_id, concept_group_id, impressions, clicks) values ($1,$2,$3,'cg1',1000,40)",
        [ownerA, campaignId, designId],
      );

      const ownRead = await asUser(db, ownerA, "select impressions, clicks from studio_ad_variant_metrics where design_id=$1", [designId]);
      expect(ownRead.rows[0]).toMatchObject({ impressions: 1000, clicks: 40 });

      // A stranger's own (RLS-scoped) read of the same row genuinely returns nothing — not an
      // error, not someone else's real ad numbers leaking into their query.
      const strangerRead = await asUser(db, stranger, "select impressions, clicks from studio_ad_variant_metrics where design_id=$1", [designId]);
      expect(strangerRead.rows).toHaveLength(0);

      // A stranger cannot forge a row under ownerA's identity either.
      await expect(
        asUser(
          db,
          stranger,
          "insert into studio_ad_variant_metrics(owner_id, campaign_id, design_id) values ($1,$2,$3)",
          [ownerA, campaignId, designId],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
