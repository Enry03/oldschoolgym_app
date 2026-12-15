-- 0021: collegare un "cliente a mano" al suo account dell'app.
-- Lo staff scrive l'email nella scheda del cliente a mano. Quando quella persona si iscrive dall'app,
-- l'admin la approva come sempre e nella stessa schermata la collega al cliente a mano.
-- Il collegamento lo fa solo l'admin, con una funzione del database:
--  * con la stessa email dell'account, già confermata (link ricevuto via email), basta l'ok dell'admin;
--  * con email diversa o mancante serve la conferma esplicita (p_force), cioè l'admin ha visto la persona.
-- Al collegamento i dati del cliente a mano passano all'account:
--  telefono (se manca), altezza/peso -> misure, certificato -> certificati (verificato), note -> note interne staff.
-- Le tessere ingressi restano dove sono, collegate al cliente: lo staff continua a usarle
-- e il cliente le vede in sola lettura dall'app (my_manual_cards, senza le note dello staff).
-- Si può rieseguire.

-- ===== Email nella scheda del cliente a mano =====
alter table public.manual_clients add column if not exists email text;
alter table public.manual_clients drop constraint if exists manual_clients_email_check;
alter table public.manual_clients add constraint manual_clients_email_check
  check (email is null or (length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'));
-- una sola scheda per email, così il collegamento non è mai ambiguo
create unique index if not exists manual_clients_email_uq on public.manual_clients (lower(email)) where email is not null;

grant insert (email), update (email) on public.manual_clients to authenticated;

-- registro attività anche per collegamenti e scollegamenti
drop trigger if exists audit_manual_clients_link on public.manual_clients;
create trigger audit_manual_clients_link after update of profile_id on public.manual_clients
  for each row execute function private.audit();

-- ===== Collegamento (solo admin) =====
create or replace function public.link_manual_client(p_manual uuid, p_profile uuid, p_force boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  mc public.manual_clients;
  target public.profiles;
  auth_email text;
  confirmed boolean;
begin
  if not (private.is_admin() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  select * into mc from public.manual_clients where id = p_manual for update;
  if not found then raise exception 'Cliente a mano non trovato'; end if;
  if mc.profile_id = p_profile then return; end if;
  if mc.profile_id is not null then raise exception 'Questo cliente a mano è già collegato a un altro account: scollegalo prima'; end if;
  select * into target from public.profiles where id = p_profile for update;
  if not found then raise exception 'Account non trovato'; end if;
  if target.role <> 'client' then raise exception 'Si collegano solo account di clienti'; end if;
  if target.approval_status = 'rejected' then raise exception 'Questo account è stato rifiutato'; end if;
  if exists (select 1 from public.manual_clients where profile_id = p_profile) then
    raise exception 'Questo account è già collegato a un altro cliente a mano';
  end if;

  -- stessa email e confermata: va bene; altrimenti l'admin deve confermare di aver riconosciuto la persona
  select u.email, u.email_confirmed_at is not null into auth_email, confirmed from auth.users u where u.id = p_profile;
  if not coalesce(p_force, false) and not (
    mc.email is not null and lower(mc.email) = lower(coalesce(auth_email, '')) and coalesce(confirmed, false)
  ) then
    raise exception 'L''email non coincide o non è confermata: conferma di aver riconosciuto la persona';
  end if;

  update public.manual_clients set profile_id = p_profile where id = p_manual;

  -- dati anagrafici: solo dove l'account non li ha già
  update public.profiles set phone = coalesce(phone, mc.phone) where id = p_profile and phone is null and mc.phone is not null;

  -- misure iniziali
  if mc.height_cm is not null or mc.weight_kg is not null then
    insert into public.measurements (user_id, measured_on, weight_kg, height_cm, notes, created_by)
    values (p_profile, mc.updated_at::date, mc.weight_kg, mc.height_cm, 'Dalla scheda cliente a mano', me);
  end if;

  -- certificato consegnato in palestra (serve la scadenza: senza non si può registrare)
  if mc.cert_ok and mc.cert_expires_on is not null
     and not exists (select 1 from public.medical_certificates where user_id = p_profile and expires_on = mc.cert_expires_on) then
    insert into public.medical_certificates (user_id, kind, expires_on, verified)
    values (p_profile, 'Non agonistico', mc.cert_expires_on, true);
  end if;

  -- note: restano interne allo staff
  if mc.notes is not null then
    insert into public.client_notes (client_id, author_id, body)
    values (p_profile, me, 'Dalla scheda cliente a mano: ' || mc.notes);
  end if;
end $$;
revoke execute on function public.link_manual_client(uuid, uuid, boolean) from public, anon;
grant execute on function public.link_manual_client(uuid, uuid, boolean) to authenticated;

-- Scollegare (in caso di errore). I dati già copiati restano sull'account: l'admin li corregge a mano.
create or replace function public.unlink_manual_client(p_manual uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_admin() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  update public.manual_clients set profile_id = null where id = p_manual;
  if not found then raise exception 'Cliente a mano non trovato'; end if;
end $$;
revoke execute on function public.unlink_manual_client(uuid) from public, anon;
grant execute on function public.unlink_manual_client(uuid) to authenticated;

-- ===== Il cliente vede le sue tessere (sola lettura, senza note dello staff) =====
create or replace function public.my_manual_cards()
returns table (id uuid, title text, layout text, cells jsonb, completed boolean, paid boolean, paid_on date, amount_cents int, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.id, k.title, k.layout, k.cells, k.completed, k.paid, k.paid_on, k.amount_cents, k.created_at
  from public.manual_cards k
  join public.manual_clients c on c.id = k.client_id
  where c.profile_id = (select auth.uid()) and private.is_approved()
  order by k.created_at desc
$$;
revoke execute on function public.my_manual_cards() from public, anon;
grant execute on function public.my_manual_cards() to authenticated;

-- controllo: deve restituire 3 righe
select proname from pg_proc where proname in ('link_manual_client','unlink_manual_client','my_manual_cards');
