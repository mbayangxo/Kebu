-- MCP bidirectional investigation (docs/KEBU_MCP_BIDIRECTIONAL_INVESTIGATION.md, ledger row D50):
-- a real, append-only audit log for every call the Kebu MCP server (app/api/mcp/route.ts)
-- handles, plus a single place to record which scoped token label made the call. Added because
-- the server's own dependency-matrix audit (docs/KEBU_AI_NATIVE_DEPENDENCY_MATRIX_2026-12-29.md
-- §3) found it shipped with real service-role DB access and zero audit trail — any call made
-- with the bearer token today leaves no record anywhere of who called what tool with which
-- arguments, successfully or not. This table closes that gap; it does not by itself change
-- authorization (see the scoped-token model documented in app/api/mcp/route.ts's own comments).
--
-- Never stores the bearer token itself or raw argument values — only a stable, non-secret
-- token LABEL (configured alongside each scoped token, never the token text) and a redacted
-- argument summary (field names and primitive-typed scalar values only; the route truncates and
-- strips anything that looks like a credential before this table ever sees it).

create table if not exists public.mcp_tool_audit (
  id uuid primary key default gen_random_uuid(),
  called_at timestamptz not null default now(),
  token_label text not null check (char_length(token_label) between 1 and 80),
  scope_owner_id uuid references auth.users(id) on delete set null,
  scope_kind text not null check (scope_kind in ('admin', 'owner')),
  tool_name text not null check (char_length(tool_name) between 1 and 80),
  args_summary jsonb not null default '{}'::jsonb,
  status text not null check (status in ('ok', 'denied', 'error')),
  error_message text,
  duration_ms integer check (duration_ms >= 0),
  request_id text
);

create index if not exists mcp_tool_audit_called_at_idx
  on public.mcp_tool_audit (called_at desc);

create index if not exists mcp_tool_audit_scope_owner_idx
  on public.mcp_tool_audit (scope_owner_id, called_at desc)
  where scope_owner_id is not null;

create index if not exists mcp_tool_audit_tool_name_idx
  on public.mcp_tool_audit (tool_name, called_at desc);

-- Service-role only: the MCP route itself writes with the service-role key (consistent with
-- how it already reads/writes every other table it touches), and no anon/authenticated role
-- should ever be able to read or forge entries in a security audit log.
alter table public.mcp_tool_audit enable row level security;

create policy "mcp_tool_audit_service_role_only"
  on public.mcp_tool_audit
  for all
  to service_role
  using (true)
  with check (true);

comment on table public.mcp_tool_audit is
  'Append-only audit trail for every Kebu MCP server (app/api/mcp/route.ts) tool call — D50.';
