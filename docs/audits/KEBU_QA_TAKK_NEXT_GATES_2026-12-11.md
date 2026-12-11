# KEBU checkout, TAKK and creator release gates

## Private checkout

The Vercel connector found a ready staging build at `0c64b6aed694ba3de39021798eb14e92f7017a91`. Its health endpoint confirms that the Supabase browser and server keys have the expected role formats; it does not establish which project the runtime uses. An independent read-only query against Kebu QA confirmed that its project, product, and order tables are reachable. No Stripe or Paystack test configuration was visible for Preview.

1. On an isolated protected release, verify the build SHA and the actual QA backend binding; run `node scripts/check-commerce-qa-env.mjs` with the candidate's environment.
2. Configure one provider sandbox only. For Stripe, use the sandbox API key and that environment's webhook signing secret. Confirm the provider reaches the registered test webhook without opening the private customer preview. Never change protection globally or reuse a production endpoint or secret.
3. Use a disposable QA merchant with stock. Compare expected subtotal, tax and total against the test payment; require exactly one paid order after retry, then issue a test refund in the provider and reconcile KEBU's order and seller balance. The existing KEBU refund screen records a provider refund rather than creating it.

## Private TAKK runtime

First reopen the K-Direction pilot at a private TAKK HTTPS address and repeat two revisions, outsider denial, logs, restart and same-address rollback. No live route is certified from the local replay. A provisioned and authorized private TAKK destination is needed for this step.

Build the transferable KEBU runtime in a clean checkout with `NEXT_PUBLIC_SUPABASE_URL` and `KEBU_TAKK_QA_BACKEND_ORIGIN` both set to the designated QA-only origin, the QA public build settings separately loaded, and run `node scripts/package-takk-runtime.mjs`. Transfer `.next/standalone` to the private Node runtime and start `server.js` behind the TAKK HTTPS proxy with the appropriate runtime QA configuration. The artifact includes runtime assets and does not require the Vercel adapter. Do not attach public domains, enable live money, or modify production DNS for this exercise.

Local verification: the complete standalone production build passed. With no Vercel runtime or live database, a temporary local HTTPS proxy served the login page and a bundled asset; anonymous editor access redirected to login. This verifies the packaging and proxy contract, not a hosted TAKK deploy or signed-in application acceptance.

On that private KEBU instance, prove an ordinary user can sign in, own a workspace, share with an authorized teammate, deny a stranger, upload and retrieve a private file, edit data and reload. Restore a backup into a separate instance and verify checksums and permissions. Repeat against an isolated test workspace backed by TAKK Base. The portable Node build does not replace managed Auth, Storage, REST/RPC, Realtime, or job scheduling by itself.

## Creator changes

- Yande chat can ask the existing AI provider to search the web and displays provider-returned sources. `YANDE_WEB_SEARCH_ENABLED=true` and an enabled provider workspace are required. Verify a live source-backed response, outage behavior, and spending in QA; no external accounts or publishing actions are enabled.
- Studio's weekly planning board keeps manual plans out of the delivery queue and distinguishes draft, review, approval, handoff, and manually recorded posting. Apply `20261211074527_studio_content_board.sql` only after the QA migration review. Verify with separate workspace administrator, member and outsider accounts before release.
- Builder typography acceptance requires separate claims for manual Builder and generated drafts, plus user creation, reload, and publication under real hosted identities. Local browser runs are evidence for their exact fixtures, not full certification.
