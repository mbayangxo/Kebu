-- PREPARED, NOT APPLIED. Live-AI acceptance suite (queue item #13 —
-- docs/KEBU_YANDE_PROVIDER_ARCHITECTURE_AND_LIVE_AI_ACCEPTANCE.md §3's "usage attribution").
--
-- Purely additive to the EXISTING, already-applied yande_interactions table
-- (supabase/migrations/20261020001000_yande_shared_gateway.sql) — two new nullable columns,
-- no existing row, policy, trigger or index changed. "Reusing the existing recordInteraction
-- accounting, not duplicating it" (the owner's own instruction) means exactly this: the
-- acceptance suite's own attribution need (which specific suite run and which specific task
-- within it made a given call) is served by widening the one real table every Yandé call
-- already writes to, not a second usage-logging table alongside it.
--
-- session_id identifies one acceptance-suite RUN (so every call from the same authorized run
-- can be grouped and its total real cost reconciled against that run's own budget ceiling).
-- task_id identifies which declared AcceptanceTask (lib/yande/acceptance/suite.ts) made the
-- call. Both are nullable and never set by an ordinary feature call — only the acceptance
-- suite's own real-run path ever populates them (see lib/yande/acceptance/suite.ts).
--
-- Rollback: see the statement block at the end (commented).

alter table public.yande_interactions
  add column if not exists session_id text check (session_id is null or char_length(session_id) <= 120),
  add column if not exists task_id text check (task_id is null or char_length(task_id) <= 120);

create index if not exists yande_interactions_session_idx
  on public.yande_interactions (session_id, created_at desc)
  where session_id is not null;

notify pgrst, 'reload schema';

-- Rollback (uncomment to revert):
-- drop index if exists public.yande_interactions_session_idx;
-- alter table public.yande_interactions drop column if exists task_id;
-- alter table public.yande_interactions drop column if exists session_id;
