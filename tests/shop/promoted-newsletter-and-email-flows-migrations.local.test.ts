/**
 * Regression test for a real gap found and fixed during the Dec 1, 2026 daily sweep: the
 * newsletter and email-flows admin panels were wired into the Shop admin UI
 * (tests/shop/newsletter-and-email-flows-wiring.test.ts), but their backing tables
 * (business_email_subscribers, email_flows, email_flow_steps, email_flow_enrollments) were
 * never in the canonical supabase/migrations/ set — only in archived, non-canonical
 * migrations_archive/legacy/025_profiles_avatars_and_email_campaigns.sql and
 * 097_email_automation_flows.sql. Wiring the UI alone would have shipped a feature that
 * 500s the moment anyone actually used it on an environment with only canonical migrations
 * applied. Promoted both into the canonical set as
 * 20260919101810_promote_business_email_subscribers_and_campaigns.sql and
 * 20260919101815_promote_email_automation_flows.sql (content copied verbatim from the
 * archived originals).
 *
 * This test applies those two real, canonical migration files, verbatim, against a minimal
 * schema, and proves:
 * 1. They apply cleanly (the bug this guards against: a missing/renamed table breaking them).
 * 2. GET /api/projects/[id]/newsletter's exact query shape returns the right rows, scoped to
 *    the business and excluding unsubscribed addresses.
 * 3. RLS actually restricts both business_email_subscribers and email_flows to business
 *    members, not just "exists and accepts writes from anyone".
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const SUBSCRIBERS_MIGRATION = "supabase/migrations/20260919101810_promote_business_email_subscribers_and_campaigns.sql";
const FLOWS_MIGRATION = "supabase/migrations/20260919101815_promote_email_automation_flows.sql";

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
    create table auth.users (id uuid primary key, email text);

    create table public.businesses (id uuid primary key default gen_random_uuid(), legal_name text not null default '');
    create table public.business_members (
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id),
      user_id uuid not null,
      status text not null default 'active',
      role text not null
    );
    create table public.projects (id uuid primary key default gen_random_uuid(), owner_id uuid not null, business_id uuid references public.businesses(id));
    create table public.create_designs (id uuid primary key default gen_random_uuid());
    create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

    grant usage on schema public, auth to authenticated, anon, service_role;
    grant select, insert, update, delete on public.businesses, public.business_members, public.projects to authenticated, service_role;
  `);
  return db;
}

async function asUser(db: Awaited<ReturnType<typeof fixture>>, id: string) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id}',false); set role authenticated;`);
}

describe.skipIf(!process.env.KEBU_LOCAL_PGLITE_ROOT)(
  "promoted newsletter + email-flows canonical migrations",
  () => {
    it("both apply cleanly, verbatim, against a minimal schema", async () => {
      const db = await fixture();
      try {
        await expect(db.exec(readFileSync(SUBSCRIBERS_MIGRATION, "utf8"))).resolves.not.toThrow();
        await expect(db.exec(readFileSync(FLOWS_MIGRATION, "utf8"))).resolves.not.toThrow();
      } finally {
        await db.close();
      }
    }, 30000);

    it("GET /api/projects/[id]/newsletter's query returns only this business's non-unsubscribed subscribers", async () => {
      const db = await fixture();
      try {
        await db.exec(readFileSync(SUBSCRIBERS_MIGRATION, "utf8"));
        await db.exec("grant select, insert, update, delete on public.business_email_subscribers to authenticated, service_role;");

        const owner = "10000000-0000-4000-8000-000000000001";
        const businessA = "20000000-0000-4000-8000-000000000001";
        const businessB = "20000000-0000-4000-8000-000000000002";
        await db.query("insert into auth.users(id, email) values ($1, 'owner@test.test')", [owner]);
        await db.query("insert into public.businesses(id) values ($1), ($2)", [businessA, businessB]);
        await db.query("insert into public.business_members(business_id, user_id, role) values ($1, $2, 'founder')", [businessA, owner]);

        await asUser(db, owner);
        await db.query(
          "insert into public.business_email_subscribers(business_id, email, name, source) values ($1,'active@test.test','Active','site'),($1,'gone@test.test','Gone','site')",
          [businessA],
        );
        await db.query("update public.business_email_subscribers set unsubscribed_at = now() where email='gone@test.test'");
        // Different business, inserted as service_role (as the real public subscribe route
        // does — the owner above is not a member of businessB) — must never show up in
        // businessA's list.
        await db.exec("reset role; set role service_role;");
        await db.query("insert into public.business_email_subscribers(business_id, email, source) values ($1,'other-biz@test.test','site')", [businessB]);
        await asUser(db, owner);

        const { rows } = await db.query<{ email: string }>(
          "select email, name, source, created_at from public.business_email_subscribers where business_id = $1 and unsubscribed_at is null order by created_at desc",
          [businessA],
        );
        expect(rows.map((r) => r.email)).toEqual(["active@test.test"]);
      } finally {
        await db.close();
      }
    }, 30000);

    it("RLS restricts business_email_subscribers and email_flows to actual business members", async () => {
      const db = await fixture();
      try {
        await db.exec(readFileSync(SUBSCRIBERS_MIGRATION, "utf8"));
        await db.exec(readFileSync(FLOWS_MIGRATION, "utf8"));
        await db.exec("grant select, insert, update, delete on public.business_email_subscribers, public.email_flows to authenticated;");

        const member = "10000000-0000-4000-8000-000000000001";
        const stranger = "10000000-0000-4000-8000-000000000002";
        const business = "20000000-0000-4000-8000-000000000001";
        await db.query("insert into auth.users(id) values ($1), ($2)", [member, stranger]);
        await db.query("insert into public.businesses(id) values ($1)", [business]);
        await db.query("insert into public.business_members(business_id, user_id, role) values ($1, $2, 'founder')", [business, member]);

        await asUser(db, member);
        await db.query("insert into public.business_email_subscribers(business_id, email) values ($1,'real@test.test')", [business]);
        await db.query(
          "insert into public.email_flows(business_id, name, trigger_type, created_by) values ($1,'Welcome','subscribe',$2)",
          [business, member],
        );
        expect((await db.query("select * from public.business_email_subscribers")).rows).toHaveLength(1);
        expect((await db.query("select * from public.email_flows")).rows).toHaveLength(1);

        await asUser(db, stranger);
        expect((await db.query("select * from public.business_email_subscribers")).rows).toHaveLength(0);
        expect((await db.query("select * from public.email_flows")).rows).toHaveLength(0);
        await expect(
          db.query("insert into public.business_email_subscribers(business_id, email) values ($1,'spam@test.test')", [business]),
        ).rejects.toThrow();
      } finally {
        await db.close();
      }
    }, 30000);
  },
);
