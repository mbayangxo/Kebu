-- Section E: reusable Kebu Code components with editable properties.
-- `components` is the project's own template library (current value only,
-- not versioned per revision -- like store_project_id). `instances` is
-- which component is placed where with what property values, versioned
-- alongside `files` because the two must stay consistent on restore.
ALTER TABLE public.kebu_code_workspaces
  ADD COLUMN components jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(components) = 'array' AND jsonb_array_length(components) <= 20 AND octet_length(components::text) <= 60000),
  ADD COLUMN instances jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(instances) = 'array' AND jsonb_array_length(instances) <= 60 AND octet_length(instances::text) <= 60000);
GRANT UPDATE (components, instances) ON public.kebu_code_workspaces TO authenticated;
