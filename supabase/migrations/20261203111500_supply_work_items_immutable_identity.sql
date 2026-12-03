-- Limit updates to mutable work fields; supply identity and author are immutable.
REVOKE UPDATE ON public.supply_work_items FROM authenticated;
GRANT UPDATE (subject, responsible_name, details, status, closed_at, updated_at, updated_by)
  ON public.supply_work_items TO authenticated;
