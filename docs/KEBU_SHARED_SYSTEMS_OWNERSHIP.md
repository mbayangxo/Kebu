# Kebu — shared systems ownership registry

**Purpose:** per the owner's instruction (2026-12-30), "establish exclusive implementation ownership for shared systems so multiple agents do not independently build competing solutions." This is a live registry, maintained by the coordinator, not a one-time snapshot. Before dispatching any new agent whose task might touch a file listed here, check this table first; name in the dispatch prompt which of these the agent may edit and which are explicitly another track's declared territory.

This registry exists because of a real failure this session: D56 records two of the coordinator's own parallel subagents independently building competing per-caller authorization mechanisms on `app/api/mcp/route.ts` in the same round, discovered only at merge time. A second near-collision on `lib/yande/gateway.ts`/`router.ts` was avoided only because one agent happened to notice the other's declared scope and routed around it — not because a standing rule existed. This registry is that standing rule.

## How to use this table

1. Before writing a dispatch prompt, check whether the task will touch any file/directory listed below.
2. If it will, name the current owner in the dispatch prompt and instruct the new agent to read-only reference that owner's work rather than modify it, unless the dispatch is explicitly reassigning ownership (and if so, update this table in the same commit).
3. When a track's work merges into canonical and the track has no further planned changes to its owned files, mark it "dormant" here rather than deleting the row — a dormant owner can still be the right one to re-activate for a follow-up round, and a new agent should still check with the coordinator before touching dormant-but-still-owned files.
4. A genuine joint change (e.g. a new provider needs both a `gateway.ts` hook and a new test the MCP track also wants) is not a reason to skip this table — it is a reason to sequence the two tracks' work explicitly, one merge at a time, rather than let both edit the same file in parallel.

## Current ownership

| Shared system | Files / directories | Current owner (track) | Status |
|---|---|---|---|
| Yandé model gateway | `lib/yande/gateway.ts`, `lib/yande/router.ts`, `lib/yande/capabilities.ts`, `lib/yande/providers/*` | OpenAI-provider-integration-prep track | Dormant — real multi-provider abstraction reconciled onto canonical and OpenAI adapter prepared (mocked-contract-tested only); next real change here is registering a live OpenAI provider once a credential is authorized, or wiring `assertAiEnabled()` centrally per D57 |
| MCP server (inbound) | `app/api/mcp/route.ts`, `supabase/migrations/20261229150000_mcp_tool_audit.sql` | Creative-Quality-Lab/bidirectional-MCP track (D53) | Dormant — `MCP_TOKENS`/`assertTenantAccess` is the one authoritative scoping mechanism (D56 resolved the collision); next real change is the 2026-07-28 MCP spec's breaking stateless/OAuth migration, named but not attempted |
| MCP client (outbound) | `lib/mcp-client/*` | Creative-Quality-Lab/bidirectional-MCP track (D51/D54) | Dormant — least-privilege foundation only, no live external connection configured for any of the 6 candidate servers |
| D32 Yandé creative-tools registry | `lib/yande/creative-tools.ts`, `lib/yande/creative-tools-registry.ts`, every `lib/yande/*-edit.ts`/`*-select.ts` capability module | D32 track | Dormant — 12 capabilities shipped across 3 capability shapes (value-patch, creation, selection); a 4th shape (sub-element targeting, D58) and `brand-brain-controls.tsx`'s site-attachment action remain named, not built |
| AI Independence toggle | `lib/yande/ai-independence.ts`, `supabase/migrations/20261230010000_ai_independence_toggles.sql` | AI-Independence track (D57) | Dormant — real first slice (7 of ~29 call sites); next real change is wiring the remaining call sites and central gateway enforcement |
| Creative Quality Lab | `lib/quality-lab/*` | Creative-Quality-Lab track (D55) | Dormant — Claude-vs-Claude-through-Kebu comparison run; Astra slots remain mocked pending a credential |
| 3D immersive-space engine | `lib/create/immersive-space.ts`, `lib/create/immersive-space-three.ts`, `app/components/create/immersive-space-stage.tsx` | D34/Professional-3D track | Dormant — spawn-exemption + furniture-footprint collision shipped; characters/dialogue and multi-room composition remain open |
| Screenshot-to-Website / visual reference intelligence | `lib/generation/*`, the screenshot-to-website path in `lib/create/experience-engine.ts` | D31 track | Needs reconciliation check — real work (multimodal gateway input, URL/video references) was built on `feature/builder-ai-bifm-completion`; whether it has reached canonical is being verified as part of the Builder-core/BIFM reconciliation dispatch (2026-12-30) |
| Builder core / mobile-tablet editing / Build It For Me | `app/create/**`, `app/components/create/kcd/**`, Build-It-For-Me's generation pipeline | Unassigned — under active reconciliation (2026-12-30) across 4 disjoint branches (`feature/builder-ai-bifm-completion`, `feature/builder-core-mobile-completion`, `feature/builder-core-mobile-completion-v2`, `work/kebu-builder-core-rebuild`) | Reconciliation dispatched; do not start independent new work on these paths until that dispatch reports real current state |
| Documentation (ledger, queue, completion registry, status) | `docs/KEBU_DEFERRED_ITEMS_LEDGER.md`, `docs/KEBU_IMPLEMENTATION_QUEUE.md`, `docs/KEBU_COMPLETION_REGISTRY.md`, `docs/IMPLEMENTATION_STATUS.md` | Every track, append-only | Active — every track may append; D-number collisions are resolved by the coordinator at merge time per the established branch-citation convention, never by deleting another track's row |

## Known-resolved collisions (for reference, not re-litigation)

- **D56** — MCP per-caller authorization: two independent implementations (`MCP_TOKENS` vs `MCP_SCOPED_TOKENS`) on `app/api/mcp/route.ts`. Resolved by point-by-point comparison; `MCP_TOKENS` kept, the other discarded entirely.
- **D42/D46/D48** (earlier rounds) — ledger row-number collisions from two agents independently claiming the same D-number for different findings. Resolved by renumbering the later-discovered one and citing both distinctly.
