-- Promotes public.builder_schema_meta (a tiny key/value table tracking
-- which numbered section-type migration last ran, first defined in
-- migrations_archive/legacy/011_maylecor_section_types.sql) into the
-- canonical, executable migration set. It was never promoted before this;
-- confirmed by a real from-scratch replay against a local Supabase CLI
-- stack, which fails at 20260930010000_kcd_document_storage.sql with
-- "relation public.builder_schema_meta does not exist" (that migration's
-- own closing `insert into public.builder_schema_meta` bump assumes it
-- already exists, same as every later section-type-widening migration in
-- this repository).

create table if not exists public.builder_schema_meta (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.builder_schema_meta enable row level security;

drop policy if exists "Authenticated read builder schema meta" on public.builder_schema_meta;
create policy "Authenticated read builder schema meta"
  on public.builder_schema_meta for select
  using (auth.role() = 'authenticated');
