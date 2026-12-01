-- Yande customer-service widget on published shop sites.
-- Transcript + forwarding log for the public chat widget (app/components/create/
-- public-shop-assistant-widget.tsx). Settings (enabled, forward channel, mailbox,
-- escalation keywords, department routes) live in projects.seo.commerce — see
-- lib/create/site-commerce.ts — not here, matching every other shop setting.
--
-- Writes happen only through the server routes using the service-role client
-- (app/api/public/shop/assistant/route.ts), so RLS below only needs to grant the
-- project owner / shop team real read access to their own transcripts; there is
-- no public/anon policy because the public route never uses the anon/authenticated
-- Supabase client directly.

create table if not exists public.shop_assistant_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  session_id uuid not null,
  role text not null check (role in ('visitor', 'assistant', 'system')),
  content text not null check (char_length(content) between 1 and 4000),
  visitor_name text not null default '' check (char_length(visitor_name) <= 120),
  visitor_contact text not null default '' check (char_length(visitor_contact) <= 160),
  forwarded boolean not null default false,
  forwarded_channel text check (forwarded_channel in ('email', 'whatsapp', 'both')),
  forwarded_mailbox_id uuid references public.mailboxes(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists shop_assistant_messages_project_idx
  on public.shop_assistant_messages (project_id, created_at desc);

create index if not exists shop_assistant_messages_session_idx
  on public.shop_assistant_messages (project_id, session_id, created_at asc);

alter table public.shop_assistant_messages enable row level security;

drop policy if exists "Owners read shop_assistant_messages" on public.shop_assistant_messages;
create policy "Owners read shop_assistant_messages"
  on public.shop_assistant_messages for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_assistant_messages.project_id and p.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.projects p
      join public.business_members bm on bm.business_id = p.business_id
      where p.id = shop_assistant_messages.project_id
        and bm.user_id = auth.uid()
        and bm.status = 'active'
        and bm.role in ('founder','cofounder','administrator','store_manager','manager','creative')
    )
  );

-- No insert/update/delete policy for anon/authenticated: all writes go through
-- the service-role client in app/api/public/shop/assistant/route.ts.

grant select on public.shop_assistant_messages to authenticated;
grant all on public.shop_assistant_messages to service_role;

notify pgrst, 'reload schema';
