-- Additive, portable work tracking per supply. No changes to invoices or existing records.
CREATE TABLE IF NOT EXISTS public.supply_work_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supply_id uuid NOT NULL REFERENCES public.supplies(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 3 AND 160),
  responsible_name text NOT NULL CHECK (char_length(btrim(responsible_name)) BETWEEN 2 AND 120),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 3000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  updated_by uuid REFERENCES auth.users(id),
  CONSTRAINT supply_work_status_dates CHECK (
    (status = 'active' AND closed_at IS NULL)
    OR (status IN ('completed','cancelled') AND closed_at IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS supply_work_items_active_idx
  ON public.supply_work_items (supply_id, opened_at DESC)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS supply_work_items_supply_idx
  ON public.supply_work_items (supply_id, created_at DESC);
ALTER TABLE public.supply_work_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supply_work_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.supply_work_items TO authenticated;
CREATE POLICY supply_work_items_internal_select ON public.supply_work_items
  FOR SELECT TO authenticated USING (private.is_internal_user());
CREATE POLICY supply_work_items_internal_insert ON public.supply_work_items
  FOR INSERT TO authenticated WITH CHECK (private.is_internal_user()
    AND (created_by = (select auth.uid())) AND (updated_by = (select auth.uid())));
CREATE POLICY supply_work_items_internal_update ON public.supply_work_items
  FOR UPDATE TO authenticated USING (private.is_internal_user())
  WITH CHECK (private.is_internal_user() AND updated_by = (select auth.uid()));
COMMENT ON TABLE public.supply_work_items IS
  'Internal follow-up processes assigned to a supply, distinct from billing alerts and invoices.';
