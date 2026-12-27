-- Private binary originals plus append-only decisions under the existing board.
-- Storage writes are server-mediated. No public URL or storage client grants.
insert into storage.buckets(id,name,public,file_size_limit)
values ('creative-references','creative-references',false,20971520);
create table public.creative_references (
  id uuid primary key default gen_random_uuid(),
  board_id uuid not null references public.studio_creative_director_boards(id) on delete restrict,
  creator_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  kind text not null check (kind in ('original','frame','moodboard','approved','rejected','instruction','decision')),
  notes text not null check (length(notes) <= 4000),
  filename text check (length(filename) between 1 and 200),
  bytes integer check (bytes between 1 and 20971520),
  digest text check (digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  check ((filename is null and bytes is null and digest is null and length(btrim(notes)) > 0)
    or (filename is not null and bytes is not null and digest is not null))
);
create index creative_references_board on public.creative_references(board_id,created_at desc);
alter table public.creative_references enable row level security;
revoke all on public.creative_references from public,anon,authenticated;
grant select on public.creative_references to authenticated;
grant select,insert,delete on public.creative_references to service_role;
create policy creative_references_board_read on public.creative_references for select to authenticated
using (exists (select 1 from public.studio_creative_director_boards b where b.id = board_id));
-- Existing broad policies for other assets must not make private originals readable.
create policy creative_references_private on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'creative-references') with check (bucket_id <> 'creative-references');
