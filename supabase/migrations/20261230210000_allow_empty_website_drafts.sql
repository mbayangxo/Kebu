-- An editable legacy draft can contain an empty page, including when restoring its first version.
create or replace function public.replace_website_draft(
  p_project uuid, p_owner uuid, p_actor uuid, p_label text, p_definition jsonb
) returns integer language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  page record;
  new_page uuid;
  next_version integer;
begin
  if p_actor is null or p_owner is null or
    (current_user <> 'service_role' and
      (auth.uid() is distinct from p_owner or auth.uid() is distinct from p_actor)) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;

  perform 1 from public.projects where id = p_project and owner_id = p_owner
    and document_schema_version is distinct from 'kcd-1' for update;
  if not found then
    raise exception 'Draft unavailable' using errcode = '42501';
  end if;

  if p_definition->>'schemaVersion' is distinct from 'website-v1'
    or jsonb_typeof(p_definition->'pages') is distinct from 'array' then
    raise exception 'Invalid website definition' using errcode = '22023';
  end if;
  if jsonb_array_length(p_definition->'pages') not between 1 and 20 then
    raise exception 'Invalid page count' using errcode = '22023';
  end if;

  select coalesce(max(version_number), 0) + 1 into next_version
    from public.website_versions where project_id = p_project;

  -- Sections cascade with their pages.
  delete from public.project_pages where project_id = p_project;
  for page in select value as body, ordinality as position
    from jsonb_array_elements(p_definition->'pages') with ordinality
  loop
    if jsonb_typeof(page.body->'sections') is distinct from 'array' then
      raise exception 'Invalid sections' using errcode = '22023';
    end if;
    if jsonb_array_length(page.body->'sections') > 40 then
      raise exception 'Invalid section count' using errcode = '22023';
    end if;
    insert into public.project_pages (project_id, slug, title, sort_order, device_layouts)
      values (p_project, page.body->>'slug', page.body->>'title',
        page.position - 1, page.body->'deviceLayouts')
      returning id into new_page;
    insert into public.project_sections (id, page_id, section_type, sort_order, props)
      select (value->>'id')::uuid, new_page, value->>'type', ordinality - 1, value->'props'
      from jsonb_array_elements(page.body->'sections') with ordinality;
  end loop;

  update public.projects set title = p_definition->>'title', theme = p_definition->'theme',
    seo = coalesce(p_definition->'seo', seo), updated_at = now()
    where id = p_project and owner_id = p_owner;
  if not found then
    raise exception 'Draft unavailable' using errcode = '42501';
  end if;

  insert into public.website_versions (project_id, version_number, label, snapshot, created_by)
    values (p_project, next_version, p_label, p_definition, p_actor);
  return next_version;
end;
$$;
revoke all on function public.replace_website_draft(uuid, uuid, uuid, text, jsonb) from public, anon;
grant execute on function public.replace_website_draft(uuid, uuid, uuid, text, jsonb) to authenticated, service_role;
