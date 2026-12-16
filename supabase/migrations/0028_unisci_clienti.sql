-- Unire a mano due schede dello stesso cliente (doppioni creati prima dell'avviso automatico).
-- Solo il gestore (admin). merge_clients(p_keep, p_drop): tutto quello che è della scheda p_drop
-- (tessere, abbonamenti, pagamenti, ingressi, schede, misure, diario, note...) passa a p_keep, poi p_drop sparisce.
-- * Due clienti senza app: resta quella scelta dal gestore.
-- * Un account dell'app e uno senza app: resta sempre l'account (chi usa l'app non perde l'accesso).
-- * Due account dell'app: non si uniscono qui (ognuno ha il suo accesso): si elimina quello che non usa.
-- I dati anagrafici mancanti della scheda che resta si completano con quelli dell'altra.

create or replace function public.merge_clients(p_keep uuid, p_drop uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  k public.profiles;
  o public.profiles;
  tmp public.profiles;
  r record;
begin
  if not (private.is_admin() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  if p_keep = p_drop then raise exception 'Scegli due clienti diversi'; end if;
  select * into k from public.profiles where id = p_keep for update;
  select * into o from public.profiles where id = p_drop for update;
  if k.id is null or o.id is null then raise exception 'Cliente non trovato'; end if;
  if k.role <> 'client' or o.role <> 'client' then raise exception 'Si uniscono solo schede di clienti'; end if;
  if not k.offline and not o.offline then
    raise exception 'Sono due account dell''app: elimina quello che non usa (Elimina account) dopo aver controllato i suoi dati';
  end if;
  -- l'account dell'app resta sempre
  if not o.offline then tmp := k; k := o; o := tmp; end if;
  if k.approval_status = 'rejected' then raise exception 'L''account che resta è stato rifiutato'; end if;

  delete from public.notifications where user_id = o.id;

  for r in
    select c.conrelid::regclass as tbl, a2.attname as col
    from pg_constraint c
    join pg_attribute a2 on a2.attrelid = c.conrelid and a2.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and array_length(c.conkey, 1) = 1
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using k.id, o.id;
    exception when unique_violation then
      execute format('delete from %s where %I = $1', r.tbl, r.col) using o.id;
    end;
  end loop;

  insert into public.audit_log (actor_id, action, table_name, row_id, details)
  values (me, 'merge', 'profiles', k.id::text, jsonb_build_object('dropped', to_jsonb(o), 'manual', true));
  delete from public.profiles where id = o.id;

  -- dopo aver tolto l'altra scheda (l'email delle schede senza app è unica)
  update public.profiles set
    email = case when offline then coalesce(email, o.email) else email end,
    phone = coalesce(phone, o.phone),
    birth_date = coalesce(birth_date, o.birth_date),
    gender = coalesce(gender, o.gender),
    avatar_url = coalesce(avatar_url, o.avatar_url),
    trainer_id = coalesce(trainer_id, o.trainer_id)
  where id = k.id;
  return k.id;
end $$;
revoke execute on function public.merge_clients(uuid, uuid) from public, anon;
grant execute on function public.merge_clients(uuid, uuid) to authenticated;

-- Verifica (deve restituire: 1)
select count(*) as funzione_unione from pg_proc where proname = 'merge_clients';
