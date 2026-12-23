-- PREPARED, NOT APPLIED. Native AI generation infrastructure: real Postgres
-- wiring for raw media generation (text-to-image, image-to-video,
-- segmentation, upscale, audio — lib/studio/media-generation-contract.ts),
-- reusing public.creative_generation_runs (20261026001108_creative_generation_pipeline.sql)
-- instead of a parallel table, per the shape proposed and given visibility
-- in PR comments 7856294851/7856682171/7932261190.
--
-- This table is shared with the primary agent's "Build It For Me" work
-- (target_kind in 'builder'/'studio'). Every change below is additive —
-- new allowed target_kind/state values, a new branch in an existing
-- authorization function, and new functions scoped to the new target_kind
-- only — and changes nothing about how builder/studio rows behave. Still,
-- because the table is shared, this stays PREPARED, NOT APPLIED pending the
-- owner's release-gate approval, same as every other schema change in this
-- PR.
--
-- Two design findings, documented here because they refine (not reverse)
-- the original one-line proposal:
--
-- 1. lib/studio/media-job-store.ts's MediaJobDatabase/MediaJobTransaction
--    interface composes 7 separate async steps (lockActor, authorize,
--    findByRequest, lockJob, reserveBudget, insert, update) inside one
--    client-held transaction. Grepped the whole app for a raw `pg`
--    connection outside test harnesses — there is none; every real write
--    here goes through Supabase's REST/RPC layer, which cannot share a
--    transaction boundary across separate calls. Implementing
--    MediaJobTransaction with disconnected per-step RPCs would look atomic
--    without being atomic. So this rollout implements the higher-level
--    MediaJobStore interface directly (the one submitMediaJob() actually
--    calls) via one SECURITY DEFINER RPC per logical operation — the same
--    shape create_creative_generation/claim_creative_generation/
--    finish_creative_generation_stage already use for builder/studio.
--    MediaJobDatabase/MediaJobTransaction are left as unimplemented,
--    documented contract, not deleted.
--
-- 2. MediaJobRecord.reservedCents / MediaRequest.maxCostCents imply a
--    per-job cents cap against some account-level dollar budget, but the
--    only existing spend gate (reserve_account_ai_generation,
--    20261010134141_atomic_account_ai_reservations.sql) is a monthly
--    CALL-COUNT limiter with no notion of cents at all — there is no real
--    dollar ledger anywhere in this codebase. Building one is its own
--    substantial piece of work. Since no paid provider is ever actually
--    called here (hard constraint on this whole PR), this rollout reuses
--    the existing call-count gate (adds a 'media_generate' action) and
--    keeps reservedCents/maxCostCents stored but NOT enforced against a
--    ledger that doesn't exist — honest, not silently dropped and not
--    fake-enforced.
--
-- Verified locally against real PostgreSQL 16 (not PGlite): see
-- tests/studio/campaign-generation-media.db.test.ts (idempotent reserve,
-- request-key-reuse-with-different-input rejection, business-membership
-- authorization, and every state-machine guard on receipt/finish).

-- ── 1. Widen target_kind and state to cover media jobs ─────────────────────

alter table public.creative_generation_runs
  drop constraint if exists creative_generation_runs_target_kind_check;
alter table public.creative_generation_runs
  add constraint creative_generation_runs_target_kind_check
  check (target_kind in ('builder', 'studio', 'media'));

alter table public.creative_generation_runs
  drop constraint if exists creative_generation_runs_state_check;
alter table public.creative_generation_runs
  add constraint creative_generation_runs_state_check
  check (state in (
    'queued', 'working', 'awaiting_approval', 'ready', 'needs_attention',
    'needs_rebase', 'cancelled', 'accepted',
    -- MediaJobRecord's own state vocabulary (lib/studio/media-job-record.ts).
    -- 'queued' and 'cancelled' above are reused verbatim; these five are new.
    'reserved', 'submission_uncertain', 'running', 'succeeded', 'failed'
  ));

-- ── 2. Authorization: a media job's target_id is a business_id ─────────────
-- Raw media generation has no single owning document the way a builder
-- project or a Studio design does — MediaRequest.projectId is a flexible,
-- caller-supplied hint (Builder website, Studio design, video or campaign),
-- not one fixed table. The one authorization boundary every media request
-- always has is MediaRequest.businessId, and this codebase's established
-- pattern everywhere else in this PR is "active business_members row" for
-- exactly this kind of boundary — so target_id = business_id for 'media'.

create or replace function private.can_generate_target(p_kind text, p_id uuid, p_actor uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
 select p_actor is not null and case when p_kind = 'builder' then
   exists(select 1 from public.projects where id = p_id and owner_id = p_actor and document_schema_version = 'kcd-1')
 when p_kind = 'studio' then exists(select 1 from public.create_designs d where d.id = p_id
   and (d.owner_id = p_actor or exists(select 1 from public.studio_design_collaborators c where c.design_id = d.id and c.user_id = p_actor and c.status = 'active' and c.role = 'editor'))
   and (d.business_id is null or exists(select 1 from public.business_members m where m.business_id = d.business_id and m.user_id = p_actor and m.status = 'active')))
 when p_kind = 'media' then
   exists(select 1 from public.business_members m where m.business_id = p_id and m.user_id = p_actor and m.status = 'active')
 else false end;
$$;
revoke all on function private.can_generate_target(text, uuid, uuid) from public, anon, authenticated;
grant execute on function private.can_generate_target(text, uuid, uuid) to service_role;

-- ── 3. Deterministic uuid: maps MediaRequest.requestKey (an opaque string
--      idempotency key, 16-128 chars) onto the uuid-typed request_key
--      column without widening that column's type for builder/studio rows.
--      Same string in → same uuid out, every time, so a retried request
--      with the same key finds the same row via the table's own unique
--      index, exactly like builder/studio already rely on for their uuid
--      request keys.

create or replace function private.deterministic_uuid(p_text text) returns uuid
language sql immutable as $$
 select (substring(h, 1, 8) || '-' || substring(h, 9, 4) || '-' || substring(h, 13, 4) || '-' ||
         substring(h, 17, 4) || '-' || substring(h, 21, 12))::uuid
 from (select encode(digest(p_text, 'sha256'), 'hex') as h) s;
$$;

-- ── 4. Extend the monthly call-count gate with a media action ──────────────
-- Unchanged logic, one more allowed p_action value.

create or replace function public.reserve_account_ai_generation(
  p_owner uuid, p_project uuid, p_id uuid, p_limit integer, p_action text
) returns boolean
language plpgsql security invoker set search_path = public, pg_temp as $$
declare v_count bigint;
begin
  if p_owner is null or p_id is null or p_limit is null or p_limit < 0
     or p_action is null or p_action not in ('website_ai_generate', 'website_ai_improve', 'studio_generate', 'media_generate') then
    raise exception 'Invalid reservation' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 391));
  if p_project is not null and not exists(select 1 from public.projects where id = p_project and owner_id = p_owner) then
    raise exception 'Site not found' using errcode = '42501';
  end if;
  if exists(select 1 from public.account_ai_usage_events where id = p_id) then return false; end if;
  select count(*) into v_count from public.account_ai_usage_events
    where owner_id = p_owner and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  if p_limit > 0 and v_count >= p_limit then return false; end if;
  insert into public.account_ai_usage_events(id, owner_id, project_id, action, meta)
    values(p_id, p_owner, p_project, p_action, jsonb_build_object('gateway', 'account-v1', 'state', 'reserved-attempt'));
  return true;
end$$;

-- ── 5. Media job lifecycle RPCs — one per MediaJobStore operation ──────────
-- service_role-only, matching create_creative_generation's convention:
-- called by server-side API route code acting on behalf of an already-
-- authenticated actor, never directly by a browser client.

create or replace function public.reserve_creative_generation_media(p_actor uuid, p_business uuid, p_provider text, p_request jsonb) returns public.creative_generation_runs
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.creative_generation_runs; v_key uuid; v_fingerprint text; v_max_cents integer;
begin
  if not private.can_generate_target('media', p_business, p_actor) then raise exception 'Target unavailable' using errcode = '42501'; end if;
  if p_provider is null or length(p_provider) < 1 or length(p_provider) > 128 then raise exception 'Invalid provider'; end if;
  if p_request->>'requestKey' is null or length(p_request->>'requestKey') < 16 then raise exception 'Invalid request key'; end if;
  v_max_cents := (p_request->>'maxCostCents')::integer;
  if v_max_cents is null or v_max_cents < 0 or v_max_cents > 100000 then raise exception 'Invalid budget'; end if;
  v_key := private.deterministic_uuid(p_actor::text || ':' || (p_request->>'requestKey'));
  v_fingerprint := encode(digest(p_request::text, 'sha256'), 'hex');
  insert into public.creative_generation_runs(actor_id, target_kind, target_id, request_key, state, phase, data)
    values(p_actor, 'media', p_business, v_key, 'reserved', 'generating',
      jsonb_build_object(
        'request', p_request, 'fingerprint', v_fingerprint, 'providerId', p_provider,
        'providerJobId', null, 'reservedCents', v_max_cents, 'outputs', jsonb_build_array(), 'costCents', null, 'error', null
      ))
    on conflict(actor_id, target_kind, target_id, request_key) do nothing;
  select * into r from public.creative_generation_runs where actor_id = p_actor and target_kind = 'media' and target_id = p_business and request_key = v_key;
  if r.data->>'fingerprint' is distinct from v_fingerprint then raise exception 'Request key already used for a different request' using errcode = '22023'; end if;
  return r;
end$$;
revoke all on function public.reserve_creative_generation_media(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.reserve_creative_generation_media(uuid, uuid, text, jsonb) to service_role;

create or replace function public.attach_creative_generation_media_receipt(p_id uuid, p_actor uuid, p_provider_job_id text, p_state text) returns public.creative_generation_runs
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.creative_generation_runs;
begin
  select * into r from public.creative_generation_runs where id = p_id and actor_id = p_actor and target_kind = 'media' for update;
  if not found then raise exception 'Job not found' using errcode = '42501'; end if;
  if r.state not in ('reserved', 'submission_uncertain') then raise exception 'Job cannot accept a receipt from this state' using errcode = '22023'; end if;
  if p_state not in ('queued', 'running') then raise exception 'Invalid receipt state'; end if;
  if p_provider_job_id is null or length(p_provider_job_id) < 1 or length(p_provider_job_id) > 512 then raise exception 'Invalid provider job id'; end if;
  update public.creative_generation_runs set state = p_state,
    data = jsonb_set(data, '{providerJobId}', to_jsonb(p_provider_job_id)),
    revision = revision + 1, updated_at = now()
  where id = p_id returning * into r;
  return r;
end$$;
revoke all on function public.attach_creative_generation_media_receipt(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.attach_creative_generation_media_receipt(uuid, uuid, text, text) to service_role;

-- A network failure after the provider call but before the receipt lands
-- locally is ambiguous: the job's reservation must be kept for
-- reconciliation, never silently retried as a fresh job (which would risk
-- a double charge once a real provider exists). No-ops once the job has
-- already left 'reserved', matching media-job-store.ts's own guard.
create or replace function public.mark_creative_generation_media_uncertain(p_id uuid, p_actor uuid) returns public.creative_generation_runs
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.creative_generation_runs;
begin
  select * into r from public.creative_generation_runs where id = p_id and actor_id = p_actor and target_kind = 'media' for update;
  if not found then raise exception 'Job not found' using errcode = '42501'; end if;
  if r.state <> 'reserved' then return r; end if;
  update public.creative_generation_runs set state = 'submission_uncertain', revision = revision + 1, updated_at = now()
  where id = p_id returning * into r;
  return r;
end$$;
revoke all on function public.mark_creative_generation_media_uncertain(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mark_creative_generation_media_uncertain(uuid, uuid) to service_role;

-- Completes a job once the provider's poll loop reports a terminal state
-- (MediaPoll's succeeded/failed/cancelled — lib/studio/media-generation-contract.ts).
-- Enforces the one budget check this infrastructure can honestly make today:
-- the provider's reported cost never exceeds what was reserved at job
-- creation (see finding 2 above re: no real dollar ledger yet).
create or replace function public.finish_creative_generation_media(p_id uuid, p_actor uuid, p_state text, p_outputs jsonb, p_cost_cents integer, p_error text) returns public.creative_generation_runs
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.creative_generation_runs;
begin
  select * into r from public.creative_generation_runs where id = p_id and actor_id = p_actor and target_kind = 'media' for update;
  if not found then raise exception 'Job not found' using errcode = '42501'; end if;
  if r.state not in ('queued', 'running') then raise exception 'Job cannot be finished from this state' using errcode = '22023'; end if;
  if p_state not in ('succeeded', 'failed', 'cancelled') then raise exception 'Invalid completion state'; end if;
  if p_state = 'succeeded' then
    if p_outputs is null or jsonb_typeof(p_outputs) <> 'array' or jsonb_array_length(p_outputs) = 0 then raise exception 'Succeeded job needs at least one output'; end if;
    if p_cost_cents is null or p_cost_cents < 0 or p_cost_cents > (r.data->>'reservedCents')::integer then raise exception 'Reported cost exceeds the reserved budget' using errcode = '22023'; end if;
  end if;
  update public.creative_generation_runs set state = p_state,
    data = jsonb_set(jsonb_set(data, '{outputs}', coalesce(p_outputs, '[]'::jsonb)), '{costCents}', coalesce(to_jsonb(p_cost_cents), 'null'::jsonb))
           || case when p_error is not null then jsonb_build_object('error', p_error) else '{}'::jsonb end,
    lease_token = null, lease_until = null,
    revision = revision + 1, updated_at = now()
  where id = p_id returning * into r;
  return r;
end$$;
revoke all on function public.finish_creative_generation_media(uuid, uuid, text, jsonb, integer, text) from public, anon, authenticated;
grant execute on function public.finish_creative_generation_media(uuid, uuid, text, jsonb, integer, text) to service_role;

-- Releases a claim's worker-concurrency lease without finishing the job or
-- touching its state — for when a poll reports the provider is still
-- working (queued/running): nothing to finish yet, but the next cron tick
-- should be free to poll again rather than waiting out the full lease
-- window. A no-op if the job has no lease (already released, or finished).
create or replace function public.release_creative_generation_media_lease(p_id uuid, p_actor uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.creative_generation_runs set lease_token = null, lease_until = null, updated_at = now()
  where id = p_id and actor_id = p_actor and target_kind = 'media';
end$$;
revoke all on function public.release_creative_generation_media_lease(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_creative_generation_media_lease(uuid, uuid) to service_role;

-- Picks up the next submitted-but-not-yet-complete media job (state 'queued'
-- or 'running' — the provider's own reported status, set by
-- attach_creative_generation_media_receipt, not something this function
-- changes) for a worker to poll, exactly as claim_creative_generation does
-- for builder/studio. Unlike that function, this one does NOT change
-- `state` on claim — state stays the provider's own signal; lease_token/
-- lease_until are purely the worker-concurrency guard, so two overlapping
-- cron ticks never poll the same job twice. A stale lease (a worker that
-- crashed or timed out mid-poll) is released so the next tick can retry —
-- never left stuck.
create or replace function public.claim_creative_generation_media(p_id uuid default null) returns public.creative_generation_runs
language plpgsql security definer set search_path = public, pg_temp as $$
declare r public.creative_generation_runs;
begin
  update public.creative_generation_runs set lease_token = null, lease_until = null, updated_at = now()
  where target_kind = 'media' and state in ('queued', 'running') and lease_until is not null and lease_until < now()
    and (p_id is null or id = p_id);

  select * into r from public.creative_generation_runs
  where target_kind = 'media' and state in ('queued', 'running') and lease_until is null and (p_id is null or id = p_id)
  order by created_at for update skip locked limit 1;
  if not found then return null; end if;

  if not private.can_generate_target('media', r.target_id, r.actor_id) then
    update public.creative_generation_runs set state = 'cancelled',
      data = jsonb_set(data, '{error}', '"Editing permission is no longer available."'),
      revision = revision + 1, updated_at = now()
    where id = r.id;
    return null;
  end if;

  update public.creative_generation_runs set lease_token = gen_random_uuid(), lease_until = now() + interval '110 seconds', updated_at = now()
  where id = r.id returning * into r;
  return r;
end$$;
revoke all on function public.claim_creative_generation_media(uuid) from public, anon, authenticated;
grant execute on function public.claim_creative_generation_media(uuid) to service_role;

notify pgrst, 'reload schema';

-- Rollback (restores the pre-rollout state exactly):
--
-- drop function if exists public.claim_creative_generation_media(uuid);
-- drop function if exists public.release_creative_generation_media_lease(uuid, uuid);
-- drop function if exists public.finish_creative_generation_media(uuid, uuid, text, jsonb, integer, text);
-- drop function if exists public.mark_creative_generation_media_uncertain(uuid, uuid);
-- drop function if exists public.attach_creative_generation_media_receipt(uuid, uuid, text, text);
-- drop function if exists public.reserve_creative_generation_media(uuid, uuid, text, jsonb);
-- drop function if exists private.deterministic_uuid(text);
-- create or replace function public.reserve_account_ai_generation(
--   p_owner uuid, p_project uuid, p_id uuid, p_limit integer, p_action text
-- ) returns boolean
-- language plpgsql security invoker set search_path = public, pg_temp as $$
-- declare v_count bigint;
-- begin
--   if p_owner is null or p_id is null or p_limit is null or p_limit < 0
--      or p_action is null or p_action not in ('website_ai_generate', 'website_ai_improve', 'studio_generate') then
--     raise exception 'Invalid reservation' using errcode = '22023';
--   end if;
--   perform pg_advisory_xact_lock(hashtextextended(p_owner::text, 391));
--   if p_project is not null and not exists(select 1 from public.projects where id = p_project and owner_id = p_owner) then
--     raise exception 'Site not found' using errcode = '42501';
--   end if;
--   if exists(select 1 from public.account_ai_usage_events where id = p_id) then return false; end if;
--   select count(*) into v_count from public.account_ai_usage_events
--     where owner_id = p_owner and created_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
--   if p_limit > 0 and v_count >= p_limit then return false; end if;
--   insert into public.account_ai_usage_events(id, owner_id, project_id, action, meta)
--     values(p_id, p_owner, p_project, p_action, jsonb_build_object('gateway', 'account-v1', 'state', 'reserved-attempt'));
--   return true;
-- end$$;
-- create or replace function private.can_generate_target(p_kind text, p_id uuid, p_actor uuid) returns boolean
-- language sql stable security definer set search_path = public, pg_temp as $$
--  select p_actor is not null and case when p_kind = 'builder' then
--    exists(select 1 from public.projects where id = p_id and owner_id = p_actor and document_schema_version = 'kcd-1')
--  when p_kind = 'studio' then exists(select 1 from public.create_designs d where d.id = p_id
--    and (d.owner_id = p_actor or exists(select 1 from public.studio_design_collaborators c where c.design_id = d.id and c.user_id = p_actor and c.status = 'active' and c.role = 'editor'))
--    and (d.business_id is null or exists(select 1 from public.business_members m where m.business_id = d.business_id and m.user_id = p_actor and m.status = 'active')))
--  else false end;
-- $$;
-- alter table public.creative_generation_runs drop constraint if exists creative_generation_runs_state_check;
-- alter table public.creative_generation_runs add constraint creative_generation_runs_state_check
--   check (state in ('queued', 'working', 'awaiting_approval', 'ready', 'needs_attention', 'needs_rebase', 'cancelled', 'accepted'));
-- alter table public.creative_generation_runs drop constraint if exists creative_generation_runs_target_kind_check;
-- alter table public.creative_generation_runs add constraint creative_generation_runs_target_kind_check
--   check (target_kind in ('builder', 'studio'));
