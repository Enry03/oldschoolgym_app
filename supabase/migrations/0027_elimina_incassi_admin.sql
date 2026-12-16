-- Il gestore (admin) può eliminare del tutto un incasso o una vendita inseriti per sbaglio.
-- Reception e trainer restano come prima: eliminano solo i pagamenti ancora da incassare.
-- Una copia della riga eliminata resta comunque nel registro attività (trigger audit_payments / audit_sales).
-- Per i soldi restituiti si usa sempre "Annulla incasso" (0026), che lascia la traccia nello storico.

drop policy if exists payments_delete_only_pending on public.payments;
create policy payments_delete_only_pending on public.payments as restrictive for delete to authenticated
  using (status = 'pending' or (private.is_admin() and private.is_approved()));

drop policy if exists sales_no_delete on public.sales;
create policy sales_no_delete on public.sales as restrictive for delete to authenticated
  using (private.is_admin() and private.is_approved());

-- Verifica (deve restituire: 2 | true)
select (select count(*) from pg_policies where policyname in ('payments_delete_only_pending','sales_no_delete')) as regole,
       exists (select 1 from pg_trigger where tgname = 'audit_payments') as registro_attivo;
