alter table public.project_products
  add column storage_class text
  check (storage_class in ('ambient', 'chilled', 'frozen'));

comment on column public.project_products.storage_class is
  'Optional merchant-declared storage category for storefront discovery.';
