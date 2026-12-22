-- Planning cards are intentionally separate from the automatic delivery queue.
create table public.studio_content_cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  caption text not null default '' check (char_length(caption) <= 2200),
  channel text not null check (channel in ('Instagram','Facebook','TikTok','YouTube','LinkedIn','X','Other')),
  planned_date date not null,
  design_id uuid references public.create_designs(id),
  video_id uuid references public.studio_video_projects(id),
  handoff text not null default '' check (char_length(handoff) <= 500),
  status text not null default 'draft' check (status in ('draft','review','approved','handoff','posted')),
  approved_by uuid references auth.users(id) on delete set null,
  posted_by uuid references auth.users(id) on delete set null,
  check (num_nonnulls(design_id, video_id) <= 1)
);
create index studio_content_cards_personal_date on public.studio_content_cards(owner_id, planned_date) where business_id is null;
create index studio_content_cards_business_date on public.studio_content_cards(business_id, planned_date) where business_id is not null;
alter table public.studio_content_cards enable row level security;

create policy studio_content_read on public.studio_content_cards for select to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_content_cards.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));
create policy studio_content_add on public.studio_content_cards for insert to authenticated
with check (owner_id = (select auth.uid()) and status = 'draft' and (business_id is null or exists (
  select 1 from public.business_members m where m.business_id = studio_content_cards.business_id and m.user_id = (select auth.uid()) and m.status = 'active')));
create policy studio_content_change on public.studio_content_cards for update to authenticated
using ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_content_cards.business_id and m.user_id = (select auth.uid()) and m.status = 'active'))
with check ((business_id is null and owner_id = (select auth.uid())) or exists (
  select 1 from public.business_members m where m.business_id = studio_content_cards.business_id and m.user_id = (select auth.uid()) and m.status = 'active'));

revoke all on public.studio_content_cards from public, anon, authenticated;
grant select on public.studio_content_cards to authenticated;
grant insert (owner_id,business_id,title,caption,channel,planned_date,design_id,video_id,handoff) on public.studio_content_cards to authenticated;
grant update (title,caption,channel,planned_date,design_id,video_id,handoff,status) on public.studio_content_cards to authenticated;

create function public.guard_studio_content_card() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.design_id is distinct from old.design_id or new.video_id is distinct from old.video_id then
    if new.design_id is not null and not exists (select 1 from public.create_designs d where d.id = new.design_id and d.business_id is not distinct from new.business_id and (new.business_id is not null or d.owner_id = new.owner_id)) then
      raise exception 'Artwork does not belong to this workspace' using errcode = '23514';
    end if;
    if new.video_id is not null and not exists (select 1 from public.studio_video_projects v where v.id = new.video_id and v.business_id is not distinct from new.business_id and (new.business_id is not null or v.owner_id = new.owner_id)) then
      raise exception 'Video does not belong to this workspace' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if (old.status <> 'draft' or new.status <> 'draft') and
       row(new.title,new.caption,new.channel,new.planned_date,new.design_id,new.video_id,new.handoff) is distinct from
       row(old.title,old.caption,old.channel,old.planned_date,old.design_id,old.video_id,old.handoff) then
      raise exception 'Only drafts can be edited' using errcode = '23514';
    end if;
    if new.status <> old.status then
      if not ((old.status = 'draft' and new.status = 'review') or (old.status = 'review' and new.status in ('draft','approved'))
          or (old.status = 'approved' and new.status = 'handoff') or (old.status = 'handoff' and new.status = 'posted')) then
        raise exception 'Invalid board transition' using errcode = '23514';
      end if;
      if new.status = 'approved' then
        if new.business_id is not null and not exists (select 1 from public.business_members m where m.business_id = new.business_id and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder','administrator')) then
          raise exception 'Only a workspace administrator can approve' using errcode = '42501';
        end if;
        new.approved_by := auth.uid();
      elsif new.status = 'posted' then
        new.posted_by := auth.uid();
      end if;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_studio_content_card() from public;
create trigger guard_studio_content_card before insert or update on public.studio_content_cards for each row execute function public.guard_studio_content_card();
