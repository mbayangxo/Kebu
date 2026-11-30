# Builder completion and certification
Status: OPEN. No gate is certified by this document. Feature expansion frozen.
Baseline: KEBU_RESUME_2026-10-20.md; reconcile newer remote commits before edits; preserve existing work and Mail ownership.

| Gate | Scope | Required evidence |
|---|---|---|
| 1 | Recovery and baseline | Inventory original 3B–3J requirements, 99-group register, all branches, migrations, unmerged work; exact SHA; clean checkout; current CI and hosted failure inventory |
| 2 | 3B–3C editor and document | Selection, drag, resize, layers, grouping, inline editing, autosave, undo/redo, recovery; native schema parity for manual and AI documents; browser save/reload and failure tests |
| 3 | 3D–3F creative engine | Independent responsive compositions, typography, masks, media, 3D, keyframes, scroll, interactive objects; desktop/tablet/phone and touch tests; reduced motion; visual and motion regression |
| 4 | 3G publishing | CMS, drafts, private previews, published parity, responsive asset variants, caching, domains, HTTPS, rollback; authenticated staging persistence and tenant isolation; verify required RPCs and RLS before migrations |
| 5 | 3H–3I YANDE | Brand Brain, Creative DNA, reference intelligence, Site Director; Build It Myself and Build It For Me use same editable document; real AI actions, error handling, screenshot review, distinct brand outputs |
| 6 | TAKK acceptance | Private K-Direction HTTPS deployment without Vercel runtime; real database read/write, runtime logs, release update, restart persistence, rollback at same URL, independent browser and access denial |
| 7 | 3J portfolio | May Lècor (Russian Behance animation reference, original content), K-Direction (label), DKLNS (management), NDAOAN House (video production), Major Good/MAZE (charity), OUEST and other original benchmarks. Recover approved designs; no hardcoded bypass; distinct creative identities; real interactions and applicable commerce/donations |
| 8 | Integrated certification | Shared identity, permissions, events, audit, Studio, Code, YANDE, Mail, Search, JOKKO and hosting interfaces; applicable real checkout/refund, security, performance, accessibility, browser journeys, deployment and rollback. Keep independent product gaps explicit. |

## Mandatory procedure per gate
1. Inspect existing implementation and classify each requirement as missing, broken, partial, verified or blocked. Never infer completion from code presence.
2. Repair root causes; reuse existing schema and services. Preserve original approved art direction.
3. Run typecheck, lint, unit/integration/database/RLS tests and production build on exact candidate SHA.
4. Run authenticated browser journeys on isolated QA and hosted preview; test independent accounts, negative paths, mobile touch, saving, reload, publish and recovery. Do not silently skip or substitute fixtures for real provider acceptance.
5. Capture screenshots, motion recordings, asset request sizes, visual diffs and functional receipts; verify editor/published parity.
6. Record commit SHA, environment, commands, results, skips, failures, artifacts and open blockers. Push source and evidence; certify only when every mandatory assertion passes. No destructive production migrations, DNS changes or production promotion without appropriate approval.

Reference: https://www.behance.net/gallery/189327258/longrid-blondinka-v-zakone ; https://player.vimeo.com/video/904209593?h=74ec164c80
Historical baseline final local gate: 6,022 passed, 168 skipped, 221 pages, 344 lint warnings. Hosted E2E previously 269 passed, 7 failed, 27 skipped, 265 not run; subsequent local repairs are not hosted certification. Recheck current remote evidence.
