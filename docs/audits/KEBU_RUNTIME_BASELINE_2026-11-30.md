# Independent Kebu runtime baseline — 2026-11-30

Exact candidate: `addacd26a5878504911567832db18633089f727a` from `work/kebu-completion-audit-oct13`. Audit-only branch; no competing implementation or production mutation. Certification remains open.

| Gate | Result |
|---|---|
| Local regression | Vitest 7,232 passed, 544 skipped; 501 files passed, 81 skipped. TypeScript returned without diagnostics. Migration hygiene found 161 unique canonical migrations. No independent full build/lint certification in this run. |
| Checkout baseline | Targeted payment, shop and Kebu Code suite with Chromium executable configured: 323 passed, 82 skipped. These are component, fixture and local checks, not an external payment receipt. |
| Hosting | Vercel `dpl_8WjgcBDxrSNEtXedySkQj25U1Ys1` READY, staging target, exact candidate SHA. Protected fetch returned HTTP 200 for homepage, login, App Store and health endpoint. This did not sign into the application or click through an order. |
| Database | Supabase `skqnxyaeimvbyrmdfzvk` ACTIVE_HEALTHY. Read-only SQL confirms RLS flags for projects, website_assets, website_versions, shop_orders, business_members and kebu_code_workspaces. Flags do not establish effective permissions, storage policies or that the deployment points at this project. |
| Staging binding blocker | `/api/health/supabase-config` returned HTTP 200 but `ok:false`, URL configured, both key roles invalid. The helper recognizes JWT role claims only; it cannot distinguish an unsupported key format from invalid credentials, and the endpoint does not attest the Supabase project ref. Do not rotate credentials or post checkout requests based on that signal alone. |
| TAKK | Existing K-Direction local replay (TAKK evidence commit 03f7238) remains valid. Deployment preflight in the available TAKK checkout reports not ready: no approved database endpoint/trusted host adapter configured, and required path/signing/key settings absent. No scoped Railway staging service or hosted rollback verified; no resources provisioned. AI Hub development is separate. |

## Next acceptance, in order

1. Attest the server-side staging project ref and checkout provider test mode without exposing credentials. Prove app sign-in, storage access and separate user/workspace boundaries using synthetic QA data.
2. Open the named QA shop in Chromium on desktop/phone; add an item; verify quantity, pricing, fees and total; complete a test-provider payment; reconcile provider receipt to exactly one paid Kebu order; refund in test mode and verify provider success and Kebu record. Keep skips open and avoid duplicating Claude's webhook fix. For YANMAY, record kitchen transition separately on issue #24, without using a synthetic settlement as external payment proof.
3. Continue Builder certification from the consolidated candidate: manual and AI entry to the same editable document, autosave/recovery, motion and responsive art direction, private preview/publish and access checks. Add independent browser receipts per gate.
4. Bind one isolated approved TAKK staging target and run K-Direction at its provider HTTPS address: deploy, open on two devices, inspect logs, update, roll back at same URL. Keep production domains, customer apps and a homegrown database out until this passes.
