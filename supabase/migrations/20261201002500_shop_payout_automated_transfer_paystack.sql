-- Automated Shop payout transfers (Paystack), part 1: schema only.
--
-- Adds what lib/payments/paystack-transfer-adapter.ts needs to call Paystack's real
-- Transfers API for a saved bank_transfer destination:
--   bank_code              — Paystack's bank identifier (e.g. NGN NUBAN bank code).
--                            Required by POST /transferrecipient; the UI never
--                            collected this before, so it is nullable — existing
--                            saved accounts have none, and automated transfer simply
--                            refuses (falls back to the manual mark-paid flow) until
--                            a seller re-saves the account with a bank code.
--   paystack_recipient_code — cached Paystack transfer-recipient id, so we create a
--                            recipient once per saved account and reuse it instead
--                            of calling /transferrecipient on every payout attempt.
--
-- This migration does not enable anything by itself: the automated transfer code
-- path (lib/shop/automated-payouts.ts) is additionally gated by the
-- JOKO_AUTOMATED_PAYOUTS_ENABLED environment variable, which defaults to off. With
-- it off (the default), these columns simply stay null/unused and the existing
-- manual admin mark-paid/mark-failed flow is completely unchanged.

alter table public.linked_payout_accounts
  add column if not exists bank_code text,
  add column if not exists paystack_recipient_code text;

alter table public.linked_payout_accounts
  drop constraint if exists linked_payout_accounts_bank_code_format;
alter table public.linked_payout_accounts
  add constraint linked_payout_accounts_bank_code_format
  check (bank_code is null or bank_code ~ '^[A-Za-z0-9_-]{1,20}$');

alter table public.linked_payout_accounts
  drop constraint if exists linked_payout_accounts_paystack_recipient_code_format;
alter table public.linked_payout_accounts
  add constraint linked_payout_accounts_paystack_recipient_code_format
  check (paystack_recipient_code is null or char_length(paystack_recipient_code) <= 60);

comment on column public.linked_payout_accounts.bank_code is
  'Paystack bank code for this bank_transfer destination. Required only for the automated Paystack Transfers path (JOKO_AUTOMATED_PAYOUTS_ENABLED) — the manual mark-paid flow never reads this column.';
comment on column public.linked_payout_accounts.paystack_recipient_code is
  'Cached Paystack transfer-recipient code (POST /transferrecipient response) — created once, reused on every subsequent automated payout for this saved account.';

notify pgrst, 'reload schema';
