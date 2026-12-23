# Stage 1 completion checkpoint — 2026-12-23

This file marks a recoverable checkpoint. The branch `checkpoint/stage1-complete-2026-12-23`
is frozen at the commit this file is added on top of (`b61b6ae6`, the final state of
`work/kebu-creative-integration-candidate` before Stage 2 work begins) and will not be
force-pushed or rewritten. If Stage 2 work on `work/kebu-creative-integration-candidate`
or a successor branch needs to be reverted or compared against, start here.

## Full-repo regression gate (zero failures)

Run against the full canonical `supabase/migrations/` set and a local Supabase/GoTrue stack,
never hosted Kebu-QA:

| Check | Result |
| --- | --- |
| `migration:check` | 260 canonical migrations, clean |
| `tsc --noEmit` | 0 errors |
| `eslint` | 0 errors |
| `vitest run` (full suite) | **8,302 passed, 0 failed, 834 skipped, 766 files** |
| `next build` | exits 0 |

## Original 90-test acceptance suite: 88/90

| Bucket | Result | Status |
| --- | --- | --- |
| Builder database | 53/53 | Verified |
| Anonymous access | 1/1 | Verified |
| Marketplace integration | 10/10 | Verified |
| Authentication and isolation | 22/22 | Closed against a local Supabase/GoTrue stack (real JWTs, real PostgREST, real RLS) — never hosted Kebu-QA |
| Hosted security permissions | 2/2 | Same local-stack approach (service-role RLS bypass, SECURITY DEFINER checks) |
| Live AI providers | 0/2 | **Genuinely externally blocked** — needs a real paid provider credential, not configured, not added without authorization |
| **Total** | **88/90** | |

## Outstanding external verification requirements

None of these block this checkpoint; all require the founder's own action and are not
things further local engineering work can close:

1. **Vercel "Account is blocked" deployment status** — needs the founder's own Vercel
   dashboard access. The automatic deployment freeze (`scripts/vercel-ignore-build.mjs`)
   stays in place regardless.
2. **JOKO wallet-drain vulnerability** (JOKO's own production system, not Kebu's) — needs
   someone with real JOKO production access to confirm the containment patch actually
   deployed. Do not activate live JOKO payments until independently re-verified. See
   `docs/JOKO-SECURITY-REMEDIATION-HANDOFF.md`.
3. **Hosted/saved-project acceptance and real-device GPU/performance numbers** for the
   whole 3D Studio track — no local sandbox can verify this; needs a real hosted
   environment and real devices.
4. **Real TAKK API integration** — blocked on TAKK itself having no live hosted
   deployment yet to integrate against. See `docs/TAKK-RECONCILIATION-NOTE.md`.
5. **2 Live AI provider tests** — need a paid `ANTHROPIC_API_KEY`, not configured.

## What this checkpoint represents

Everything named in the Stage 1 directives across this session: Builder Core, the 3D
engine (geometry editing, rigging, skeletal animation, physics, morph targets, a
still-render button, flythrough video export, a drag-to-scrub timeline), the animation
engine, professional Studio completion (conversational layer editing, multi-track
reordering), Builder–Studio integration (including a real access-control fix), mobile
and tablet editing (confirmed already complete), all six Yandé AI creative-engine roles,
the 7 infrastructure admin consoles, usage-threshold enforcement, domain transfer,
the Vercel deployment freeze (including the `e2e-preview.yml` restriction), the TAKK
naming reconciliation, and three full branch-consolidation passes. Full narrative and
commit-by-commit evidence: `docs/KEBU_COMPLETION_REGISTRY.md` (sections 1–21) and the
consolidated completion report at
https://claude.ai/artifact/PWZH7QCid2nejiH9kYAXj9.

Stage 2 (the five flagship websites) builds from this checkpoint using the tools
verified complete here.
