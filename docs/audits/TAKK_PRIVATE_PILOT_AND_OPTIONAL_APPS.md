# Private pilot before expansion

Provision one isolated Linux QA machine with encrypted persistent storage, private DNS and an operator-controlled network. No production credentials, records or domains. Run a trusted K-Direction build first, KEBU standalone second. Bind the application to 127.0.0.1 only. Use separate unprivileged service accounts. Run node scripts/takk-private-https.mjs under a supervisor with:

- TAKK_PRIVATE_ORIGIN: exact HTTPS origin including nonstandard port.
- TAKK_TLS_CERT and TAKK_TLS_KEY: absolute paths to server certificate chain and restricted key; TAKK_CLIENT_CA: dedicated QA client CA certificate, never a public CA bundle.
- TAKK_UPSTREAM_PORT: local application port. TAKK_BIND_ADDRESS defaults to loopback; use the private interface only. TAKK_HTTPS_PORT defaults to 8443.
- Verify with node --test scripts/test-takk-private-https.mjs using Node 24 and OpenSSL 3. This is an HTTP application gateway, not a WebSocket proxy. Keep provider callbacks separate; do not remove client authentication to enable webhooks.

Test outsider denial, revision A, revision B, restart, logs and rollback at one address. Then repeat with KEBU. Require independent identity, database policies, private files, jobs, real-time events and a separate backup restore. Block hosted Supabase and Vercel egress during acceptance. A compatible self-hosted stack still uses Supabase software; replacing the software itself is a separate milestone.

## Exchange backlog, no automatic enrollment

Install per workspace, then separately opt in to public profile creation, following, live participation, training use and payouts. Never publish an existing account or import contacts automatically. Removal must stop discovery and subscriptions; explain retained records and provide export.

- Publications: independent publisher workspaces for 111 and The African Supremacist. KEBU HQ manages verified publishers, role invitations, rights, complaints and audit history. Publisher editors control issues, flipbooks, low-data reading and optional RECT embeds.
- Museum: dated maps, empires, oral histories and language exhibits with sources, community review, disputed accounts and media permissions.
- Languages: separate learner, teacher and paid contributor flows. Start with real conversations and listening practice. Later offer scheduled video. Never train on lessons by default. Publish per-task rates, dialect, consent scope, review and appeal before submission. Monthly statements distinguish accepted earnings, adjustments and confirmed payouts.
- Halat, Friends and Live remain separately installable. Optional distinct personas, photos, follows, moderated rooms, reporting, blocking, and later creator earnings. One private payout identity; never expose links between personas.
