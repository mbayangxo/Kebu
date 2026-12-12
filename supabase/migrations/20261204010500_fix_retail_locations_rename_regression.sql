-- Root-cause fix for a regression introduced by Slice 0's
-- 20261204000000_business_locations_reconciliation.sql: `alter table
-- public.retail_locations rename to business_locations` correctly keeps
-- every FOREIGN KEY, CHECK, VIEW and RLS POLICY working (those bind to the
-- table's OID at creation time, not its name), but it does NOT fix the four
-- functions below, whose bodies reference `public.retail_locations` BY NAME
-- in ordinary SQL text. A function body is re-resolved against the catalog
-- by name on each (re-)plan, not bound to an OID the way a policy/FK is, so
-- every one of these has been silently broken ("relation
-- public.retail_locations does not exist") since that migration ran —
-- retail checkout device lookup, kitchen device lookup, and (critically)
-- `retail_set_menu_item`, the function this slice's Product Gate check
-- needs to extend. Discovered while reading this exact code for Slice 2
-- (Recipe Lab + Product Gate); per docs/product's "stop and repair broken
-- dependencies before stacking new slices" this is fixed here, as its own
-- root-cause commit, before anything new is layered on top of it. Pure
-- identifier fix — no behavior change beyond "it now actually runs."
-- retail_set_menu_item itself is fixed directly in
-- 20261204020000_recipe_lab_and_product_gate.sql (which already needed to
-- CREATE OR REPLACE it for the Product Gate check), not duplicated here.

create or replace function public.retail_checkout_device(tenant uuid, fingerprint text, mode text)
returns public.retail_devices language plpgsql stable security definer set search_path='' as $$
declare device public.retail_devices;
begin
  select d.* into device from public.retail_devices d join public.business_locations l on l.id=d.location_id
  where d.business_id=tenant and d.credential_hash=fingerprint and d.revoked_at is null and l.active and d.kind=mode;
  if not found or mode not in ('register','kiosk') then raise exception 'Device access denied' using errcode='42501'; end if;
  if mode='register' and not exists (
    select 1 from public.business_members m where m.business_id=tenant and m.user_id=(select auth.uid()) and m.status='active'
    and (m.role in ('founder','administrator') or exists (
      select 1 from public.retail_staff_assignments a where a.location_id=device.location_id and a.user_id=m.user_id and a.capability='register'
    ))
  ) then raise exception 'Register access denied' using errcode='42501'; end if;
  return device;
end $$;
revoke all on function public.retail_checkout_device(uuid,text,text) from public,anon,authenticated;

create or replace function public.retail_device_is_active(target_business uuid, fingerprint text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.retail_devices d
      join public.business_locations l on l.id=d.location_id and l.active
      join public.business_members m on m.business_id=d.business_id
    where d.business_id=target_business and d.credential_hash=fingerprint and d.revoked_at is null
      and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','administrator')
  )
$$;
revoke all on function public.retail_device_is_active(uuid,text) from public, anon;
grant execute on function public.retail_device_is_active(uuid,text) to authenticated;

create or replace function public.retail_kitchen_location(tenant uuid, fingerprint text)
returns uuid language sql stable security definer set search_path='' as $$
  select d.location_id from public.retail_devices d
  join public.business_locations l on l.id=d.location_id and l.active
  join public.business_members m on m.business_id=d.business_id
  where d.business_id=tenant and d.credential_hash=fingerprint and d.revoked_at is null and d.kind='kitchen'
    and m.user_id=(select auth.uid()) and m.status='active'
    and (m.role in ('founder','administrator') or exists (
      select 1 from public.retail_staff_assignments a where a.location_id=d.location_id and a.user_id=m.user_id and a.capability='kitchen'
    ))
$$;
revoke all on function public.retail_kitchen_location(uuid,text) from public,anon,authenticated;

notify pgrst, 'reload schema';
