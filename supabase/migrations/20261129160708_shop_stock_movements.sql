create schema if not exists shop_internal;

create table public.shop_stock_movements (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  product_id uuid not null references public.project_products(id) on delete cascade,
  previous_tracking boolean not null,
  current_tracking boolean not null,
  previous_quantity integer,
  current_quantity integer,
  recorded_at timestamptz not null default clock_timestamp()
);

create index shop_stock_movements_product_recent_idx
  on public.shop_stock_movements (project_id, product_id, recorded_at desc, id desc);

alter table public.shop_stock_movements enable row level security;

revoke all on public.shop_stock_movements from public, anon, authenticated;
grant select on public.shop_stock_movements to authenticated;
create policy shop_stock_movements_read on public.shop_stock_movements
  for select to authenticated
  using (exists (
    select 1 from public.projects project
    where project.id = shop_stock_movements.project_id
      and (
        project.owner_id = (select auth.uid())
        or exists (
          select 1 from public.business_members member
          where member.business_id = project.business_id
            and member.user_id = (select auth.uid())
            and member.status = 'active'
            and member.role in ('founder', 'administrator')
        )
      )
  ));

create function shop_internal.record_shop_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  was_tracking boolean := false;
  previous_quantity_value integer;
begin
  if tg_op = 'UPDATE' then
    was_tracking := old.track_stock;
    if was_tracking then
      previous_quantity_value := old.stock_qty;
    end if;

    if (was_tracking, previous_quantity_value) is not distinct from
      (new.track_stock, case when new.track_stock then new.stock_qty end)
    then
      return new;
    end if;
  elsif not new.track_stock then
    return new;
  end if;

  insert into public.shop_stock_movements (
    project_id, product_id, previous_tracking, current_tracking,
    previous_quantity, current_quantity
  ) values (
    new.project_id, new.id, was_tracking, new.track_stock,
    previous_quantity_value, case when new.track_stock then new.stock_qty end
  );
  return new;
end;
$$;

revoke all on function shop_internal.record_shop_stock_movement() from public, anon, authenticated;

create trigger record_shop_stock_movement
  after insert or update of stock_qty, track_stock on public.project_products
  for each row execute function shop_internal.record_shop_stock_movement();
