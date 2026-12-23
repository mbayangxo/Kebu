-- Promotes two legacy migrations onto public.afrique_ids (created by
-- 20260919100500_afrique_id.sql, this session's own promotion): the
-- identity_type column (supabase/migrations_archive/legacy/
-- 037_african_id_aid_types.sql) and its RLS update-policy fix
-- (.../085_afrique_id_rls_identity_type.sql). Both were never promoted
-- before this; 20260919101805_enforce_opportunity_verified_access.sql
-- already reads afrique_ids.identity_type directly (confirmed by a real
-- from-scratch replay against a local Supabase CLI stack, which fails with
-- "column aid.identity_type does not exist" without the first of these).
--
-- The 085 fix is still needed and not superseded by any later canonical
-- migration: 20260919234857_prevent_afrique_id_self_verification.sql and
-- 20260919234936_restrict_afrique_id_reads_to_owner.sql only replace the
-- INSERT and SELECT policies respectively — neither touches the UPDATE
-- policy 085 fixes (the original policy blocked changing identity_type for
-- any row not already 'pending', which is the bug 085's own header
-- describes: "Could not save ID type." silently, for the
-- PATCH /api/me/afrique-id handler).

-- 037_african_id_aid_types.sql — product rename from "Afrique ID" to
-- "African ID (AID)"; identity_type: indigenous | visitor.
alter table public.afrique_ids
  add column if not exists identity_type text not null default 'visitor';

alter table public.afrique_ids
  drop constraint if exists afrique_ids_identity_type_check;

alter table public.afrique_ids
  add constraint afrique_ids_identity_type_check
  check (identity_type in ('indigenous', 'visitor'));

alter table public.afrique_ids
  drop constraint if exists afrique_ids_public_afrique_id_check;

alter table public.afrique_ids
  add constraint afrique_ids_public_afrique_id_check
  check (char_length(public_afrique_id) between 12 and 28);

comment on table public.afrique_ids is
  'African ID (AID) — personal identity on Kebu (not Kebu ID / business). identity_type: indigenous|visitor.';

comment on column public.afrique_ids.identity_type is
  'indigenous = Indigenous African person; visitor = visitor / non-indigenous account type.';

comment on column public.afrique_ids.public_afrique_id is
  'Public African ID string. New: AID-{CC}-01-XXXXXX (legacy AFRI-… still accepted).';

-- 085_afrique_id_rls_identity_type.sql — the UPDATE policy this session's
-- own 20260919100500_afrique_id.sql promotion created ("Users request
-- Afrique ID verification") required eligibility_status = 'pending' on the
-- resulting row, which blocked changing identity_type for a user whose
-- status is 'unverified', 'rejected', etc. New policy: users can update
-- their own row to any status that isn't admin-controlled (verified /
-- suspended / manual_review) — application routes enforce the actual
-- allowed transitions; this layer only prevents self-verification and
-- self-suspension.
drop policy if exists "Users request Afrique ID verification" on public.afrique_ids;
drop policy if exists "Users update own Afrique ID" on public.afrique_ids;

create policy "Users update own Afrique ID"
  on public.afrique_ids for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and eligibility_status not in ('verified', 'suspended', 'manual_review')
  );
