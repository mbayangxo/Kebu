create table public.studio_ai_media_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  request_key uuid not null,
  fingerprint text not null,
  kind text not null check (kind in ('image', 'video', 'model')),
  state text not null default 'submitting' check (state in ('submitting', 'uncertain', 'queued', 'running', 'succeeded', 'failed')),
  provider_request_id text,
  result_url text,
  created_at timestamptz not null default now(),
  unique (owner_id, request_key)
);
create index studio_ai_media_jobs_created on public.studio_ai_media_jobs(created_at);
alter table public.studio_ai_media_jobs enable row level security;
revoke all on public.studio_ai_media_jobs from public, anon, authenticated;
grant select, insert, update on public.studio_ai_media_jobs to service_role;

-- Serialize reservations across server instances before any provider call.
create function public.reserve_studio_ai_media_job(p_owner uuid, p_key uuid, p_kind text, p_fingerprint text, p_limit integer)
returns table(job_id uuid, is_new boolean)
language plpgsql set search_path = '' as $$
declare existing public.studio_ai_media_jobs%rowtype;
begin
  perform pg_catalog.pg_advisory_xact_lock(351724801);
  select * into existing from public.studio_ai_media_jobs where owner_id = p_owner and request_key = p_key;
  if found then
    if existing.fingerprint <> p_fingerprint then
      raise exception 'Request key already used for different media' using errcode = '23505';
    end if;
    return query select existing.id, false;
    return;
  end if;
  if p_limit is null or p_limit not between 1 and 30 or (
    select count(*) from public.studio_ai_media_jobs where created_at >= now() - interval '24 hours'
  ) >= p_limit then
    raise exception 'Daily generation limit reached' using errcode = 'P0001';
  end if;
  insert into public.studio_ai_media_jobs(owner_id, request_key, kind, fingerprint)
    values (p_owner, p_key, p_kind, p_fingerprint) returning id into existing.id;
  return query select existing.id, true;
end;
$$;
revoke all on function public.reserve_studio_ai_media_job(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_studio_ai_media_job(uuid, uuid, text, text, integer) to service_role;
notify pgrst, 'reload schema';
