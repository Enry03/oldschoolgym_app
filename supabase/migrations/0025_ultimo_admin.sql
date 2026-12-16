-- Il gestore (admin) modifica ed elimina gli account; l'app non deve mai restare senza amministratore.
-- Blocca nel database: togliere il ruolo admin, disattivare o eliminare l'ULTIMO admin attivo e approvato.
-- Vale anche per le operazioni fatte dal server (service role), così nessuna strada lo aggira.

create or replace function private.keep_last_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'admin' and old.is_active and old.approval_status = 'approved'
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.is_active or new.approval_status <> 'approved')
     and not exists (select 1 from public.profiles
                     where id <> old.id and role = 'admin' and is_active and approval_status = 'approved') then
    raise exception 'Serve almeno un amministratore: nomina prima un altro admin';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke execute on function private.keep_last_admin() from public, anon, authenticated;

drop trigger if exists keep_last_admin on public.profiles;
create trigger keep_last_admin before update of role, is_active, approval_status or delete on public.profiles
  for each row execute function private.keep_last_admin();

-- Verifica (deve restituire: true | numero di admin attivi, almeno 1)
select exists (select 1 from pg_trigger where tgname = 'keep_last_admin' and not tgisinternal) as trigger_ok,
       (select count(*) from public.profiles where role = 'admin' and is_active and approval_status = 'approved') as admin_attivi;
