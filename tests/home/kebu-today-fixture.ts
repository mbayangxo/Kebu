/**
 * Real-shaped schema for lib/home/kebu-today.ts's three real signals:
 * published Kebu Shop storefronts (projects + seo.commerce.shopOpened,
 * same columns /api/public/shop/browse reads), published+reviewed Liguey
 * job listings with real job_applications counts (job_listings/
 * job_applications applied verbatim from the real migration —
 * supabase/migrations/20261016190000_liguey_job_listings_applications.sql
 * — plus a minimal business_employer_verifications matching exactly the
 * columns lib/liguey/employer-safety.ts's reviewedEmployerIds() reads), and
 * real opportunities rows. Minimal tables are hand-built to the real
 * production column list (same convention as
 * tests/business/store-onboarding-fixture.ts), not a full baseline replay.
 */
import { readFileSync } from "node:fs";

const sql = (path: string) => readFileSync(path, "utf8");

export async function setupKebuTodayDatabase(db: { exec: (sql: string) => Promise<unknown> }) {
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;

    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

    create function public.set_updated_at() returns trigger language plpgsql as
      $$begin new.updated_at := now(); return new; end$$;

    -- lib/home/kebu-today.ts loadTrendingShops — real projects columns
    -- /api/public/shop/browse already reads.
    create table public.projects(
      id uuid primary key default gen_random_uuid(),
      owner_id uuid references auth.users(id),
      business_id uuid,
      title text,
      project_type text not null default 'website',
      status text not null default 'draft',
      subdomain text unique,
      category text,
      site_visibility text,
      site_password_enabled boolean not null default false,
      site_launch_at timestamptz,
      seo jsonb,
      published_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    -- businesses — just the columns reviewedEmployerIds()/loadTrendingJobs read.
    create table public.businesses(
      id uuid primary key default gen_random_uuid(),
      legal_name text not null,
      trading_name text,
      lifecycle_status text not null default 'active',
      created_at timestamptz not null default now()
    );

    create table public.business_members(
      business_id uuid not null references public.businesses(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      role text not null,
      status text not null default 'active',
      primary key (business_id, user_id)
    );

    -- Minimal business_employer_verifications matching exactly the columns
    -- lib/liguey/employer-safety.ts's reviewedEmployerIds() selects, per
    -- the real migration (20261116015814_liguey_optional_app_and_employer_safety.sql).
    create table public.business_employer_verifications(
      business_id uuid primary key references public.businesses(id) on delete cascade,
      status text not null default 'pending',
      registry_checked boolean not null default false,
      recruiter_checked boolean not null default false,
      expires_at timestamptz
    );

    -- opportunities — real columns loadNewOpportunities() reads (legacy
    -- baseline migrations_archive/legacy/001_alkebulan_schema.sql, still
    -- read verbatim today by lib/opportunity/listings.ts).
    create table public.opportunities(
      id text primary key default 'opp-' || extract(epoch from now())::bigint::text,
      title text not null,
      country text not null,
      type text not null,
      verified_status text default 'needs_review',
      created_at timestamptz not null default now()
    );
  `);

  // The real job_listings/job_applications migration, applied verbatim —
  // same convention as tests/liguey/job-listings-applications.local.test.ts.
  await db.exec(sql("supabase/migrations/20261016190000_liguey_job_listings_applications.sql"));
}
