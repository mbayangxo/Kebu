-- Exercise the real stock adjustment and ledger policies without retaining a fixture.
begin;

do $setup$
declare
  owner_id uuid := gen_random_uuid();
  project_id uuid := gen_random_uuid();
  product_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role) values (owner_id, 'authenticated', 'authenticated');
  insert into public.projects (id, owner_id, title, project_type)
  values (project_id, owner_id, 'QA Stock Adjustments', 'store');
  insert into public.project_products (id, project_id, name, track_stock, stock_qty)
  values (product_id, project_id, 'QA Stock Item', true, 10);
  perform set_config('kebu_qa.owner', owner_id::text, true);
  perform set_config('kebu_qa.project', project_id::text, true);
  perform set_config('kebu_qa.product', product_id::text, true);
end;
$setup$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('kebu_qa.owner'), true);

do $verify$
declare
  project uuid := current_setting('kebu_qa.project')::uuid;
  item uuid := current_setting('kebu_qa.product')::uuid;
  delivery uuid := gen_random_uuid();
begin
  if public.adjust_shop_stock(project, item, 5, delivery) <> 15 then
    raise exception 'delivery stock was not added';
  end if;
  if public.adjust_shop_stock(project, item, -2, gen_random_uuid()) <> 13 then
    raise exception 'stock was not removed';
  end if;
  if public.adjust_shop_stock(project, item, 5, delivery) <> 13
      or (select count(*) from public.shop_stock_movements where product_id=item) <> 3 then
    raise exception 'idempotent retry wrote stock twice';
  end if;
  begin
    perform public.adjust_shop_stock(project, item, -1, delivery);
    raise exception 'same request id with a different adjustment was accepted';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    perform public.adjust_shop_stock(project, item, -14, gen_random_uuid());
    raise exception 'adjustment made stock negative';
  exception when sqlstate 'PT409' then null;
  end;
  if has_function_privilege('anon','public.adjust_shop_stock(uuid,uuid,integer,uuid)','EXECUTE')
      or has_table_privilege('authenticated','shop_internal.stock_adjustment_receipts','INSERT')
      or has_table_privilege('authenticated','shop_internal.stock_adjustment_receipts','SELECT')
  then
    raise exception 'stock adjustment privileges are too broad';
  end if;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin
    perform public.adjust_shop_stock(project, item, 1, gen_random_uuid());
    raise exception 'stock adjustment crossed tenants';
  exception when sqlstate 'PT404' then null;
  end;
end;
$verify$;

rollback;
