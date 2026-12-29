-- Ledger D26/D27 follow-up: a durable, cross-session identity/dedup
-- mechanism for the complimentary registration primitive
-- (20261226130000_complimentary_registrations.sql).
--
-- Gap this closes: that migration's primary key was (event_key,
-- receipt_digest), where `receipt` is a random secret the BROWSER
-- generates per submission. Two independent sessions submitting the
-- same identifying values (e.g. the same name, from two different
-- devices, or the same browser with storage cleared) got two
-- independent rows — there was no real identity, only a per-device
-- secret. "Reopen last pass" only worked via sessionStorage in that
-- same browser tab.
--
-- Fix: compute a deterministic identity_digest server-side from the
-- submitted field values themselves (never client-supplied), and make
-- (event_key, identity_digest) the real "one canonical row per
-- registrant" boundary. The random per-device receipt is kept — it is
-- still the private, unguessable bearer secret used for reopening/
-- verification (the already-audited property that the real secret
-- never appears on the visible pass is unchanged) — but it now LINKS to
-- a canonical registration via a side table instead of owning its own
-- row, so any number of devices that present the same identity converge
-- on one record rather than creating duplicates.
--
-- Generic across any business/event using this primitive (event_key is
-- this table's existing free-form tenant/capability scope, reused
-- unchanged) — nothing K-Direction-specific.

-- The original migration granted service_role only select/insert. This
-- migration's upsert-on-identity needs a real UPDATE for the case where
-- an already-canonical row is upserted again with byte-identical
-- `answers` (the only case a conflict on (event_key, identity_digest)
-- can occur, since the digest is deterministic over those exact
-- values) — PostgREST's upsert issues `ON CONFLICT DO UPDATE` (not DO
-- NOTHING) so it can still return the row via RETURNING.
grant update on public.complimentary_registrations to service_role;

alter table public.complimentary_registrations
  add column if not exists id uuid not null default gen_random_uuid();

alter table public.complimentary_registrations
  add column if not exists identity_digest text;

-- Backfill rows written before this migration: derive the same
-- deterministic digest from their own stored answers, so pre-existing
-- passes keep resolving and immediately benefit from dedup too.
update public.complimentary_registrations r
  set identity_digest = encode(
    digest(
      r.event_key || '|' || coalesce((
        select string_agg(e.key || '=' || e.value, '&' order by e.key)
        from jsonb_each_text(r.answers) e
      ), ''),
      'sha256'
    ),
    'hex'
  )
  where identity_digest is null;

alter table public.complimentary_registrations
  alter column identity_digest set not null,
  add constraint complimentary_registrations_identity_digest_format
    check (identity_digest ~ '^[0-9a-f]{64}$');

-- Re-key: a surrogate id becomes the primary key, freeing
-- (event_key, identity_digest) to be the real uniqueness boundary
-- instead of (event_key, receipt_digest).
alter table public.complimentary_registrations drop constraint complimentary_registrations_pkey;
alter table public.complimentary_registrations add constraint complimentary_registrations_pkey primary key (id);
alter table public.complimentary_registrations
  add constraint complimentary_registrations_identity_unique unique (event_key, identity_digest);

create table public.complimentary_registration_receipts (
  event_key text not null check (length(event_key) between 1 and 80),
  receipt_digest text not null check (receipt_digest ~ '^[0-9a-f]{64}$'),
  registration_id uuid not null references public.complimentary_registrations(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_key, receipt_digest)
);
create index complimentary_registration_receipts_registration_idx
  on public.complimentary_registration_receipts (registration_id);

alter table public.complimentary_registration_receipts enable row level security;
-- Same default-deny posture as complimentary_registrations itself:
-- service-role only, never anon/authenticated — the API route is the
-- only writer/reader, same trust boundary already audited for the
-- parent table.
revoke all on public.complimentary_registration_receipts from public, anon, authenticated, service_role;
grant select, insert on public.complimentary_registration_receipts to service_role;

-- Every row that existed before this migration already had its own
-- valid receipt_digest (that was the old primary key, still present on
-- this table at this point in the migration) — carry each over as that
-- registration's first linked receipt, BEFORE dropping the column,
-- so no previously issued pass, QR code or downloaded PDF stops
-- resolving.
insert into public.complimentary_registration_receipts (event_key, receipt_digest, registration_id)
  select event_key, receipt_digest, id from public.complimentary_registrations
  on conflict (event_key, receipt_digest) do nothing;

-- receipt_digest on this table is now redundant — which secrets resolve
-- to which registration lives in the receipts table above, where one
-- registration can have many receipts (one per device that has ever
-- proven the same identity).
alter table public.complimentary_registrations drop constraint if exists complimentary_registrations_receipt_digest_check;
alter table public.complimentary_registrations drop column receipt_digest;
