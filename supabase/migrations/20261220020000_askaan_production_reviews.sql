-- Versioned, append-only decisions on accepted offers. No inventory or payment writes.
create table public.askaan_production_reviews (
  thread_id uuid not null references public.askaan_rfq_threads(id) on delete cascade,
  revision integer not null check (revision > 0),
  item text not null check (item in ('sample','artwork','handoff')),
  action text not null check (action in ('request','submit','revise','approve','release')),
  note text not null check (length(note) between 5 and 500),
  business_id uuid not null references public.businesses(id),
  actor uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  primary key (thread_id, revision)
);
alter table public.askaan_production_reviews enable row level security;
revoke all on public.askaan_production_reviews from public, anon, authenticated;
grant select (thread_id, revision, item, action, note, business_id, recorded_at)
  on public.askaan_production_reviews to authenticated;
create policy askaan_review_parties on public.askaan_production_reviews
  for select to authenticated using (exists (
    select 1 from public.askaan_rfq_threads t where t.id = thread_id and t.status = 'accepted'
  ));

create function public.askaan_review_production(
  p_thread uuid, p_revision integer, p_item text, p_action text, p_note text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  deal public.askaan_rfq_threads;
  who uuid := auth.uid();
  party uuid;
  current_revision integer;
  previous text;
  detail text := regexp_replace(p_note, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  select * into deal from public.askaan_rfq_threads t
    where t.id = p_thread and t.status = 'accepted' and exists (
      select 1 from public.business_members m where m.user_id = who and m.status = 'active'
        and m.business_id in (t.buyer_business_id,t.seller_business_id)
    ) for update;
  if not found then
    raise exception 'Accepted offer unavailable' using errcode = '42501';
  end if;
  party := case when p_action = 'submit' then deal.seller_business_id else deal.buyer_business_id end;
  if not exists (select 1 from public.business_members m where m.business_id = party
      and m.user_id = who and m.status = 'active' and m.role in ('founder','administrator','store_manager')) then
    raise exception 'Manager permission required' using errcode = '42501';
  end if;
  select coalesce(max(revision),0) into current_revision
    from public.askaan_production_reviews where thread_id = p_thread;
  if p_revision is distinct from current_revision then
    raise exception 'Review changed' using errcode = '40001';
  end if;
  if detail is null or length(detail) not between 5 and 500 then
    raise exception 'Review note required' using errcode = '22023';
  end if;
  if exists (select 1 from public.askaan_production_reviews where thread_id=p_thread and item='handoff') then
    raise exception 'Already released';
  end if;
  if p_item = 'handoff' and p_action = 'release' then
    if current_revision = 0 or exists (
      select 1 from (
        select distinct on (item) action from public.askaan_production_reviews
        where thread_id = p_thread order by item, revision desc
      ) latest where latest.action <> 'approve'
    ) then raise exception 'Approvals outstanding'; end if;
  elsif p_item in ('sample','artwork') then
    select action into previous from public.askaan_production_reviews
      where thread_id = p_thread and item = p_item order by revision desc limit 1;
    if (case
      when previous is null or previous = 'approve' then p_action = 'request'
      when previous in ('request','revise') then p_action = 'submit'
      when previous = 'submit' then p_action in ('approve','revise')
      else false end) is not true then raise exception 'Invalid review transition'; end if;
    if p_action in ('approve','revise') and exists (
      select 1 from public.askaan_production_reviews
        where thread_id=p_thread and item=p_item and revision=(
          select max(revision) from public.askaan_production_reviews where thread_id=p_thread and item=p_item
        ) and actor=who
    ) then raise exception 'Separate reviewer required' using errcode='42501'; end if;
  else raise exception 'Invalid review action'; end if;
  insert into public.askaan_production_reviews(thread_id, revision, item, action, note, business_id, actor)
    values (p_thread,current_revision+1,p_item,p_action,detail,party,who);
  return current_revision+1;
end $$;
revoke all on function public.askaan_review_production(uuid,integer,text,text,text) from public, anon;
grant execute on function public.askaan_review_production(uuid,integer,text,text,text) to authenticated;

-- Keep the current decision for both tracks even after a long revision cycle.
-- Security invoker preserves the caller's thread policy and column permissions.
create function public.askaan_production_history(p_thread uuid)
returns table (revision integer, item text, action text, note text, recorded_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with recent as (
    select r.revision, r.item, r.action, r.note, r.recorded_at
    from public.askaan_production_reviews r where r.thread_id=p_thread
    order by r.revision desc limit 100
  ), latest as (
    select distinct on (r.item) r.revision, r.item, r.action, r.note, r.recorded_at
    from public.askaan_production_reviews r where r.thread_id=p_thread
    order by r.item, r.revision desc
  )
  select * from recent union select * from latest order by revision desc
$$;
revoke all on function public.askaan_production_history(uuid) from public, anon;
grant execute on function public.askaan_production_history(uuid) to authenticated;
