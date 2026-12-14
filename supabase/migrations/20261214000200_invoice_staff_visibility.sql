-- Staff invoice visibility.
-- Applied to the FadeCraft Supabase project on 2026-12-14.
--
-- Owners keep full access to every invoice in their salon.
-- Staff can only read/update the invoices they created today, and can create new ones
-- (created_by defaults to auth.uid()). Yesterday's invoices are no longer readable by staff,
-- so the daily revenue badge and other staff screens cannot leak totals.

alter table public.invoices
  add column if not exists created_by uuid default auth.uid();

create index if not exists invoices_created_by_date_idx
  on public.invoices (created_by, invoice_date);

drop policy if exists shop_isolation_invoices on public.invoices;

drop policy if exists invoices_owner_all on public.invoices;
create policy invoices_owner_all on public.invoices
  for all to authenticated
  using (shop_id = current_shop_id() and current_user_role() = 'owner')
  with check (shop_id = current_shop_id() and current_user_role() = 'owner');

drop policy if exists invoices_staff_select_own_today on public.invoices;
create policy invoices_staff_select_own_today on public.invoices
  for select to authenticated
  using (
    shop_id = current_shop_id()
    and current_user_role() <> 'owner'
    and created_by = auth.uid()
    and invoice_date = CURRENT_DATE
  );

drop policy if exists invoices_staff_insert_own on public.invoices;
create policy invoices_staff_insert_own on public.invoices
  for insert to authenticated
  with check (
    shop_id = current_shop_id()
    and current_user_role() <> 'owner'
    and created_by = auth.uid()
    and invoice_date = CURRENT_DATE
  );

drop policy if exists invoices_staff_update_own_today on public.invoices;
create policy invoices_staff_update_own_today on public.invoices
  for update to authenticated
  using (
    shop_id = current_shop_id()
    and current_user_role() <> 'owner'
    and created_by = auth.uid()
    and invoice_date = CURRENT_DATE
  )
  with check (
    shop_id = current_shop_id()
    and current_user_role() <> 'owner'
    and created_by = auth.uid()
    and invoice_date = CURRENT_DATE
  );
