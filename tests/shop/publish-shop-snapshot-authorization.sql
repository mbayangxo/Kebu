-- Run in Kebu QA. All test fixtures roll back.
begin;

do $setup$
declare
  owner_id uuid := gen_random_uuid();
  outsider_id uuid := gen_random_uuid();
  project_id uuid := gen_random_uuid();
  other_project_id uuid := gen_random_uuid();
  reserved_slug text := 'qa-reserved-' || left(project_id::text, 8);
  free_slug text := 'qa-publish-' || left(project_id::text, 8);
begin
  insert into auth.users (id, aud, role) values
    (owner_id, 'authenticated', 'authenticated'),
    (outsider_id, 'authenticated', 'authenticated');
  insert into public.projects (id, owner_id, title, project_type, subdomain) values
    (project_id, owner_id, 'QA Atomic Publish', 'store', free_slug),
    (other_project_id, outsider_id, 'QA Reserved Slug', 'store', reserved_slug);
  -- Reproduce inconsistent legacy data: one project still serves an address another reserved.
  insert into public.deployments (project_id, subdomain, snapshot, status, public_path)
  values (project_id, reserved_slug, '{"schemaVersion":"website-v1","title":"Old live snapshot"}'::jsonb,
    'live', '/sites/' || reserved_slug);
  perform set_config('kebu_qa.owner', owner_id::text, true);
  perform set_config('kebu_qa.outsider', outsider_id::text, true);
  perform set_config('kebu_qa.project', project_id::text, true);
  perform set_config('kebu_qa.reserved_slug', reserved_slug, true);
  perform set_config('kebu_qa.free_slug', free_slug, true);
end;
$setup$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('kebu_qa.owner'), true);

do $verify$
declare
  shop uuid := current_setting('kebu_qa.project')::uuid;
  reserved_slug text := current_setting('kebu_qa.reserved_slug');
  free_slug text := current_setting('kebu_qa.free_slug');
  previous_id uuid;
  live_id uuid;
  replacement jsonb := '{"schemaVersion":"website-v1","title":"Replacement"}';
begin
  begin
    perform public.publish_shop_snapshot(shop, reserved_slug, replacement);
    raise exception 'reserved subdomain accepted';
  exception when sqlstate 'PT409' then null;
  end;

  if not exists (
    select 1 from public.deployments
    where project_id = shop and subdomain = reserved_slug and status = 'live'
      and snapshot->>'title' = 'Old live snapshot'
  ) or (select count(*) from public.deployments where subdomain = reserved_slug) <> 1 then
    raise exception 'failed publish changed the previous deployment';
  end if;

  previous_id := public.publish_shop_snapshot(shop, free_slug, replacement);
  live_id := public.publish_shop_snapshot(shop, free_slug, replacement || '{"title":"New live snapshot"}'::jsonb);
  if previous_id = live_id
    or not exists (select 1 from public.deployments where id = previous_id and status = 'superseded')
    or not exists (select 1 from public.deployments where id = live_id and status = 'live'
      and snapshot->>'title' = 'New live snapshot')
  then
    raise exception 'replacement was not committed correctly';
  end if;

  perform set_config('request.jwt.claim.sub', current_setting('kebu_qa.outsider'), true);
  begin
    perform public.publish_shop_snapshot(shop, free_slug, replacement);
    raise exception 'outsider could publish';
  exception when sqlstate 'PT404' then null;
  end;
end;
$verify$;

reset role;
do $grants$
begin
  if has_function_privilege('anon', 'public.publish_shop_snapshot(uuid,text,jsonb)', 'EXECUTE') then
    raise exception 'anonymous publish access was granted';
  end if;
end;
$grants$;

rollback;
