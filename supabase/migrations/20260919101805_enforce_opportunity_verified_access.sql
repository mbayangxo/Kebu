-- Opportunity OS access is derived from server-reviewed Afrique ID status
-- (lib/entitlements/african-opportunity-access.ts derives it live from
-- afrique_ids on every read and performs no entitlement write of its own —
-- there is no separate account_entitlements projection table in this schema;
-- an earlier design for one (archived migration 062) was never promoted into
-- the canonical set and this migration's now-removed opening lines were the
-- last trace of it, referencing a table that was never created here and
-- broke a from-scratch replay of the canonical migrations).

drop policy if exists "Anyone can read opportunities" on public.opportunities;
drop policy if exists "Only service role can insert/update opportunities" on public.opportunities;
drop policy if exists "Only service role can update opportunities" on public.opportunities;

revoke all on public.opportunities from anon;
revoke insert, update, delete on public.opportunities from authenticated;
grant select on public.opportunities to authenticated;

create policy "Verified indigenous users read opportunities"
  on public.opportunities
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.afrique_ids aid
      where aid.user_id = (select auth.uid())
        and aid.eligibility_status = 'verified'
        and aid.identity_type = 'indigenous'
    )
  );

drop policy if exists "Users can manage their own saved opportunities" on public.saved_opportunities;
create policy "Verified users manage own saved opportunities"
  on public.saved_opportunities
  for all
  to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.afrique_ids aid
      where aid.user_id = (select auth.uid())
        and aid.eligibility_status = 'verified'
        and aid.identity_type = 'indigenous'
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.afrique_ids aid
      where aid.user_id = (select auth.uid())
        and aid.eligibility_status = 'verified'
        and aid.identity_type = 'indigenous'
    )
  );
