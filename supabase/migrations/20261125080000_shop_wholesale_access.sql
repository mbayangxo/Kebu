create table public.shop_wholesale_catalogs (
  project_id uuid primary key references public.projects(id) on delete cascade,
  price_list text not null check (char_length(price_list) between 1 and 12000),
  updated_at timestamptz not null default now()
);
create table public.shop_wholesale_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  granted_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create table public.shop_wholesale_invites (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  project_id uuid not null references public.projects(id) on delete cascade,
  email text not null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  consumed_at timestamptz
);
create index shop_wholesale_invites_project_email on public.shop_wholesale_invites (project_id,email);
create unique index shop_wholesale_one_pending_invite on public.shop_wholesale_invites (project_id,email) where consumed_at is null;

alter table public.shop_wholesale_catalogs enable row level security;
alter table public.shop_wholesale_members enable row level security;
alter table public.shop_wholesale_invites enable row level security;
revoke all on public.shop_wholesale_catalogs, public.shop_wholesale_members, public.shop_wholesale_invites from public,anon,authenticated;
grant select,insert,update on public.shop_wholesale_catalogs to authenticated;
grant select,delete on public.shop_wholesale_members to authenticated;
grant select,insert,delete on public.shop_wholesale_invites to authenticated;

create policy wholesale_catalog_owner on public.shop_wholesale_catalogs for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));
create policy wholesale_member_self on public.shop_wholesale_members for select to authenticated using (user_id = (select auth.uid()));
create policy wholesale_member_owner_read on public.shop_wholesale_members for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));
create policy wholesale_member_owner_delete on public.shop_wholesale_members for delete to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));
create policy wholesale_invite_owner on public.shop_wholesale_invites for all to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.projects p where p.id = project_id and p.owner_id = (select auth.uid())));

-- Catalog reads go through this function so direct API calls also respect site status.
create function public.shop_wholesale_read(p_project_id uuid)
returns text language sql stable security definer set search_path = ''
as $$
  select c.price_list from public.shop_wholesale_catalogs c
  join public.projects p on p.id = c.project_id
  where c.project_id = p_project_id and public.builder_site_is_public(p.id, p.subdomain)
    and exists (select 1 from public.shop_wholesale_members m where m.project_id = c.project_id and m.user_id = (select auth.uid()));
$$;
revoke all on function public.shop_wholesale_read(uuid) from public,anon;
grant execute on function public.shop_wholesale_read(uuid) to authenticated;

-- The invite is consumed in the same transaction as membership creation.
create function public.shop_wholesale_redeem(p_project_id uuid,p_code_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
begin
  select lower(u.email) into v_email from auth.users u where u.id=v_uid and u.email_confirmed_at is not null;
  if v_email is null or not exists (
    select 1 from public.projects p join public.shop_wholesale_catalogs c on c.project_id=p.id
    where p.id=p_project_id and public.builder_site_is_public(p.id,p.subdomain)
  ) then return false; end if;
  update public.shop_wholesale_invites set consumed_at=now()
    where project_id=p_project_id and code_hash=p_code_hash and email=v_email and expires_at>now() and consumed_at is null;
  if not found then return false; end if;
  insert into public.shop_wholesale_members(project_id,user_id,email) values (p_project_id,v_uid,v_email)
    on conflict (project_id,user_id) do nothing;
  return true;
end;
$$;
revoke all on function public.shop_wholesale_redeem(uuid,text) from public,anon;
grant execute on function public.shop_wholesale_redeem(uuid,text) to authenticated;
