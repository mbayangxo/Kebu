-- The thread row serializes all allocations. The batch primary key still prevents
-- reusing an assignment across offers, and cancelled assignments retain their history.
drop index public.askaan_current_assignment;
create index askaan_current_assignments on public.askaan_contract_batches(thread_id)
  where superseded_at is null;

create or replace function public.askaan_eligible_batches(p_thread uuid)
returns table (id uuid, code text, product text)
language sql stable security definer set search_path = '' as $$
  select b.id,b.batch_code,p.name
  from public.askaan_rfq_threads t
  join public.production_batches b on b.business_id=t.seller_business_id
  join public.project_products p on p.id=b.output_product_id
  join lateral (
    select m.quantity, m.unit from public.askaan_rfq_messages m where m.thread_id=t.id
      and m.kind in ('request','counter') order by m.round_number desc limit 1
  ) offer on b.planned_quantity <= offer.quantity - coalesce((
    select sum(existing.planned_quantity)
    from public.askaan_contract_batches a
    join public.production_batches existing on existing.id=a.batch_id
    where a.thread_id=t.id and a.superseded_at is null and existing.status <> 'cancelled'
  ),0) and lower(trim(b.unit_of_measure))=lower(trim(offer.unit))
  where t.id=p_thread and t.status='accepted' and b.status='planned'
    and public.business_has_capability(t.seller_business_id,'manufacturing')
    and exists (select 1 from public.business_members m where m.business_id=t.seller_business_id
      and m.user_id=auth.uid() and m.status='active' and m.role in ('founder','administrator','store_manager'))
    and exists (select 1 from public.askaan_production_reviews r where r.thread_id=t.id and r.action='release')
    and not exists (select 1 from public.askaan_contract_batches a where a.batch_id=b.id)
    and not exists (
      select 1 from public.askaan_contract_batches a
      join public.production_batches existing on existing.id=a.batch_id
      where a.thread_id=t.id and existing.output_product_id <> b.output_product_id
    )
$$;
revoke all on function public.askaan_eligible_batches(uuid) from public, anon, authenticated;

create or replace function public.askaan_factory_progress(p_thread uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  supplier uuid;
  phase text;
  options jsonb;
  agreed numeric;
  scheduled numeric;
  produced numeric;
  unit text;
begin
  select t.seller_business_id into supplier from public.askaan_rfq_threads t
    where t.id=p_thread and t.status='accepted'
    and exists (select 1 from public.askaan_production_reviews r where r.thread_id=t.id and r.action='release')
    and exists (select 1 from public.business_members m where m.user_id=auth.uid() and m.status='active'
      and m.business_id in (t.buyer_business_id,t.seller_business_id));
  if not found then return null; end if;
  select m.quantity,m.unit into agreed,unit
    from public.askaan_rfq_messages m where m.thread_id=p_thread
    and m.kind in ('request','counter') order by m.round_number desc limit 1;
  select coalesce(sum(b.planned_quantity) filter (where b.status <> 'cancelled'),0),
    coalesce(sum(b.actual_yield_quantity) filter (where b.status='completed'),0),
    case
      when bool_or(b.status='in_progress' and b.quality_reviews->-1->>'decision'='hold') then 'held'
      when bool_or(b.status='in_progress') then 'in_progress'
      when bool_or(b.status='planned') then 'planned'
      when count(*)=0 then 'awaiting_assignment'
      when bool_and(b.status='cancelled') then 'cancelled'
      when sum(b.planned_quantity) filter (where b.status='completed') < agreed then 'awaiting_assignment'
      when coalesce(sum(b.actual_yield_quantity) filter (where b.status='completed'),0) < agreed then 'short_yield'
      else 'completed'
    end into scheduled,produced,phase
    from public.askaan_contract_batches c join public.production_batches b on b.id=c.batch_id
    where c.thread_id=p_thread and c.superseded_at is null;
  if scheduled < agreed and public.business_has_capability(supplier,'manufacturing')
    and exists (select 1 from public.business_members m where m.user_id=auth.uid() and m.status='active'
      and m.business_id=supplier and m.role in ('founder','administrator','store_manager')) then
    select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('quantity',b.planned_quantity) order by e.code),'[]'::jsonb)
      into options from public.askaan_eligible_batches(p_thread) e join public.production_batches b on b.id=e.id;
  end if;
  return jsonb_build_object('phase',coalesce(phase,'awaiting_assignment'),'options',options,
    'agreed',agreed,'scheduled',scheduled,'produced',produced,'unit',unit);
end $$;

create or replace function public.askaan_assign_batch(p_thread uuid,p_batch uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare supplier uuid;
begin
  select t.seller_business_id into supplier from public.askaan_rfq_threads t
    where t.id=p_thread and t.status='accepted' and exists (
      select 1 from public.business_members m where m.user_id=auth.uid() and m.status='active'
      and m.business_id=t.seller_business_id and m.role in ('founder','administrator','store_manager')
    ) for update;
  if not found then raise exception 'Supplier access required' using errcode='42501'; end if;
  perform 1 from public.production_batches where business_id=supplier and id=p_batch for update;
  if not found or not exists (select 1 from public.askaan_eligible_batches(p_thread) e where e.id=p_batch) then
    raise exception 'No eligible batch';
  end if;
  update public.askaan_contract_batches c set superseded_at=clock_timestamp()
    where c.thread_id=p_thread and c.superseded_at is null
    and exists (select 1 from public.production_batches b where b.id=c.batch_id and b.status='cancelled');
  insert into public.askaan_contract_batches(batch_id,thread_id,assigned_by) values(p_batch,p_thread,auth.uid());
end $$;
