-- 0031: nessuna data delle tessere si perde più.
-- Prima il registro attività salvava solo pagamento ed eliminazione delle tessere: se qualcuno sovrascriveva
-- una casella o la data di inizio, il valore di prima era perso. Ora ogni modifica (anche gli ingressi col QR)
-- salva la tessera com'era prima e com'è dopo: il gestore la vede in "Cronologia" e può ripristinarla,
-- e può recuperare anche una tessera eliminata per sbaglio.
drop trigger if exists audit_manual_cards on public.manual_cards;
create trigger audit_manual_cards after update or delete on public.manual_cards
  for each row execute function private.audit();

-- ricerca veloce della cronologia di una tessera e delle tessere eliminate di un cliente
create index if not exists audit_log_row_idx on public.audit_log(table_name, row_id, created_at desc);

-- Verifica: deve dire "delete, update"
select string_agg(distinct lower(e.event_manipulation), ', ') as registro_tessere
from information_schema.triggers e
where e.event_object_table = 'manual_cards' and e.trigger_name = 'audit_manual_cards';
