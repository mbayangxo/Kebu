create table public.studio_product_cloud_drafts (
  user_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  scope_key text not null,
  draft text not null check (octet_length(draft) between 1 and 8100000),
  revision integer not null default 1 check (revision >= 1),
  primary key (user_id, scope_key),
  check (scope_key = coalesce(business_id::text, 'personal'))
);

alter table public.studio_product_cloud_drafts enable row level security;
revoke all on public.studio_product_cloud_drafts from public, anon, authenticated;
grant select, insert, update on public.studio_product_cloud_drafts to authenticated;

create policy "Product drafts belong to their owner and workspace"
  on public.studio_product_cloud_drafts for all to authenticated
  using (
    user_id = (select auth.uid()) and (
      business_id is null or exists (
        select 1 from public.business_members member
        where member.business_id = studio_product_cloud_drafts.business_id
          and member.user_id = (select auth.uid())
          and member.status = 'active'
      )
    )
  );

notify pgrst, 'reload schema';
