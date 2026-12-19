# Portfolio traffic and recovery

Run `node scripts/check-portfolio-hosting.mjs` from a network outside the app host. It sends six anonymous GETs, rejects redirects for review and exits nonzero for provider errors, network failures or a missing HTML response. A 200 response confirms reachability only. Check the actual project identity, content, navigation and authentication before declaring recovery.

The independent ChatGPT task is scheduled hourly. Keep GitHub Actions dispatch-only for manual diagnosis. Verify the first run and notification delivery. At 24 runs a day this is 144 HTTP checks per day across the portfolio. Use one monitor, not one per preview. During an outage, use the request IDs and provider status, then check the origin separately.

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

## TAKK public video origin

Use Node 24 and FFmpeg with libx264. Run the service on a separate host behind a TLS proxy. Give QA and production different hosts, Unix users, credentials, volumes and private state directories. Bind mounts for published files must be read-only and immutable. Never expose the root directly through the proxy. Only use trusted public releases. Keep press assets, incident evidence and drafts out of this origin.

1. On a packaging worker, run `bash infra/takk/package-vod.sh movie.mp4 /srv/qa/public house premiere-v1`. This creates single-rendition HLS and prints the assets array. Use a fresh release ID every time. Copy only approved output into the corresponding origin volume.
2. Use a private config like the following for a public MP4, or substitute the printed HLS array. The limit is the origin's own monthly request budget. Keep it constant within a UTC month.

```json
{"environment":"qa","root":"/srv/qa/public","database":"/srv/qa/private/media.sqlite","limit":10000,"assets":[{"business":"house","file":"trailer.mp4"}]}
```

3. Run `TAKK_STAGE=qa node infra/takk/media.mjs /etc/takk/qa.json`. Test /house/trailer.mp4 or /house/premiere-v1.m3u8 on loopback port 8311. Production requires TAKK_STAGE=production and matching production config on port 8310. Run one process per state volume. Stop and roll back the release manifest if playback fails.
4. Collect stdout media-budget events in the alert destination and monitor stderr separately. Run `node infra/takk/report.mjs /srv/qa/private/media.sqlite 2026-12` for monthly totals. Each segment, error and HEAD counts. Bytes exclude incomplete responses and headers. Cached edge hits never reach the origin. Use provider totals separately for billing. Thresholds fire on crossing, with no automatic delivery retries.
5. Run `node --test infra/takk/media.test.mjs` before release. Validate real playback on mobile and desktop and test alert delivery before traffic cutover.

## Persistent usage notifications

Run one worker per private ledger on Node 24. Use a separate host and webhook destination for each stage. Install the two takk-usage@ units under /etc/systemd/system and place the checkout in /opt/kebu. Give takk-meter-qa read-only access to the QA origin database. Keep the root-owned /etc/takk/qa/meter.env private. Set TAKK_STAGE=qa, MEDIA_DATABASE to the absolute origin database path, MEDIA_LIMIT to the same positive monthly request budget as the origin and TAKK_ALERT_URL to the approved HTTPS receiver. The production instance uses its own account, database and /etc/takk/production/meter.env.

After receiver approval, run `systemctl daemon-reload` and `systemctl enable --now takk-usage@qa.timer`. Inspect `journalctl -u takk-usage@qa.service` and verify receipt in QA before enabling production. Disable the timer to stop retries. Preserve its ledger. Empty snapshots are reported as missing. The worker polls the current UTC month. Reconcile the previous month's final snapshot with sync at rollover using its original allowance.

For edge data, feed a complete cumulative fixed-period NDJSON snapshot with a period field on every row matching the command. Example for a private QA ledger and illustrative budget only

```sh
node infra/takk/usage.mjs /srv/qa/private/edge.sqlite qa edge 2026-12 10000 sync < snapshot.ndjson
node infra/takk/usage.mjs /srv/qa/private/edge.sqlite qa edge 2026-12 10000 report
node infra/takk/usage.mjs /srv/qa/private/edge.sqlite qa edge 2026-12 10000 flush
```

Supply TAKK_ALERT_URL through a secret manager. Sync queues thresholds and attempts delivery when configured. Flush retries unsent events across periods. The receiver must deduplicate Idempotency-Key and return 2xx only after durable acceptance. Run one sender per ledger. Never combine rolling Vercel windows with these fixed-period counts. Do not treat a missing snapshot as zero or sum media and edge totals.
