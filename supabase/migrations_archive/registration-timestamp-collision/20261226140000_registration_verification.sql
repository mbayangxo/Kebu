-- Public verification is independent of the private lookup receipt.
-- Existing registrations receive separate random references on migration.
alter table public.complimentary_registrations
  add column verification_id uuid not null default gen_random_uuid(),
  add column revoked_at timestamptz,
  add constraint complimentary_verification_unique unique (verification_id);
-- Keep existing service-only privileges. Scanning does not grant entrance or read access.
