# Portfolio traffic and recovery

Run `node scripts/check-portfolio-hosting.mjs` from a network outside the app host. It sends six anonymous GETs, rejects redirects for review and exits nonzero for provider errors, network failures or a missing HTML response. A 200 response confirms reachability only. Check the actual project identity, content, navigation and authentication before declaring recovery.

The GitHub workflow is scheduled hourly once present and enabled on the default branch. Until then the runner is manual. Verify Actions notifications and repository minutes before relying on it. At 24 runs a day this is 144 HTTP checks per day across the portfolio. Use one monitor, not one per preview. During an outage, use the request IDs and provider status, then check the origin separately.

## Request budget

Run `REQUEST_LIMIT=1000000 node scripts/request-budget.mjs < counts.ndjson` outside the site host. Replace the example limit with the operator-approved budget. Each input line represents one request or non-overlapping aggregate for one billing window.

```json
{"environment":"production","host":"www.maylecor.com","path":"/music","count":125}
{"environment":"preview","host":"preview.example","path":"/","count":20}
```

Feed only trusted, sanitized ingress logs. Strip credentials, private paths, user identifiers and query strings upstream. Include edge hits, errors and tests to match provider totals. Use production, preview, qa or unknown from deployment metadata. Do not combine client events and server access logs. Exit 1 means missing or invalid inputs. Exit 2 means at least one of 50, 70, 85, 95 or 100 percent was reached. The report is stateless. Alert on a change in the highest threshold, with a reset at the next window. No provider feed or notification channel is provisioned here.

Host and route labels approximate traffic attribution for the five public destinations. Assets on shared domains remain attributed to their serving host. These estimates must not be used as invoices. TAKK ingress should attach the resolved tenant and release from its verified routing table, record cache hits, origin requests, response bytes, video ranges and errors separately, and enforce separate preview and production resource budgets.

## Release checks

- Run browser tests locally or against isolated fixtures. Keep live probes minimal.
- Verify hashed static resources retain immutable caching and public artwork uses bounded browser reuse. Account pages, private data, HTML and gated downloads must never acquire public caching.
- Existing site worker caches are purged on worker activation. The new worker offers an offline message in place of replaying previously authorized pages. Videos use normal HTTP range handling.
- Before moving a domain to TAKK, verify TLS, tenant isolation, backup restore, traffic limits, load tests, cache invalidation, range playback and rollback on a private canary. Verify independent monitoring before the cutover.
