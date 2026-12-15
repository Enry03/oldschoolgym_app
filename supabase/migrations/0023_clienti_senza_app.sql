-- 0023: un'unica lista clienti. Chi viene segnato a mano dallo staff diventa un cliente normale
-- "senza app" (profiles.offline = true): ha tessere, schede, misure, abbonamenti, pagamenti e presenze
-- come tutti, solo che non ha (ancora) un accesso all'app.
-- Quando la persona entra nell'app (invito dalla sua scheda o iscrizione da sola con la stessa email),
-- l'admin, approvando l'iscrizione, unisce il nuovo account alla scheda senza app: tutto passa all'account.
--
-- Cosa cambia:
--  1. profiles.offline e profili senza utente di accesso (il legame con auth.users diventa un trigger
--     che cancella il profilo quando si cancella l'account, come prima).
--  2. create_offline_client: lo staff crea il cliente senza app (il trainer lo trova già assegnato a sé).
--  3. tessere ingressi (manual_cards) legate al cliente (user_id) invece che al "cliente a mano".
--  4. merge_offline_client: solo l'admin unisce la scheda senza app all'account (al posto di link_manual_client di 0021).
--  5. i clienti a mano già inseriti diventano clienti senza app, con tessere, misure, certificato e note.
--     La tabella manual_clients resta come archivio in sola lettura.
-- Si può rieseguire.

-- ===== 1. Clienti senza app =====
alter table public.profiles add column if not exists offline boolean not null default false;
alter table public.profiles drop constraint if exists profiles_id_fkey;
create unique index if not exists profiles_offline_email_uq on public.profiles (lower(email)) where offline and email is not null;
create index if not exists profiles_offline_idx on public.profiles (offline) where offline;

-- prima il profilo spariva con l'account (on delete cascade): ora lo fa questo trigger
create or replace function private.on_auth_user_deleted()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.profiles where id = old.id;
  return old;
end $$;
revoke execute on function private.on_auth_user_deleted() from public, anon, authenticated;
drop trigger if exists on_auth_user_deleted on auth.users;
create trigger on_auth_user_deleted after delete on auth.users
  for each row execute function private.on_auth_user_deleted();

-- "senza app" si cambia solo dal database (unione), mai dall'app
create or replace function private.guard_offline()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select auth.uid()) is not null then new.offline := old.offline; end if;
  return new;
end $$;
drop trigger if exists guard_offline on public.profiles;
create trigger guard_offline before update on public.profiles
  for each row execute function private.guard_offline();

-- ===== 2. Nuovo cliente senza app (tutto lo staff approvato) =====
create or replace function public.create_offline_client(
  p_first_name text, p_last_name text, p_phone text default null, p_email text default null,
  p_birth_date date default null, p_notes text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  my_role public.user_role;
  new_id uuid := gen_random_uuid();
  em text := nullif(lower(btrim(coalesce(p_email, ''))), '');
begin
  if not (private.is_staff() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  select role into my_role from public.profiles where id = me;
  if length(btrim(coalesce(p_first_name, ''))) not between 1 and 60 or length(btrim(coalesce(p_last_name, ''))) not between 1 and 60 then
    raise exception 'Nome e cognome sono obbligatori (max 60 caratteri)';
  end if;
  if em is not null and (length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then raise exception 'Email non valida'; end if;
  if em is not null and exists (select 1 from public.profiles where offline and lower(email) = em) then
    raise exception 'C''è già un cliente senza app con questa email';
  end if;
  if p_birth_date is not null and (p_birth_date > current_date or p_birth_date < date '1900-01-01') then raise exception 'Data di nascita non valida'; end if;
  if length(coalesce(p_phone, '')) > 30 or length(coalesce(p_notes, '')) > 2000 then raise exception 'Testo troppo lungo'; end if;

  insert into public.profiles (id, role, offline, first_name, last_name, phone, email, birth_date,
    trainer_id, approval_status, approved_at, approved_by)
  values (new_id, 'client', true, btrim(p_first_name), btrim(p_last_name), nullif(btrim(coalesce(p_phone, '')), ''), em, p_birth_date,
    case when my_role = 'trainer' then me end, 'approved', now(), me);
  if nullif(btrim(coalesce(p_notes, '')), '') is not null then
    insert into public.client_notes (client_id, author_id, body) values (new_id, me, btrim(p_notes));
  end if;
  return new_id;
end $$;
revoke execute on function public.create_offline_client(text, text, text, text, date, text) from public, anon;
grant execute on function public.create_offline_client(text, text, text, text, date, text) to authenticated;

-- ===== 3. Tessere legate al cliente =====
alter table public.manual_cards add column if not exists user_id uuid references public.profiles(id) on delete cascade;
alter table public.manual_cards alter column client_id drop not null;
create index if not exists manual_cards_user_idx on public.manual_cards(user_id);

-- ===== 5. Clienti a mano esistenti -> clienti senza app (o account già collegato con 0021) =====
do $$
declare
  mc public.manual_clients;
  pid uuid;
  staff_role public.user_role;
begin
  for mc in select * from public.manual_clients where profile_id is null order by created_at loop
    pid := gen_random_uuid();
    select role into staff_role from public.profiles where id = mc.created_by;
    insert into public.profiles (id, role, offline, first_name, last_name, phone, email, birth_date,
      trainer_id, approval_status, approved_at, approved_by, created_at)
    values (pid, 'client', true, mc.first_name, mc.last_name, mc.phone,
      case when mc.email is not null and not exists (select 1 from public.profiles p where p.offline and lower(p.email) = lower(mc.email)) then lower(mc.email) end,
      mc.birth_date, case when staff_role = 'trainer' then mc.created_by end, 'approved', mc.created_at, mc.created_by, mc.created_at);
    if mc.height_cm is not null or mc.weight_kg is not null then
      insert into public.measurements (user_id, measured_on, weight_kg, height_cm, notes, created_by)
      values (pid, mc.updated_at::date, mc.weight_kg, mc.height_cm, 'Dalla scheda cliente a mano', mc.created_by);
    end if;
    if mc.cert_ok and mc.cert_expires_on is not null then
      insert into public.medical_certificates (user_id, kind, expires_on, verified) values (pid, 'Non agonistico', mc.cert_expires_on, true);
    elsif mc.cert_ok then
      insert into public.client_notes (client_id, author_id, body) values (pid, mc.created_by, 'Certificato medico consegnato (scadenza non segnata)');
    end if;
    if mc.notes is not null then
      insert into public.client_notes (client_id, author_id, body, created_at) values (pid, mc.created_by, mc.notes, mc.created_at);
    end if;
    update public.manual_clients set profile_id = pid where id = mc.id;
  end loop;
  update public.manual_cards k set user_id = c.profile_id
    from public.manual_clients c where c.id = k.client_id and k.user_id is null and c.profile_id is not null;
end $$;
alter table public.manual_cards alter column user_id set not null;

-- RLS delle tessere: come il resto dei dati del cliente (il trainer vede quelle dei suoi clienti)
drop policy if exists mk_select on public.manual_cards;
drop policy if exists mk_insert on public.manual_cards;
drop policy if exists mk_update on public.manual_cards;
drop policy if exists mk_delete on public.manual_cards;
create policy mk_select on public.manual_cards for select to authenticated
  using (private.is_staff() and private.is_approved() and private.can_view_client(user_id));
create policy mk_insert on public.manual_cards for insert to authenticated
  with check (private.is_staff() and private.is_approved() and private.can_view_client(user_id));
create policy mk_update on public.manual_cards for update to authenticated
  using (private.is_staff() and private.is_approved() and private.can_view_client(user_id))
  with check (private.is_staff() and private.is_approved() and private.can_view_client(user_id));
create policy mk_delete on public.manual_cards for delete to authenticated
  using (private.is_front() and private.is_approved());
revoke insert, update on public.manual_cards from authenticated;
grant insert (user_id, title, layout, cells, completed, paid, paid_on, amount_cents, notes),
      update (title, layout, cells, completed, paid, paid_on, amount_cents, notes)
  on public.manual_cards to authenticated;

-- l'archivio dei clienti a mano non si modifica più
revoke insert, update on public.manual_clients from authenticated;

-- il cliente vede le sue tessere (sola lettura, senza le note dello staff)
create or replace function public.my_manual_cards()
returns table (id uuid, title text, layout text, cells jsonb, completed boolean, paid boolean, paid_on date, amount_cents int, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.id, k.title, k.layout, k.cells, k.completed, k.paid, k.paid_on, k.amount_cents, k.created_at
  from public.manual_cards k
  where k.user_id = (select auth.uid()) and private.is_approved()
  order by k.created_at desc
$$;
revoke execute on function public.my_manual_cards() from public, anon;
grant execute on function public.my_manual_cards() to authenticated;

-- ===== 4. Unione scheda senza app -> account (solo admin) =====
drop function if exists public.link_manual_client(uuid, uuid, boolean);
drop function if exists public.unlink_manual_client(uuid);

create or replace function public.merge_offline_client(p_offline uuid, p_account uuid, p_force boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  o public.profiles;
  a public.profiles;
  auth_email text;
  confirmed boolean;
  r record;
begin
  if not (private.is_admin() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  if p_offline = p_account then raise exception 'Scegli due schede diverse'; end if;
  select * into o from public.profiles where id = p_offline for update;
  if not found or not o.offline then raise exception 'Cliente senza app non trovato'; end if;
  select * into a from public.profiles where id = p_account for update;
  if not found or a.offline then raise exception 'Account non trovato'; end if;
  if a.role <> 'client' then raise exception 'Si uniscono solo account di clienti'; end if;
  if a.approval_status = 'rejected' then raise exception 'Questo account è stato rifiutato'; end if;

  -- stessa email e confermata: va bene; altrimenti l'admin deve confermare di aver riconosciuto la persona
  select u.email, u.email_confirmed_at is not null into auth_email, confirmed from auth.users u where u.id = p_account;
  if not coalesce(p_force, false) and not (
    o.email is not null and lower(o.email) = lower(coalesce(auth_email, '')) and coalesce(confirmed, false)
  ) then
    raise exception 'L''email non coincide o non è confermata: conferma di aver riconosciuto la persona';
  end if;

  -- gli avvisi automatici mandati alla scheda senza app non servono
  delete from public.notifications where user_id = p_offline;

  -- sposta all'account ogni riga che punta alla scheda senza app (tutte le tabelle collegate a profiles)
  for r in
    select c.conrelid::regclass as tbl, a2.attname as col
    from pg_constraint c
    join pg_attribute a2 on a2.attrelid = c.conrelid and a2.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and array_length(c.conkey, 1) = 1
  loop
    begin
      execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_account, p_offline;
    exception when unique_violation then
      -- c'è già la stessa riga sull'account (es. un traguardo): tiene quella dell'account
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_offline;
    end;
  end loop;

  -- dati anagrafici: solo dove l'account non li ha
  update public.profiles set
    phone = coalesce(phone, o.phone),
    birth_date = coalesce(birth_date, o.birth_date),
    gender = coalesce(gender, o.gender),
    avatar_url = coalesce(avatar_url, o.avatar_url),
    trainer_id = coalesce(trainer_id, o.trainer_id)
  where id = p_account;

  insert into public.audit_log (actor_id, action, table_name, row_id, details)
  values (me, 'merge', 'profiles', p_account::text, jsonb_build_object('offline', to_jsonb(o), 'forced', coalesce(p_force, false)));
  delete from public.profiles where id = p_offline;
end $$;
revoke execute on function public.merge_offline_client(uuid, uuid, boolean) from public, anon;
grant execute on function public.merge_offline_client(uuid, uuid, boolean) to authenticated;

-- controllo: clienti senza app creati, tessere tutte assegnate, funzioni presenti
select (select count(*) from public.profiles where offline) as clienti_senza_app,
       (select count(*) from public.manual_cards where user_id is null) as tessere_senza_cliente,
       (select count(*) from pg_proc where proname in ('create_offline_client','merge_offline_client','my_manual_cards')) as funzioni;
