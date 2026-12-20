-- Keep the decision log on the same locked row used by complete_production_batch.
-- Existing batches remain eligible until explicitly held. No new client table grants.
alter table public.production_batches
  add column quality_reviews jsonb not null default '[]'::jsonb,
  add constraint production_batch_quality_hold check (
    status <> 'completed' or (quality_reviews -> -1 ->> 'decision') is distinct from 'hold'
  );

create function public.review_production_batch(
  p_business uuid, p_batch uuid, p_revision integer, p_decision text, p_reason text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  batch public.production_batches;
  reviewer uuid := auth.uid();
  reason text := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  if not exists (
    select 1 from public.business_members m where m.business_id = p_business
      and m.user_id = reviewer and m.status = 'active'
      and m.role in ('founder','administrator','store_manager')
  ) or public.business_has_capability(p_business,'manufacturing') is not true then
    raise exception 'Manufacturing access required.' using errcode = '42501';
  end if;
  select * into batch from public.production_batches
    where id = p_batch and business_id = p_business for update;
  if not found or batch.status <> 'in_progress' then
    raise exception 'An active batch is required.';
  end if;
  if p_revision is distinct from jsonb_array_length(batch.quality_reviews) then
    raise exception 'Review changed. Reload the batch.' using errcode = '40001';
  end if;
  if p_decision is distinct from (case when batch.quality_reviews -> -1 ->> 'decision' = 'hold'
      then 'release' else 'hold' end) or reason is null or length(reason) not between 5 and 500 then
    raise exception 'Invalid decision or reason.';
  end if;
  update public.production_batches set quality_reviews = quality_reviews ||
    jsonb_build_array(jsonb_build_object('decision',p_decision,'reason',reason,
      'reviewer',reviewer,'at',clock_timestamp()))
    where id = p_batch and business_id = p_business;
  return p_revision + 1;
end $$;

-- Reuse the original list's role and entitlement checks in a single snapshot.
create function public.manufacturing_reviewed_batches(p_business uuid)
returns setof jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(l) || jsonb_build_object('reviews', b.quality_reviews)
  from public.manufacturing_batch_list(p_business) l
  join public.production_batches b on b.id = l.id and b.business_id = p_business
  where public.business_has_capability(p_business, 'manufacturing')
  order by l.batch_date desc, l.created_at desc, l.id
$$;
revoke all on function public.review_production_batch(uuid,uuid,integer,text,text),
  public.manufacturing_reviewed_batches(uuid) from public, anon;
grant execute on function public.review_production_batch(uuid,uuid,integer,text,text),
  public.manufacturing_reviewed_batches(uuid) to authenticated;

-- One aggregate for all authorized companies. No supplied user or parent identifier.
create function public.manufacturing_portfolio()
returns jsonb language sql stable security definer set search_path = '' as $$
  with permitted as (
    select distinct m.business_id from public.business_members m
    where m.user_id = (select auth.uid()) and m.status = 'active'
      and m.role in ('founder','administrator','store_manager')
      and public.business_has_capability(m.business_id, 'manufacturing')
  ), counts as (
    select p.business_id,
      count(b.id) filter (where b.status = 'planned') as planned,
      count(b.id) filter (where b.status = 'in_progress') as running,
      count(b.id) filter (where b.status = 'in_progress'
        and b.quality_reviews -> -1 ->> 'decision' = 'hold') as held
    from permitted p left join public.production_batches b
      on b.business_id = p.business_id and b.status in ('planned','in_progress')
    group by p.business_id
  )
  select coalesce(jsonb_object_agg(business_id, jsonb_build_object(
    'planned', planned, 'running', running, 'held', held)), '{}'::jsonb) from counts
$$;
revoke all on function public.manufacturing_portfolio() from public, anon;
grant execute on function public.manufacturing_portfolio() to authenticated;
