SET LOCAL lock_timeout = '3s';
-- Extend the installed type policy, preserving types already present in Creative Core.
do $$
declare
  current_rule text;
begin
  select pg_get_expr(conbin, conrelid) into strict current_rule
  from pg_constraint
  where conrelid = 'public.project_sections'::regclass
    and conname = 'project_sections_section_type_check'
    and contype = 'c';

  alter table public.project_sections drop constraint project_sections_section_type_check;
  execute format(
    'alter table public.project_sections add constraint project_sections_section_type_check check ((%s) or section_type in (%L, %L, %L))',
    current_rule, 'crt-screen', 'direction-grid', 'editorial-cover'
  );
end $$;
