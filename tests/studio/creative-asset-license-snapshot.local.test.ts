/**
 * Real-SQL verification of 20261225010000_creative_asset_license_snapshot.sql — applied
 * verbatim against PGlite, on top of the real marketplace migrations it builds on, not
 * reimplemented. Confirms the new `license_terms` column is genuinely additive (existing-shape
 * inserts still work with no snapshot), that a real snapshot round-trips as real JSONB, and
 * that the existing RLS policy (unchanged, no new policy needed for a new column) still lets
 * the buyer read their own row's snapshot and still blocks a stranger from reading it.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const buyer = "11111111-1111-4111-8111-111111111111";
const stranger = "33333333-3333-4333-8333-333333333333";
const devA = "22222222-2222-4222-8222-222222222222";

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
    insert into auth.users(id) values ('${buyer}'), ('${devA}'), ('${stranger}');
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261020030000_studio_creative_assets_marketplace.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261020040000_developer_payout_settings.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261021010000_creative_asset_buyer_checkout.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261021020000_aesthetics_marketplace_canonical.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261021030000_kebu_checkout_multi_provider.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261225010000_creative_asset_license_snapshot.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

describe.skipIf(!root)("creative_asset_library.license_terms (real SQL)", () => {
  it("is genuinely additive — an existing-shape insert with no license_terms still works", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at) values ($1,'Dev A','approved',now())", [devA]);
      const devAId = (await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA])).rows[0]!.id as string;
      const asset = await asUser(
        db, devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, file_url, price_cents, status) values ($1,'free-photo','photo','Free photo','https://files.example/f.jpg',0,'published') returning id",
        [devAId],
      );
      const insert = await asUser(db, buyer, "insert into creative_asset_library(owner_id, asset_id, status) values ($1,$2,'owned') returning id, license_terms", [buyer, asset.rows[0]!.id]);
      expect(insert.rows[0]!.license_terms).toBeNull();
    } finally {
      await db.close();
    }
  });

  it("stores and returns a real license snapshot as real JSONB, exactly as written", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at, payout_method, payout_phone, payout_account_name) values ($1,'Dev A','approved',now(),'wave','+221700000000','Dev A')", [devA]);
      const devAId = (await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA])).rows[0]!.id as string;
      const asset = await asUser(
        db, devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, file_url, price_cents, status, license_note) values ($1,'paid-photo','photo','Paid photo','https://files.example/p.jpg',2000,'published','Commercial use allowed.') returning id",
        [devAId],
      );
      const snapshot = { noteAtAcquisition: "Commercial use allowed.", capturedAt: "2026-12-25T10:00:00.000Z" };
      const insert = await asUser(
        db, buyer,
        "insert into creative_asset_library(owner_id, asset_id, status, amount_cents, provider, provider_reference, license_terms) values ($1,$2,'pending',2000,'joko','ref-1',$3::jsonb) returning id, license_terms",
        [buyer, asset.rows[0]!.id, JSON.stringify(snapshot)],
      );
      expect(insert.rows[0]!.license_terms).toEqual(snapshot);

      // Re-read it back fresh (not just the INSERT...RETURNING) to prove it's really persisted.
      const reread = await asUser(db, buyer, "select license_terms from creative_asset_library where id=$1", [insert.rows[0]!.id]);
      expect(reread.rows[0]!.license_terms).toEqual(snapshot);
    } finally {
      await db.close();
    }
  });

  it("two acquisitions of the same listing keep two independent snapshots, even after the seller edits their listing note", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at) values ($1,'Dev A','approved',now())", [devA]);
      const devAId = (await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA])).rows[0]!.id as string;
      const asset = await asUser(
        db, devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, file_url, price_cents, status, license_note) values ($1,'free-photo-2','photo','Free photo 2','https://files.example/f2.jpg',0,'published','Non-commercial only.') returning id",
        [devAId],
      );
      const assetId = asset.rows[0]!.id as string;

      const snapshot1 = { noteAtAcquisition: "Non-commercial only.", capturedAt: "2026-01-01T00:00:00.000Z" };
      const first = await asUser(
        db, buyer,
        "insert into creative_asset_library(owner_id, asset_id, status, license_terms) values ($1,$2,'owned',$3::jsonb) returning id",
        [buyer, assetId, JSON.stringify(snapshot1)],
      );

      // The seller edits the listing's note after the first buyer acquired it.
      await asUser(db, devA, "update marketplace_creative_assets set license_note='Commercial use now allowed.' where id=$1", [assetId]);

      const snapshot2 = { noteAtAcquisition: "Commercial use now allowed.", capturedAt: "2026-06-01T00:00:00.000Z" };
      const second = await asUser(
        db, stranger,
        "insert into creative_asset_library(owner_id, asset_id, status, license_terms) values ($1,$2,'owned',$3::jsonb) returning id",
        [stranger, assetId, JSON.stringify(snapshot2)],
      );

      const firstRow = await asUser(db, buyer, "select license_terms from creative_asset_library where id=$1", [first.rows[0]!.id]);
      const secondRow = await asUser(db, stranger, "select license_terms from creative_asset_library where id=$1", [second.rows[0]!.id]);
      // The first buyer's permanent record is unaffected by the listing's later edit — the
      // whole point of snapshotting at acquisition rather than reading the live listing.
      expect(firstRow.rows[0]!.license_terms).toEqual(snapshot1);
      expect(secondRow.rows[0]!.license_terms).toEqual(snapshot2);
    } finally {
      await db.close();
    }
  });

  it("the existing RLS policy (no new policy needed) still lets only the owner read their own license_terms", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at) values ($1,'Dev A','approved',now())", [devA]);
      const devAId = (await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA])).rows[0]!.id as string;
      const asset = await asUser(
        db, devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, file_url, price_cents, status) values ($1,'free-photo-3','photo','Free photo 3','https://files.example/f3.jpg',0,'published') returning id",
        [devAId],
      );
      const snapshot = { noteAtAcquisition: "Free to use.", capturedAt: "2026-01-01T00:00:00.000Z" };
      const insert = await asUser(
        db, buyer,
        "insert into creative_asset_library(owner_id, asset_id, status, license_terms) values ($1,$2,'owned',$3::jsonb) returning id",
        [buyer, asset.rows[0]!.id, JSON.stringify(snapshot)],
      );
      const strangerRead = await asUser(db, stranger, "select license_terms from creative_asset_library where id=$1", [insert.rows[0]!.id]);
      expect(strangerRead.rows).toHaveLength(0); // RLS hides the row entirely from a stranger
      const ownerRead = await asUser(db, buyer, "select license_terms from creative_asset_library where id=$1", [insert.rows[0]!.id]);
      expect(ownerRead.rows[0]!.license_terms).toEqual(snapshot);
    } finally {
      await db.close();
    }
  });
});
