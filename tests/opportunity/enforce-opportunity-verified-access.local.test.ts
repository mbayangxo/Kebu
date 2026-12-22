/**
 * Regression test for a real bug found during the Dec 1, 2026 daily sweep: replaying the
 * canonical migrations in order against a genuinely fresh database failed at
 * supabase/migrations/20260919101805_enforce_opportunity_verified_access.sql with
 * `relation "public.account_entitlements" does not exist`. That table is never created by any
 * canonical migration and nothing in the app queries it — the real entitlement mechanism
 * (lib/entitlements/african-opportunity-access.ts) derives status live from `afrique_ids` on
 * every read and performs no entitlement write of its own. The migration's opening
 * DROP POLICY/REVOKE statements against `account_entitlements` were dead references to a table
 * from an abandoned design (archived migration 062, never promoted into the canonical set) and
 * have been removed.
 *
 * This test applies the real migration file, verbatim, against a minimal schema that has
 * exactly what it actually needs — `opportunities`, `saved_opportunities`, `afrique_ids` — and
 * deliberately does NOT create `account_entitlements`, so a reintroduced reference to it would
 * fail this test exactly as it failed a from-scratch replay.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const MIGRATION_PATH = "supabase/migrations/20260919101805_enforce_opportunity_verified_access.sql";

async function fixture() {
  const root = process.env.KEBU_LOCAL_PGLITE_ROOT!;
  const { PGlite } = await import(pathToFileURL(resolve(root, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root, "dist/contrib/pgcrypto.js")).href);
  const db = new (PGlite as new (opts: unknown) => {
    exec(sql: string): Promise<unknown>;
    query<T = Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
    close(): Promise<void>;
  })({ extensions: { pgcrypto } });

  await db.exec(`
    create extension pgcrypto;
    create schema auth;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

    create table public.afrique_ids (
      user_id uuid primary key,
      eligibility_status text not null,
      identity_type text not null
    );
    create table public.opportunities (
      id uuid primary key default gen_random_uuid(),
      title text
    );
    create table public.saved_opportunities (
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null,
      opportunity_id uuid not null
    );
    alter table public.opportunities enable row level security;
    alter table public.saved_opportunities enable row level security;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant select on public.opportunities, public.saved_opportunities, public.afrique_ids to authenticated;
    grant insert, update, delete on public.saved_opportunities to authenticated;
  `);
  return db;
}

describe.skipIf(!process.env.KEBU_LOCAL_PGLITE_ROOT)(
  "20260919101805_enforce_opportunity_verified_access.sql",
  () => {
    it("applies cleanly with no account_entitlements table present", async () => {
      const db = await fixture();
      try {
        await expect(db.exec(readFileSync(MIGRATION_PATH, "utf8"))).resolves.not.toThrow();
      } finally {
        await db.close();
      }
    }, 30000);

    it("still gates saved_opportunities and opportunities reads on verified indigenous status", async () => {
      const db = await fixture();
      try {
        await db.exec(readFileSync(MIGRATION_PATH, "utf8"));

        const verified = "10000000-0000-4000-8000-000000000001";
        const unverified = "10000000-0000-4000-8000-000000000002";
        await db.query("insert into public.afrique_ids values ($1,'verified','indigenous'),($2,'pending','indigenous')", [verified, unverified]);
        const [oppId] = (await db.query<{ id: string }>("insert into public.opportunities(title) values ('Grant') returning id")).rows.map((r) => r.id);

        async function asUser(id: string) {
          await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated;`);
        }

        await asUser(verified);
        expect((await db.query("select * from public.opportunities")).rows).toHaveLength(1);
        await db.query("insert into public.saved_opportunities(user_id, opportunity_id) values ($1,$2)", [verified, oppId]);

        await asUser(unverified);
        expect((await db.query("select * from public.opportunities")).rows).toHaveLength(0);
        await expect(
          db.query("insert into public.saved_opportunities(user_id, opportunity_id) values ($1,$2)", [unverified, oppId]),
        ).rejects.toThrow();
      } finally {
        await db.close();
      }
    }, 30000);
  },
);
