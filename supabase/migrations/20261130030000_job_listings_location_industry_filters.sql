-- Real, DB-backed location + industry filtering for Liguey job discovery.
-- job_listings only ever had `location` (free text) and `location_type`
-- (onsite/remote/hybrid) — no structured country or city/town, confirmed
-- by reading every job_listings migration before writing this one.
-- `businesses` already carries its own `country_code` and `category`
-- (confirmed via a live read-only check against the designated QA
-- Supabase project) — category is reused as "industry" below rather than
-- inventing a second, parallel taxonomy a founder would have to keep in
-- sync with their own business's category; country/city are added to
-- job_listings itself, not inherited from the business, since a business
-- can genuinely post a role in a country/city other than its own
-- registered one (a branch, a remote hire, a multi-country employer).

alter table public.job_listings
  add column country_code text check (country_code is null or country_code ~ '^[A-Z]{2}$'),
  add column city text not null default '' check (char_length(city) <= 120);

create index job_listings_published_location_idx
  on public.job_listings (status, country_code, city)
  where status = 'published';

-- Same columns a manager can already set on title/description/etc — these
-- are additive grants on brand-new columns, not a narrowing of anything
-- that already worked.
grant insert (country_code, city) on public.job_listings to authenticated;
grant update (country_code, city) on public.job_listings to authenticated;

notify pgrst, 'reload schema';
