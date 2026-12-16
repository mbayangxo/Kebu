# Production test-data cleanup — prepared, NOT executed

**Prepared:** 2026-12-16 (read-only inspection of Kebu production `tnygqgcqlnlsmjpygrca`)
**Status:** awaiting owner approval. Run only after the Preview JOKO test is finished,
because the hidden test shop (`joko-e2e-test-20261215`) is reused for that test.

## Why these records are safe to remove

- They were all created on Dec 15–16 by Claude for checkout/JOKO testing.
- `shop_orders` has exactly **one** row in production, and it is the test order below.
- That order is **unpaid** (`payment_status = unpaid`, `amount_xof` null, no
  `joko_reference`, no provider payment). It has no wallet ledger, payouts, fulfillment,
  digital downloads, reservations, reviews, subscriptions or email receipts.
- The buyer is the fake "JOKO E2E Test Buyer" with test phone `+221770000000` and no email.
- Both test products are already hidden (`is_active = false`).
- Every table with a foreign key to these records was checked (about 100 relationships).
  Only the rows listed below reference them.

## Exact records (8 rows)

| # | Table | Row id | What it is |
|---|---|---|---|
| 1 | `shop_owner_notifications` | `26f1b050-3b64-46ea-9528-d3a3a7177253` | "New order · TEST — Concert Ticket" alert to May's account (unread) |
| 2 | `shop_payment_ledger_events` | `e4f0f905-6118-4545-8da9-131f3a94f52f` | `intent` event, rail joko, 100 XOF, never paid |
| 3 | `shop_order_items` | `9231fb03-bdd3-4113-9a7f-f639bbc2cf8a` | 1 × TEST — Concert Ticket |
| 4 | `shop_orders` | `3d313b40-3d11-49a9-9cb6-a37ef83cf869` | ORD-C11F-00002, pending/unpaid, May's project |
| 5 | `shop_customers` | `ceb4a6cb-4183-4d25-a22f-ae3a2533f236` | "JOKO E2E Test Buyer" profile on May's shop (1 order, 0 XOF) |
| 6 | `project_products` | `a1fbd60b-440a-40f9-a7cc-1d091665bf14` | "TEST — Concert Ticket (not for sale)" on May's project (hidden) |
| 7 | `deployments` | `e39b589b-91dd-4db6-bb0b-bd56144a4bc8` | Live record for hidden site `joko-e2e-test-20261215` |
| 8 | `projects` | `524455c1-7579-4ee4-8adf-893ed47c0f25` | "JOKO E2E TEST — delete after" (cascades its one product `bcc2c22d-…`) |

Not removed on purpose:
- **`shop_order_counters`** for May's project (`next_n = 3`). Order numbers are never
  reused, so May's next real order will be ORD-C11F-00003. Resetting the counter could
  collide with numbers already shown to someone.
- The private schemas `backup_20261215` and `private.repo_migration_stage` (Dec 15
  migration audit trail) are a separate decision.

## SQL (one transaction; each delete must match exactly the expected row count)

```sql
begin;
delete from public.shop_owner_notifications where id = '26f1b050-3b64-46ea-9528-d3a3a7177253';   -- expect 1
delete from public.shop_payment_ledger_events where id = 'e4f0f905-6118-4545-8da9-131f3a94f52f'; -- expect 1
delete from public.shop_order_items where id = '9231fb03-bdd3-4113-9a7f-f639bbc2cf8a';           -- expect 1
delete from public.shop_orders where id = '3d313b40-3d11-49a9-9cb6-a37ef83cf869'
  and payment_status = 'unpaid' and joko_reference is null;                                       -- expect 1
delete from public.shop_customers where id = 'ceb4a6cb-4183-4d25-a22f-ae3a2533f236'
  and phone = '+221770000000';                                                                    -- expect 1
delete from public.project_products where id = 'a1fbd60b-440a-40f9-a7cc-1d091665bf14' and is_active = false; -- expect 1
delete from public.deployments where id = 'e39b589b-91dd-4db6-bb0b-bd56144a4bc8'
  and subdomain = 'joko-e2e-test-20261215';                                                        -- expect 1
delete from public.projects where id = '524455c1-7579-4ee4-8adf-893ed47c0f25'
  and subdomain = 'joko-e2e-test-20261215';                                                        -- expect 1
commit;  -- roll back instead if any count differs
```

Any test orders created later by the Preview JOKO test will be added to this list,
with their ids, before approval is requested.
