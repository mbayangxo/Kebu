ALTER TABLE public.shop_orders
  ADD COLUMN delivery_status text,
  ADD COLUMN delivery_updated_at timestamptz,
  ADD CONSTRAINT shop_orders_delivery_progress_check CHECK (
    (delivery_status IS NULL AND delivery_updated_at IS NULL)
    OR (
      delivery_status IS NOT NULL
      AND delivery_status IN ('preparing', 'packed', 'out_for_delivery', 'approaching', 'delivered')
      AND delivery_updated_at IS NOT NULL
    )
  );
