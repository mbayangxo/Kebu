/**
 * Real-shaped schema for the actual first-login gate: app/api/me/kebu-setup/route.ts
 * and app/api/me/opportunity-profile/route.ts, run against a real Postgres engine
 * (PGlite — see tests/business/pg-supabase-shim.ts for why that counts as "real
 * local Postgres" in this repo's own convention, same as
 * tests/business/store-onboarding.local.test.ts and tests/home/kebu-today-fixture.ts).
 *
 * user_profiles is hand-built to its minimal real shape (id references
 * auth.users(id)) and then the real, unmodified "first login" column —
 * kebu_setup, with its real default and object-shape constraint — is added
 * by applying supabase/migrations/20260920080000_kebu_ecosystem_setup.sql
 * verbatim, not reinvented.
 *
 * opportunity_profiles predates the live supabase/migrations/ directory
 * (its creation lives only in supabase/migrations_archive/legacy/
 * 026_opportunity_profiles_and_stories.sql); it is hand-built here to that
 * same real column list — exactly what rowToOpportunityProfile() in
 * lib/opportunity/intake-schema.ts reads — same convention as
 * tests/home/kebu-today-fixture.ts's businesses/opportunities tables.
 */
import { readFileSync } from "node:fs";

const sql = (path: string) => readFileSync(path, "utf8");

export async function setupKebuFirstLoginDatabase(db: { exec: (sql: string) => Promise<unknown> }) {
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text);

    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

    create table public.user_profiles(
      id uuid primary key references auth.users(id),
      updated_at timestamptz not null default now()
    );

    create table public.opportunity_profiles(
      user_id uuid primary key references auth.users(id),
      main_goal text,
      goals text[] not null default '{}',
      interest_paths text[] not null default '{}',
      resource_needs text[] not null default '{}',
      starting_budget_band text,
      preferred_country_codes text[] not null default '{}',
      enjoy_doing text not null default '',
      intake_complete boolean not null default false,
      intake_version text not null default 'v1',
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );
  `);

  // The real "first login" flag's column, default and object-shape
  // constraint — applied verbatim.
  await db.exec(sql("supabase/migrations/20260920080000_kebu_ecosystem_setup.sql"));
}
