-- Keep the previous live storefront visible until the replacement is committed.
create function public.publish_shop_snapshot(
  p_project_id uuid,
  p_subdomain text,
  p_snapshot jsonb
) returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  deployment_id uuid;
  previous_live record;
  published_at_now timestamptz;
begin
  if p_subdomain is null or char_length(p_subdomain) not between 3 and 48
    or p_subdomain !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or p_snapshot->>'schemaVersion' is distinct from 'website-v1'
  then
    raise sqlstate 'PT400' using message = 'Invalid storefront snapshot.';
  end if;

  perform 1 from public.projects
  where id = p_project_id and owner_id = (select auth.uid())
  for no key update;
  if not found then
    raise sqlstate 'PT404' using message = 'Project not found.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('kebu-site-publish:' || p_subdomain, 0));
  select id, project_id into previous_live
  from public.deployments
  where subdomain = p_subdomain and status = 'live';
  if found then
    if previous_live.project_id <> p_project_id then
      raise sqlstate 'PT409' using message = 'Subdomain is already published by another project.';
    end if;
    update public.deployments set status = 'superseded' where id = previous_live.id;
  end if;

  published_at_now := clock_timestamp();
  insert into public.deployments (
    project_id, subdomain, snapshot, status, published_by, published_at, public_path
  ) values (
    p_project_id, p_subdomain, p_snapshot, 'live', (select auth.uid()), published_at_now,
    '/sites/' || p_subdomain
  ) returning id into deployment_id;

  update public.projects
  set status = 'published', subdomain = p_subdomain,
      published_at = published_at_now, updated_at = published_at_now
  where id = p_project_id and owner_id = (select auth.uid());
  if not found then
    raise sqlstate 'PT404' using message = 'Project not found.';
  end if;

  return deployment_id;
exception
  when unique_violation then
    raise sqlstate 'PT409' using message = 'Subdomain is already published or reserved by another project.';
end;
$$;

revoke execute on function public.publish_shop_snapshot(uuid, text, jsonb) from public, anon;
grant execute on function public.publish_shop_snapshot(uuid, text, jsonb) to authenticated;
