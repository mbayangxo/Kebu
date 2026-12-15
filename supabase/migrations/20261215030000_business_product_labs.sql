create table public.business_product_labs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  brief text not null default '' check (char_length(brief) <= 2000),
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create unique index business_product_labs_name on public.business_product_labs (business_id, lower(btrim(name)));

create table public.business_product_lab_trials (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  lab_id uuid not null,
  product text not null check (char_length(btrim(product)) between 1 and 120),
  version text not null check (char_length(btrim(version)) between 1 and 60),
  status text not null check (status in ('planned', 'testing', 'approved')),
  notes text not null check (char_length(btrim(notes)) between 1 and 6000),
  batch_units integer not null check (batch_units between 1 and 1000000),
  batch_cost numeric(14,2) not null check (batch_cost >= 0),
  currency text not null check (currency in ('USD', 'XOF', 'EUR')),
  created_at timestamptz not null default now(),
  foreign key (business_id, lab_id) references public.business_product_labs (business_id, id) on delete cascade
);
create index business_product_lab_trials_recent on public.business_product_lab_trials (business_id, lab_id, created_at desc);
create unique index business_product_lab_trials_version on public.business_product_lab_trials
  (business_id, lab_id, lower(btrim(product)), lower(btrim(version)));

do $$
declare relation text;
begin
  foreach relation in array array['business_product_labs', 'business_product_lab_trials'] loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated', relation);
    execute format('grant select, insert on public.%I to authenticated', relation);
    execute format(
      'create policy founders_read on public.%I for select to authenticated using (exists (
        select 1 from public.business_members m where m.business_id = %I.business_id
        and m.user_id = (select auth.uid()) and m.status = ''active'' and m.role in (''founder'', ''cofounder'')
      ))', relation, relation);
    execute format(
      'create policy founders_create on public.%I for insert to authenticated with check (exists (
        select 1 from public.business_members m where m.business_id = %I.business_id
        and m.user_id = (select auth.uid()) and m.status = ''active'' and m.role in (''founder'', ''cofounder'')
      ))', relation, relation);
  end loop;
end $$;
