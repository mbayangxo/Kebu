# KEBU independence and creation audit — December 11, 2026

## Independence gates

TAKK `main` was inspected at `726a913c9cafb98ab0c62ad23ad7c680e785d6d1`. Three local HTTP lifecycle tests also passed on the available TAKK checkout `e096d25`. Private static hosting, revisions, restart, encrypted recovery and asset integrity have local evidence. TAKK `qa/k-direction-browser-replay-nov29` at `03f7238` additionally records two K-Direction Node-build browser replays, static publish and same-address restore, and anonymous denial. This is not evidence of a hosted TAKK Node runtime, a signed export from a genuine Builder project deployed to it, or a complete KEBU replacement for Vercel and hosted Supabase.

| Gate | Next proof |
|---|---|
| TAKK hosts a first-party website | Use K-Direction as the authorized pilot. Serve an exact export at a private HTTPS address, verify a project outsider cannot open it, and demonstrate publish, asset integrity, logs, restart and rollback at the same address. |
| TAKK hosts KEBU itself | Run the Next.js server against a nonproduction database with portable settings. Replace Vercel-specific domain attachment and TLS, scheduled jobs, routing and observability; validate each journey before traffic moves. Public execution of arbitrary customer code is a separate workload. |
| TAKK Base replaces hosted Supabase | Use Postgres under TAKK control. Rehearse migrations, identity and session migration, policy isolation, REST/RPC compatibility or adapters, file storage and signed URLs, realtime and job execution on an isolated copy. Verify backup restore, tenant isolation and a reversible cutover before switching production. |

One provider going away is a different milestone from no longer needing a third-party infrastructure vendor. TAKK can own the product and control plane even during a private Railway pilot; neither pilot nor TAKK Base requires customers to manage provider accounts once those services are operational. Keep production in place until replacements pass the gates.

## Creator surfaces

- Yande: the general assistant uses the existing server-side AI gateway and Kebu account, with bounded recent turns during a chat session and retryable failures. A configured provider is required. This release adds no live web/places search, saved conversation library or user-authorized publishing actions.
- Kebu Code: private HTML/CSS/JS workspace, file proposals and diff review, revisioned save, static preview, exports and an owned-store connection are present. A broader builder still needs a known-good first-party app template with account, data, tests and a signed release to TAKK; customer code execution remains separate.
- Builder: the prior private release has local desktop/tablet/phone edit, history, reload and publish evidence. Verify typography controls across legacy and native sections and both creation paths before claiming complete parity. Studio owns social artwork, video and brand assets. The existing scheduler records planned posts; external delivery adapters do not yet establish social publishing.
- Use a weekly Studio content board as the next distinct creator workflow: private team drafts linked to assets, date/channel, review state, export or handoff, and clear posting status. Keep the social publishing integration separate until provider evidence exists.
