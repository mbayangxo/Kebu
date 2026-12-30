-- Keep the public reference independent of the bearer receipt.
-- The original Studio migration shares its timestamp with the registration identity migration.
alter table public.complimentary_registrations
  add column if not exists verification_id uuid not null default gen_random_uuid(),
  add column if not exists revoked_at timestamptz;

create unique index if not exists complimentary_registration_public_verification_uidx
  on public.complimentary_registrations (verification_id);
