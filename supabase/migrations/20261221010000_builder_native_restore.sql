-- Only the trusted route can supply rows from a verified native snapshot.
create or replace function public.restore_kcd_draft(
  p_project uuid, p_owner uuid, p_actor uuid, p_version uuid,
  p_snapshot jsonb, p_source jsonb, p_checkpoint jsonb, p_rows jsonb
) returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  previous_number integer;
  selected_number integer;
  revision bigint;
begin
  perform 1 from public.projects where id=p_project and owner_id=p_owner
    and document_schema_version='kcd-1' for update;
  if not found then raise exception 'Unknown draft' using errcode='42501'; end if;
  if public.kcd_publish_source(p_project,p_owner) is distinct from p_source then
    raise exception 'Draft changed' using errcode='40001';
  end if;
  select version_number into selected_number from public.website_versions
    where project_id=p_project and id=p_version and snapshot=p_snapshot for share;
  if not found or p_snapshot#>>'{document,id}' is distinct from p_project::text
    or p_checkpoint#>>'{document,id}' is distinct from p_project::text
    or p_rows#>>'{project,id}' is distinct from p_project::text
    or coalesce(jsonb_array_length(p_rows->'pages'),0) not between 1 and 20
    or jsonb_typeof(p_rows->'sections') is distinct from 'array' then
    raise exception 'Invalid draft source' using errcode='22023';
  end if;
  select coalesce(max(version_number),0) into previous_number
    from public.website_versions where project_id=p_project;
  insert into public.website_versions(project_id,version_number,label,snapshot,created_by)
    values(p_project,previous_number+1,'Before restore',p_checkpoint,p_actor);
  -- Older client edits must conflict even when the restored content looks identical.
  select greatest(max(v),0)+1 into revision from (
    select (r->>'node_version')::bigint v from jsonb_array_elements(p_source->'sections') r
    union all select (r->>'layout_version')::bigint from jsonb_array_elements(p_source->'pages') r
    union all select (r->>'node_version')::bigint from jsonb_array_elements(p_rows->'sections') r
    union all select (r->>'layout_version')::bigint from jsonb_array_elements(p_rows->'pages') r
  ) versions;
  perform set_config('kcd.applying','on',true);
  set constraints public.project_sections_sibling_order_key, public.project_pages_order_key_unique,
    public.project_pages_project_id_slug_key deferred;
  update public.projects set title=p_rows#>>'{project,title}',
    theme=coalesce(nullif(p_rows#>'{project,theme}','null'),theme),
    seo=coalesce(nullif(p_rows#>'{project,seo}','null'),'{}'::jsonb),
    site_chrome=coalesce(nullif(p_rows#>'{project,site_chrome}','null'),'{}'::jsonb),updated_at=now()
    where id=p_project;
  insert into public.project_pages as dest(id,project_id,slug,title,sort_order,order_key,layout_version,device_layouts,kcd_unknown)
    select id,p_project,slug,title,sort_order,order_key,revision,device_layouts,kcd_unknown
    from jsonb_populate_recordset(null::public.project_pages,p_rows->'pages')
    on conflict(id) do update set slug=excluded.slug,title=excluded.title,sort_order=excluded.sort_order,
      order_key=excluded.order_key,layout_version=revision,device_layouts=excluded.device_layouts,
      kcd_unknown=excluded.kcd_unknown,updated_at=now() where dest.project_id=p_project;
  if exists(select 1 from jsonb_array_elements(p_rows->'pages') r where not exists(
    select 1 from public.project_pages where id=(r->>'id')::uuid and project_id=p_project)) then
    raise exception 'Page ownership conflict';
  end if;
  if exists(select 1 from jsonb_array_elements(p_rows->'sections') s where not exists(
    select 1 from jsonb_array_elements(p_rows->'pages') p where p->>'id'=s->>'page_id')) then
    raise exception 'Invalid section page';
  end if;
  -- Rebuild only this project's tree. A foreign id collision rolls back the entire restore.
  delete from public.project_sections where page_id in (select id from public.project_pages where project_id=p_project);
  delete from public.project_pages where project_id=p_project and id not in
    (select (r->>'id')::uuid from jsonb_array_elements(p_rows->'pages') r);
  insert into public.project_sections(id,page_id,section_type,sort_order,props,parent_id,order_key,node_version,type_version)
    select id,page_id,section_type,sort_order,props,parent_id,order_key,revision,type_version
    from jsonb_populate_recordset(null::public.project_sections,p_rows->'sections');
  perform set_config('kcd.applying','off',true);
  insert into public.website_versions(project_id,version_number,label,snapshot,created_by)
    values(p_project,previous_number+2,'Restored version '||selected_number,p_snapshot,p_actor);
  return previous_number+2;
end $$;
revoke all on function public.restore_kcd_draft(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.restore_kcd_draft(uuid,uuid,uuid,uuid,jsonb,jsonb,jsonb,jsonb) to service_role;
