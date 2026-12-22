-- Closes two genuinely missing multi-tenant domain capabilities flagged in
-- this session's audit (docs/IMPLEMENTATION_STATUS.md): domain transfer
-- (moving a verified hostname between projects/businesses) and
-- hostname -> hostname redirects.
--
-- Transfer needs NO new column: the custom-domain CNAME target
-- (lib/create/dns-target.ts's customDomainDnsTarget) is a constant
-- ("cname.vercel-dns.com") that does not vary per Kebu project/subdomain,
-- and every tenant's custom domain is attached to the SAME shared Vercel
-- project (lib/create/vercel-domains.ts) — so moving a hostname between
-- Kebu projects is purely a site_domains.project_id UPDATE. DNS/SSL never
-- needs to change. See app/api/projects/[id]/domains/[domainId]/transfer.
--
-- Redirect needs one nullable column: a verified domain that should 301 to
-- another hostname instead of serving its project's site content.

alter table public.site_domains
  add column if not exists redirect_to_hostname text;

-- A domain cannot redirect to itself (would be an instant loop at the edge).
alter table public.site_domains
  drop constraint if exists site_domains_no_self_redirect;
alter table public.site_domains
  add constraint site_domains_no_self_redirect
  check (redirect_to_hostname is null or redirect_to_hostname <> hostname);

create index if not exists idx_site_domains_redirect_target
  on public.site_domains (redirect_to_hostname)
  where redirect_to_hostname is not null;

comment on column public.site_domains.redirect_to_hostname is
  'When set on a verified domain, requests to it 301-redirect to this hostname + original path/query instead of serving the project''s site content. Set/cleared only via app/api/projects/[id]/domains/[domainId]/redirect, which requires the caller to control a VERIFIED domain by this exact hostname somewhere in their own account — never an arbitrary external target, to avoid this becoming an open redirector.';
