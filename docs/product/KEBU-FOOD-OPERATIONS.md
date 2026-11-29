# KEBU food operations · first vertical slice

YANMAY is the first design partner. KEBU owns the reusable software; YANMAY owns its company records, products and formulations. Do not hardcode the tenant, recipes, suppliers, prices, or currencies into the product.

| Slice | Current scope | Next verification or development |
| --- | --- | --- |
| Wholesale | Store owner saves a private price list and issues an email-bound invitation. Buyer creates or signs into their ordinary store account and enters the one-time code. The owner can cancel invitations and revoke buyers. | Verify owner and buyer journeys in a signed-in QA browser. Build versioned B2B product prices, minimum quantities and quotes before adding wholesale checkout. |
| Recipe Lab | Founder/cofounder can enter USD or XOF cost per kg, formulate in grams, scale a batch, save versions and re-cost at current prices. Yield, serving, packaging and contribution estimates are separate. | Pilot with YANMAY. Add effective-dated supplier invoice lines, pack conversions, purchase receipts and immutable actual lot costs. |
| Inventory | Next slice: stock movements backed by receipts, transfers, consumption and waste. | Use actual stock lots, expiry dates, location and recipe units. Connect purchasing and manufacturing after the movement ledger works. |
| Manufacturing | Planned: approved recipes, batch runs, yield, lot traceability and quality checks. | Separate read-only preparation sheets from restricted formulations. Add authenticated approval for release and recalls. |
| POS & kitchen | Separate release gate: payments/refunds need provider sandbox acceptance; unconfigured rails cannot move money. | Add register and kitchen workflow with retry-safe orders and offline recovery, then test against real pilot operations. |
| Workforce, finance, tax & AI | Future slices. | Start with structured records and integrations. AI can explain authorized company data; financial, compliance and safety actions require human approval. |

Wholesale prices are informational in this slice. Retail prices and checkout do not change. Serving cost is ingredients plus packaging divided over whole saleable servings; contribution excludes labor, taxes, payment fees and overhead. The UI uses manually entered current ingredient costs; no invoice imports, batch-cost history, or automatically converted currency values are implied.
