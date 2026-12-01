-- Studio real server-side NLE render exports — tracks each render-to-file request
-- for a studio_video_projects timeline (ffmpeg, not the client canvas-to-WebM export).
-- Same Personal Kebu vs Business Kebu boundary as studio_video_projects itself.

create table if not exists public.studio_video_exports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.studio_video_projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  requested_by uuid not null references auth.users(id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'rendering', 'completed', 'failed')),
  format text not null default 'mp4' check (format in ('mp4')),
  output_url text,
  duration_ms integer,
  width integer,
  height integer,
  warnings jsonb not null default '[]'::jsonb,
  error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists studio_video_exports_project_idx
  on public.studio_video_exports (project_id, created_at desc);

alter table public.studio_video_exports enable row level security;

drop policy if exists "Users read scoped studio video exports" on public.studio_video_exports;
create policy "Users read scoped studio video exports"
  on public.studio_video_exports for select
  using (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1
        from public.business_members bm
        where bm.business_id = studio_video_exports.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
      )
    )
  );

drop policy if exists "Users create scoped studio video exports" on public.studio_video_exports;
create policy "Users create scoped studio video exports"
  on public.studio_video_exports for insert
  with check (
    requested_by = auth.uid()
    and (
      (business_id is null and owner_id = auth.uid())
      or (
        business_id is not null and exists (
          select 1
          from public.business_members bm
          where bm.business_id = studio_video_exports.business_id
            and bm.user_id = auth.uid()
            and bm.status = 'active'
        )
      )
    )
  );

drop policy if exists "Users update scoped studio video exports" on public.studio_video_exports;
create policy "Users update scoped studio video exports"
  on public.studio_video_exports for update
  using (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1
        from public.business_members bm
        where bm.business_id = studio_video_exports.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
      )
    )
  )
  with check (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1
        from public.business_members bm
        where bm.business_id = studio_video_exports.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
      )
    )
  );

drop policy if exists "Users delete scoped studio video exports" on public.studio_video_exports;
create policy "Users delete scoped studio video exports"
  on public.studio_video_exports for delete
  using (
    (business_id is null and owner_id = auth.uid())
    or (
      business_id is not null and exists (
        select 1
        from public.business_members bm
        where bm.business_id = studio_video_exports.business_id
          and bm.user_id = auth.uid()
          and bm.status = 'active'
          and bm.role in ('founder', 'administrator')
      )
    )
  );
