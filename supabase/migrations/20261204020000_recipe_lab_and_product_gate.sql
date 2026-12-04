-- Kebu Food & Manufacturing Capabilities Plan, Slice 2 ("Recipe Lab + thin
-- Product Gate"). docs/product/KEBU-FOOD-MANUFACTURING-CAPABILITIES-PLAN.md
-- was not present in this checkout when this slice started (neither on the
-- base branch nor anywhere in git history) — this migration follows the
-- task's own detailed instructions and the precedent Slice 0+1 already set
-- (business_capabilities / inventory_lots), not the plan doc's exact text.
--
-- SCOPE NOTE — a pre-existing, unrelated "Recipe Lab": this codebase already
-- has a feature at app/business/[id]/recipe-lab (lib/business/recipe-lab.ts,
-- tables business_recipe_ingredients/business_recipe_formulas/
-- business_recipe_lots/business_recipe_batches, migrations
-- 20261125080001/20261125080002). It is a manufacturing cost/margin
-- calculator (ingredient $/kg, formulas, invoice lots, batch costing),
-- ungated by business_capabilities, linked unconditionally from the business
-- dashboard ("Open Recipe Lab"). It predates the Capabilities Plan (commit
-- 4552316f explicitly calls it "preserved ... for comparison"). This slice's
-- "Recipe Lab" is a DIFFERENT thing: structured ingredients on
-- retail_recipe_versions (the POS/retail-menu recipe system the task names
-- explicitly — retail_publish_recipe/retail_recipe_catalog/
-- retail_menu_recipes). The two features now coexist with the same product
-- name on the same dashboard; this is a real naming collision a demanding
-- user would notice, flagged in this slice's report for the product team to
-- resolve (rename one of them) — not silently merged, deleted or renamed
-- here, since that is a product decision outside this slice's named scope.
-- New tables below are named with the `retail_` / `product_gate_` prefixes
-- precisely so they cannot be confused with `business_recipe_*`.
--
-- Recipe Lab and Product Gate are both gated by business_has_capability(...)
-- exactly like inventory_lots (20261204010000_inventory_lots.sql) — both
-- capability keys ('recipe_lab','product_gate') already exist in
-- business_capabilities' check constraint and CAPABILITY_KEYS
-- (lib/entitlements/business-capabilities.ts), and the existing
-- app/admin/business-capabilities admin surface already grants/suspends/
-- denies them with the same admin-only discipline — no changes needed there.
--
-- Deviation from a literal reading of "extend retail_recipe_versions":
-- the FREE-TEXT instructions flow (retail_publish_recipe's original 3
-- params, retail_recipe_catalog, retail_menu_recipes) was never gated by any
-- capability and stays that way — gating it now would silently take away
-- existing functionality from every food/retail business already using it.
-- What IS gated by 'recipe_lab' is the new, additive capability: attaching
-- structured ingredients (cost, allergens) to a recipe version. A business
-- without 'recipe_lab' active can still publish free-text recipe versions
-- exactly as before; it just cannot attach structured ingredients to them.
--
-- Product Gate is deliberately thin and honest, per the task: a human-
-- reviewed document upload, never an automated "verified against a real
-- certifying body" claim. It only restricts something ("usable in a recipe"
-- / "listed for sale on a store menu") for a business that has opted into
-- the 'product_gate' capability AND has explicitly flagged that specific
-- product/ingredient by submitting a certificate for it (status starts
-- 'pending'); nothing else is restricted. "Sellable" is enforced at
-- retail_set_menu_item — the real, existing chokepoint in this exact recipe
-- system for "this recipe can now be bought at a store" (adding a recipe to
-- a retail_menu_items row) — not inside the separate Shop/project_products
-- storefront checkout path, which is a different, far more heavily used
-- surface this slice does not touch.

-- =====================================================================
-- 1. Product Gate: certificates (document upload) + admin-only review
-- =====================================================================

create table public.product_gate_certificates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  -- A certificate is submitted against either a real catalog product OR a
  -- named raw ingredient that is not itself a sellable product (e.g. a flour
  -- supplier's organic certificate) — never neither.
  product_id uuid references public.project_products(id) on delete set null,
  ingredient_name text check (ingredient_name is null or char_length(trim(ingredient_name)) between 1 and 160),
  certificate_type text not null check (certificate_type in ('organic', 'halal', 'kosher', 'fair_trade', 'food_safety', 'other')),
  -- What the uploader CLAIMS — Kebu has no integration with any real
  -- certifying body's registry and does not pretend otherwise (see module
  -- comment). issuing_body/certificate_number are the uploader's own claim,
  -- evidence for the human reviewer to judge, not a verified fact.
  issuing_body text check (issuing_body is null or char_length(trim(issuing_body)) between 1 and 160),
  certificate_number text check (certificate_number is null or char_length(trim(certificate_number)) between 1 and 80),
  storage_path text not null unique,
  file_name text not null check (char_length(trim(file_name)) between 1 and 255),
  mime_type text not null check (char_length(trim(mime_type)) between 3 and 120),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  expires_at date,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_by uuid not null references auth.users(id) on delete restrict,
  -- Nullable for the same reason business_capabilities.reviewed_by is
  -- (20261204000100_business_capabilities.sql's own comment): Kebu Record is
  -- a shared team cookie, not a per-admin auth.users session, so there is no
  -- real reviewer identity to put here yet.
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  reviewed_note text check (reviewed_note is null or char_length(trim(reviewed_note)) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (product_id is not null or ingredient_name is not null)
);
create index product_gate_certificates_business_idx on public.product_gate_certificates (business_id, status);
create index product_gate_certificates_product_idx on public.product_gate_certificates (product_id) where product_id is not null;

alter table public.product_gate_certificates enable row level security;
revoke all on public.product_gate_certificates from public, anon, authenticated;
grant select, insert on public.product_gate_certificates to authenticated;
grant all on public.product_gate_certificates to service_role;

create policy product_gate_certificates_read on public.product_gate_certificates for select to authenticated using (
  public.business_has_capability(product_gate_certificates.business_id, 'product_gate')
  and exists (
    select 1 from public.business_members m where m.business_id = product_gate_certificates.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  )
);
-- Submission is a real RLS-checked insert (same shape as business_documents,
-- the existing registration-document upload — not an RPC). status always
-- starts 'pending' via the column default; it is never part of this insert
-- check, so a founder cannot write 'approved' at submission time either way.
create policy product_gate_certificates_insert on public.product_gate_certificates for insert to authenticated with check (
  submitted_by = (select auth.uid())
  and public.business_has_capability(product_gate_certificates.business_id, 'product_gate')
  and exists (
    select 1 from public.business_members m where m.business_id = product_gate_certificates.business_id
      and m.user_id = (select auth.uid()) and m.status = 'active' and m.role in ('founder', 'administrator')
  )
  and (
    product_gate_certificates.product_id is null
    or exists (select 1 from public.project_products pp where pp.id = product_gate_certificates.product_id and pp.business_id = product_gate_certificates.business_id)
  )
);
-- Deliberately NO update/delete policy for `authenticated`, and no grant of
-- UPDATE/DELETE privilege at all — combined with the blanket revoke above, a
-- founder/administrator can submit a certificate but can never move its own
-- status; only service_role (via product_gate_review_certificate below) can.
-- Proven by this slice's RLS test: a founder cannot self-approve.

-- Storage for the actual certificate files, same shape as the existing
-- business-documents bucket (supabase/migrations_archive/legacy/
-- 017_business_documents.sql) — private bucket, path-prefixed by business id,
-- members read / founders+admins upload.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-gate-certificates', 'product-gate-certificates', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Product gate certificate members read" on storage.objects;
create policy "Product gate certificate members read" on storage.objects for select to authenticated using (
  bucket_id = 'product-gate-certificates'
  and exists (
    select 1 from public.business_members m where m.user_id = (select auth.uid()) and m.status = 'active'
      and (storage.foldername(name))[1] = m.business_id::text
  )
);
drop policy if exists "Product gate certificate founders upload" on storage.objects;
create policy "Product gate certificate founders upload" on storage.objects for insert to authenticated with check (
  bucket_id = 'product-gate-certificates'
  and exists (
    select 1 from public.business_members m where m.user_id = (select auth.uid()) and m.status = 'active'
      and m.role in ('founder', 'administrator')
      and (storage.foldername(name))[1] = m.business_id::text
  )
);

-- The gate check every "usable in a recipe" / "sellable" chokepoint calls.
-- Default-allow semantics: a subject is blocked ONLY when (a) the business
-- has opted into 'product_gate' AND (b) at least one certificate row exists
-- for that exact subject AND (c) none of them is an unexpired 'approved' one.
-- A business that never enabled Product Gate, or a product/ingredient no one
-- ever submitted a certificate for, is never restricted by this function.
create function public.product_gate_subject_approved(p_business uuid, p_product uuid, p_ingredient_name text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select
    not public.business_has_capability(p_business, 'product_gate')
    or not exists (
      select 1 from public.product_gate_certificates c
      where c.business_id = p_business
        and ((p_product is not null and c.product_id = p_product)
          or (p_ingredient_name is not null and c.ingredient_name is not null and lower(trim(c.ingredient_name)) = lower(trim(p_ingredient_name))))
    )
    or exists (
      select 1 from public.product_gate_certificates c
      where c.business_id = p_business and c.status = 'approved'
        and (c.expires_at is null or c.expires_at >= current_date)
        and ((p_product is not null and c.product_id = p_product)
          or (p_ingredient_name is not null and c.ingredient_name is not null and lower(trim(c.ingredient_name)) = lower(trim(p_ingredient_name))))
    )
$$;
revoke all on function public.product_gate_subject_approved(uuid, uuid, text) from public, anon;
grant execute on function public.product_gate_subject_approved(uuid, uuid, text) to authenticated, service_role;

-- The only way a certificate's status ever changes — service_role-only,
-- called from app/api/admin/product-gate-certificates (Kebu Record admin
-- cookie), same shape as grant_business_capability /
-- liguey_review_employer. No eligibility precondition (unlike
-- grant_business_capability's 'active' case) because there is nothing to
-- derive automatically here — a human reviewer either accepts the uploaded
-- document as sufficient evidence or does not; that judgment call is the
-- entire point of this being "admin-reviewed", not "automated".
create function public.product_gate_review_certificate(p_certificate uuid, p_status text, p_note text default null)
returns public.product_gate_certificates
language plpgsql security definer set search_path = '' as $$
declare v_row public.product_gate_certificates;
begin
  if p_status not in ('approved', 'rejected') then
    raise exception 'A certificate decision must be approved or rejected.';
  end if;
  update public.product_gate_certificates set
    status = p_status,
    reviewed_at = clock_timestamp(),
    reviewed_note = nullif(trim(coalesce(p_note, '')), ''),
    updated_at = clock_timestamp()
  where id = p_certificate
  returning * into v_row;
  if not found then
    raise exception 'Certificate not found.' using errcode = '22023';
  end if;
  return v_row;
end $$;
revoke all on function public.product_gate_review_certificate(uuid, text, text) from public, anon, authenticated;
grant execute on function public.product_gate_review_certificate(uuid, text, text) to service_role;

-- =====================================================================
-- 2. Recipe Lab: structured ingredients on retail_recipe_versions
-- =====================================================================

-- One row per ingredient line on one recipe version. Versions are immutable
-- once published (retail_publish_recipe always creates a new version; there
-- is no update path on retail_recipe_versions either) — so these rows are
-- immutable too: no update/delete grant anywhere. unit_cost_cents is the
-- cost PER UNIT AT THE TIME THIS VERSION WAS PUBLISHED, intentionally
-- locked to this row forever (a later ingredient price change does not
-- silently rewrite a past version's cost — publish a new recipe version to
-- pick up a new price, exactly like retail_recipe_versions' own instructions
-- text is locked per version).
create table public.recipe_ingredients (
  id uuid primary key default gen_random_uuid(),
  recipe_version_id uuid not null references public.retail_recipe_versions(id) on delete cascade,
  ingredient_name text not null check (char_length(trim(ingredient_name)) between 1 and 160),
  -- Optional link to a real catalog product (e.g. an ingredient that is
  -- itself sold, or tracked under Inventory Lots) — nullable because not
  -- every raw ingredient is itself a project_products row.
  ingredient_product_id uuid references public.project_products(id) on delete set null,
  quantity numeric(14, 3) not null check (quantity > 0),
  unit_of_measure text not null check (char_length(trim(unit_of_measure)) between 1 and 20),
  unit_cost_cents integer not null check (unit_cost_cents >= 0),
  -- Fixed, honest allergen vocabulary (EU/US combined major allergens) —
  -- validated here AND in retail_publish_recipe's own loop (for a clearer
  -- error message than a bare constraint violation).
  allergens text[] not null default '{}'::text[] check (
    allergens <@ array['milk','eggs','fish','shellfish','tree_nuts','peanuts','wheat','gluten','soybeans','sesame','mustard','celery','lupin','sulphites']::text[]
  ),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index recipe_ingredients_recipe_idx on public.recipe_ingredients (recipe_version_id, sort_order);

alter table public.recipe_ingredients enable row level security;
-- No grants to `authenticated` at all, matching retail_recipe_versions'
-- own lock-down exactly (that table has none either) — every read and write
-- goes through a security-definer function with its own embedded
-- business_members role check (retail_recipe_catalog /
-- retail_recipe_ingredient_list / retail_publish_recipe below), never a
-- direct table grant. RLS is still enabled so a future accidental grant
-- does not silently open the table.
revoke all on public.recipe_ingredients from public, anon, authenticated;
grant all on public.recipe_ingredients to service_role;

-- =====================================================================
-- 3. retail_publish_recipe: extended with optional structured ingredients
-- =====================================================================

-- CREATE OR REPLACE cannot change this function's argument LIST (adding
-- p_ingredients changes its catalog signature from 3 to 4 args), so the
-- original 3-arg overload is dropped first — otherwise Postgres keeps both
-- as distinct overloads and a 3-arg call becomes ambiguous between them.
drop function if exists public.retail_publish_recipe(uuid, uuid, text);
create function public.retail_publish_recipe(
  target_business uuid, target_product uuid, recipe_instructions text,
  p_ingredients jsonb default null
)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  next_version integer;
  v_recipe_id uuid;
  v_ing record;
  v_allergen text;
begin
  if not exists (
    select 1 from public.business_members m where m.business_id=target_business
      and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','administrator')
  ) then raise exception 'Retail recipe access denied' using errcode='42501'; end if;

  perform 1 from public.project_products p join public.projects j on j.id=p.project_id
  where p.id=target_product and j.business_id=target_business
  for update of p for share of j;
  if not found then raise exception 'Catalog product unavailable' using errcode='22023'; end if;

  if p_ingredients is not null and jsonb_array_length(p_ingredients) > 0 and not public.business_has_capability(target_business, 'recipe_lab') then
    raise exception 'This business does not have the Recipe Lab capability.' using errcode='42501';
  end if;

  select coalesce(max(r.version),0)+1 into next_version from public.retail_recipe_versions r
  where r.business_id=target_business and r.product_id=target_product;
  insert into public.retail_recipe_versions (business_id,product_id,version,instructions)
    values (target_business,target_product,next_version,recipe_instructions)
    returning id into v_recipe_id;

  if p_ingredients is not null then
    for v_ing in select * from jsonb_to_recordset(p_ingredients) as x(
      ingredient_name text, ingredient_product_id uuid, quantity numeric,
      unit_of_measure text, unit_cost_cents integer, allergens text[]
    )
    loop
      if v_ing.ingredient_name is null or char_length(trim(v_ing.ingredient_name)) not between 1 and 160 then
        raise exception 'Each ingredient needs a name.';
      end if;
      if v_ing.quantity is null or v_ing.quantity <= 0 then
        raise exception 'Ingredient "%" needs a positive quantity.', v_ing.ingredient_name;
      end if;
      if v_ing.unit_of_measure is null or char_length(trim(v_ing.unit_of_measure)) not between 1 and 20 then
        raise exception 'Ingredient "%" needs a unit of measure.', v_ing.ingredient_name;
      end if;
      if v_ing.unit_cost_cents is null or v_ing.unit_cost_cents < 0 then
        raise exception 'Ingredient "%" needs a cost per unit (0 or more).', v_ing.ingredient_name;
      end if;
      if v_ing.ingredient_product_id is not null and not exists (
        select 1 from public.project_products pp where pp.id = v_ing.ingredient_product_id and pp.business_id = target_business
      ) then
        raise exception 'Ingredient "%" references a product outside this business.', v_ing.ingredient_name;
      end if;
      foreach v_allergen in array coalesce(v_ing.allergens, '{}'::text[]) loop
        if v_allergen not in ('milk','eggs','fish','shellfish','tree_nuts','peanuts','wheat','gluten','soybeans','sesame','mustard','celery','lupin','sulphites') then
          raise exception 'Unknown allergen "%" on ingredient "%".', v_allergen, v_ing.ingredient_name;
        end if;
      end loop;
      -- Product Gate: an ingredient a human reviewer has not yet approved
      -- cannot be baked into a published recipe version (see module comment
      -- and product_gate_subject_approved above for exact semantics).
      if not public.product_gate_subject_approved(target_business, v_ing.ingredient_product_id, v_ing.ingredient_name) then
        raise exception 'Ingredient "%" requires Product Gate approval before it can be used in a recipe.', v_ing.ingredient_name using errcode='42501';
      end if;

      insert into public.recipe_ingredients (recipe_version_id, ingredient_name, ingredient_product_id, quantity, unit_of_measure, unit_cost_cents, allergens, sort_order)
      values (v_recipe_id, trim(v_ing.ingredient_name), v_ing.ingredient_product_id, v_ing.quantity, trim(v_ing.unit_of_measure), v_ing.unit_cost_cents, coalesce(v_ing.allergens, '{}'::text[]),
        (select coalesce(max(sort_order),-1)+1 from public.recipe_ingredients where recipe_version_id = v_recipe_id));
    end loop;
  end if;

  return next_version;
end
$$;
revoke all on function public.retail_publish_recipe(uuid,uuid,text,jsonb) from public, anon;
grant execute on function public.retail_publish_recipe(uuid,uuid,text,jsonb) to authenticated;

-- Itemized ingredient detail for one recipe version — same embedded-role-
-- check style as retail_recipe_catalog (project_products' and
-- recipe_ingredients' own grants do not let a business member read these
-- directly).
create function public.retail_recipe_ingredient_list(target_business uuid, target_recipe_version uuid)
returns table (
  id uuid, ingredient_name text, ingredient_product_id uuid, product_name text,
  quantity numeric, unit_of_measure text, unit_cost_cents integer, allergens text[], sort_order integer
)
language sql stable security definer set search_path = '' as $$
  select i.id, i.ingredient_name, i.ingredient_product_id, p.name, i.quantity, i.unit_of_measure, i.unit_cost_cents, i.allergens, i.sort_order
  from public.recipe_ingredients i
  join public.retail_recipe_versions r on r.id = i.recipe_version_id
  left join public.project_products p on p.id = i.ingredient_product_id
  where r.id = target_recipe_version and r.business_id = target_business and exists (
    select 1 from public.business_members m where m.business_id=target_business
      and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','administrator')
  )
  order by i.sort_order, i.id
$$;
revoke all on function public.retail_recipe_ingredient_list(uuid,uuid) from public, anon;
grant execute on function public.retail_recipe_ingredient_list(uuid,uuid) to authenticated;

-- retail_recipe_catalog, extended with a live cost roll-up and a derived
-- allergen list per (product,version) row — never stored, always summed
-- fresh from recipe_ingredients (same "derived, never a drifting column"
-- discipline as lot_remaining_quantity). A version with no recipe_ingredients
-- rows (recipe_lab never used, or not granted) gets total_cost_cents=0 and
-- allergens='{}' — real zero data, not a placeholder. Return shape changes
-- (new trailing columns) so this needs DROP+CREATE rather than CREATE OR
-- REPLACE; its one caller (app/business/[id]/retail/catalog/page.tsx) is
-- updated in this same slice.
drop function if exists public.retail_recipe_catalog(uuid);
create function public.retail_recipe_catalog(target_business uuid)
returns table(product_id uuid, name text, version integer, instructions text, recipe_id uuid, total_cost_cents bigint, allergens text[])
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, r.version, r.instructions, r.id,
    coalesce((select round(sum(i.quantity * i.unit_cost_cents))::bigint from public.recipe_ingredients i where i.recipe_version_id = r.id), 0),
    coalesce((select array_agg(distinct a order by a) from public.recipe_ingredients i, unnest(i.allergens) a where i.recipe_version_id = r.id), '{}'::text[])
  from public.project_products p
  join public.projects j on j.id=p.project_id
  left join public.retail_recipe_versions r on r.business_id=j.business_id and r.product_id=p.id
  where j.business_id=target_business and exists (
    select 1 from public.business_members m where m.business_id=target_business
      and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','administrator')
  )
  order by p.name,p.id,r.version desc
$$;
revoke all on function public.retail_recipe_catalog(uuid) from public, anon;
grant execute on function public.retail_recipe_catalog(uuid) to authenticated;

-- =====================================================================
-- 4. retail_set_menu_item: Product Gate check at the real "sellable" gate
-- =====================================================================
-- This is the real, existing chokepoint for "this recipe can now be bought
-- at a store" in this recipe system (adding it to a retail_menu_items row —
-- see app/business/[id]/retail/catalog/page.tsx's saveMenu action). Product
-- Gate's "sellable" restriction is enforced HERE, not inside the separate
-- Shop/project_products storefront checkout path, which this slice does not
-- touch (see module comment).
create or replace function public.retail_set_menu_item(store uuid, recipe uuid, price integer, rate integer)
returns void language plpgsql security definer set search_path='' as $$
declare tenant uuid; v_product uuid;
begin
  select l.business_id into tenant from public.business_locations l where l.id=store and l.active;
  if not exists (select 1 from public.business_members m where m.business_id=tenant
    and m.user_id=(select auth.uid()) and m.status='active' and m.role in ('founder','administrator'))
  then raise exception 'Menu access denied' using errcode='42501'; end if;
  select p.id into v_product
    from public.retail_recipe_versions r join public.project_products p on p.id=r.product_id
    join public.projects j on j.id=p.project_id
    where r.id=recipe and r.business_id=tenant and j.business_id=tenant and p.is_active;
  if v_product is null then raise exception 'Recipe unavailable for store' using errcode='22023'; end if;
  if not public.product_gate_subject_approved(tenant, v_product, null) then
    raise exception 'This product requires Product Gate approval before it can be listed for sale.' using errcode='42501';
  end if;
  insert into public.retail_menu_items(business_id,location_id,recipe_id,unit_cents,tax_bps)
  values(tenant,store,recipe,price,rate)
  on conflict(location_id,recipe_id) do update set unit_cents=excluded.unit_cents,tax_bps=excluded.tax_bps;
end $$;
revoke all on function public.retail_set_menu_item(uuid,uuid,integer,integer) from public,anon;
grant execute on function public.retail_set_menu_item(uuid,uuid,integer,integer) to authenticated;

notify pgrst, 'reload schema';
