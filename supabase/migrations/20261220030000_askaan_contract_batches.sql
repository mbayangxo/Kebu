-- One live batch per released offer. Preserve the record of cancelled assignments.
create table public.askaan_contract_batches (
  batch_id uuid primary key references public.production_batches(id) on delete restrict,
  thread_id uuid not null references public.askaan_rfq_threads(id) on delete restrict,
  assigned_by uuid not null,
  assigned_at timestamptz not null default clock_timestamp(),
  superseded_at timestamptz
);
create unique index askaan_current_assignment on public.askaan_contract_batches(thread_id)
  where superseded_at is null;
alter table public.askaan_contract_batches enable row level security;
revoke all on public.askaan_contract_batches from public, anon, authenticated;

-- Private helper. Use only in authenticated security-definer calls below.
create function public.askaan_eligible_batches(p_thread uuid)
returns table (id uuid, code text, product text)
language sql stable security definer set search_path = '' as $$
  select b.id,b.batch_code,p.name
  from public.askaan_rfq_threads t
  join public.production_batches b on b.business_id=t.seller_business_id
  join public.project_products p on p.id=b.output_product_id
  join lateral (
    select m.quantity, m.unit from public.askaan_rfq_messages m where m.thread_id=t.id
      and m.kind in ('request','counter') order by m.round_number desc limit 1
  ) offer on b.planned_quantity=offer.quantity and lower(trim(b.unit_of_measure))=lower(trim(offer.unit))
  where t.id=p_thread and t.status='accepted' and b.status='planned'
    and public.business_has_capability(t.seller_business_id,'manufacturing')
    and exists (select 1 from public.business_members m where m.business_id=t.seller_business_id
      and m.user_id=auth.uid() and m.status='active' and m.role in ('founder','administrator','store_manager'))
    and exists (select 1 from public.askaan_production_reviews r where r.thread_id=t.id and r.action='release')
    and not exists (select 1 from public.askaan_contract_batches a where a.batch_id=b.id)
$$;
revoke all on function public.askaan_eligible_batches(uuid) from public, anon, authenticated;

create function public.askaan_factory_progress(p_thread uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  supplier uuid;
  phase text;
  options jsonb;
begin
  select t.seller_business_id into supplier from public.askaan_rfq_threads t
    where t.id=p_thread and t.status='accepted'
    and exists (select 1 from public.askaan_production_reviews r where r.thread_id=t.id and r.action='release')
    and exists (select 1 from public.business_members m where m.user_id=auth.uid() and m.status='active'
      and m.business_id in (t.buyer_business_id,t.seller_business_id));
  if not found then return null; end if;
  select case when b.status='in_progress' and b.quality_reviews->-1->>'decision'='hold' then 'held'
    when b.status='completed' and b.actual_yield_quantity < b.planned_quantity then 'short_yield'
    else b.status end into phase
    from public.askaan_contract_batches c join public.production_batches b on b.id=c.batch_id
    where c.thread_id=p_thread and c.superseded_at is null;
  if (phase is null or phase='cancelled') and public.business_has_capability(supplier,'manufacturing')
    and exists (select 1 from public.business_members m where m.user_id=auth.uid() and m.status='active'
      and m.business_id=supplier and m.role in ('founder','administrator','store_manager')) then
    select coalesce(jsonb_agg(to_jsonb(e) order by e.code),'[]'::jsonb)
      into options from public.askaan_eligible_batches(p_thread) e;
  end if;
  return jsonb_build_object('phase',coalesce(phase,'awaiting_assignment'),'options',options);
end $$;

create function public.askaan_assign_batch(p_thread uuid,p_batch uuid) returns void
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
revoke all on function public.askaan_factory_progress(uuid),public.askaan_assign_batch(uuid,uuid) from public,anon;
grant execute on function public.askaan_factory_progress(uuid),public.askaan_assign_batch(uuid,uuid) to authenticated;
