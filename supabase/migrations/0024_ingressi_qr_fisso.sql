-- 0024: ingressi liberi con il QR fisso al muro, segnati sulla tessera, e prenotazione facoltativa di una fascia oraria.
-- Richiede 0023 (clienti senza app, tessere legate al cliente con manual_cards.user_id).
--
-- 1. QR fisso: un codice della palestra stampato al muro. Il QR apre la pagina "Entra" dell'app
--    (https://<sito>/app/entra?q=<codice>); il cliente, con l'accesso fatto, registra l'ingresso.
--    Regole: solo in orario di apertura (30 minuti di margine), un ingresso al giorno, limite tentativi.
--    L'admin può cambiare il codice (il vecchio QR smette di funzionare) se c'è un abuso.
-- 2. Ogni ingresso (QR, tablet, staff) passa da private.do_checkin: resta in checkins (unica fonte, per
--    "in sala ora" e statistiche) e in più scrive data e ora nella prima casella libera della tessera
--    attiva. Se non c'è una tessera usa l'abbonamento dell'app (a tempo o a ingressi).
-- 3. Lo staff registra un ingresso anche con data e ora passate (per chi non usa l'app) e può annullarlo:
--    la casella della tessera torna vuota (se nessuno l'ha cambiata nel frattempo).
-- 0. Certificato e foto non più obbligatori (avviso allo staff al posto del blocco).
-- 4. Prenotazione facoltativa: il cliente (o lo staff per lui) prenota una fascia di un'ora. Max una al giorno,
--    fino a 14 giorni avanti, al massimo gym_settings.max_capacity persone nella stessa ora.
-- Si può rieseguire.

-- ===== 0. Decisione di Enrico (2026-12-15): iscrizione e ingresso anche senza certificato e senza foto =====
-- Il certificato resta da consegnare: lo staff vede l'avviso su ogni ingresso. Gli interruttori restano in Admin → Impostazioni.
update public.gym_settings set block_without_certificate = false, require_photo_for_approval = false where id = 1;

-- ===== 1. QR fisso =====
create table if not exists private.gym_qr (
  id int primary key default 1 check (id = 1),
  code text not null check (code ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id) on delete set null
);
revoke all on private.gym_qr from public, anon, authenticated;
insert into private.gym_qr (id, code) values (1, encode(extensions.gen_random_bytes(16), 'hex')) on conflict (id) do nothing;

-- solo l'admin vede il codice (per stampare il QR) e lo cambia
create or replace function public.admin_gym_qr(p_rotate boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare q private.gym_qr;
begin
  if not (private.is_admin() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  if coalesce(p_rotate, false) then
    update private.gym_qr set code = encode(extensions.gen_random_bytes(16), 'hex'), created_at = now(), created_by = (select auth.uid())
      where id = 1 returning * into q;
    insert into public.audit_log (actor_id, action, table_name, row_id, details)
      values ((select auth.uid()), 'rotate', 'gym_qr', '1', '{}'::jsonb);
  else
    select * into q from private.gym_qr where id = 1;
  end if;
  return jsonb_build_object('code', q.code, 'created_at', q.created_at);
end $$;

-- palestra aperta in quel momento? (orari di gym_settings, ora di Roma, margine di 30 minuti)
create or replace function private.gym_open_at(p_ts timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.gym_settings s, jsonb_array_elements(s.opening_hours) h
    where s.id = 1
      and (h ->> 'day')::int = extract(dow from (p_ts at time zone 'Europe/Rome'))::int
      and nullif(h ->> 'open', '') is not null and nullif(h ->> 'close', '') is not null
      and (p_ts at time zone 'Europe/Rome')
          between (p_ts at time zone 'Europe/Rome')::date + (h ->> 'open')::time - interval '30 minutes'
              and (p_ts at time zone 'Europe/Rome')::date + (h ->> 'close')::time + interval '30 minutes'
  )
$$;

-- ===== 2. Ingressi: come e dove sono stati segnati =====
alter table public.checkins drop constraint if exists checkins_method_check;
alter table public.checkins add constraint checkins_method_check check (method in ('staff','kiosk','qr'));
alter table public.checkins
  add column if not exists card_id uuid references public.manual_cards(id) on delete set null,
  add column if not exists card_mark jsonb,           -- {"r":riga,"c":[colonne],"v":[testi]} scritti sulla tessera
  add column if not exists membership_id uuid references public.memberships(id) on delete set null,
  add column if not exists entry_counted boolean not null default false,  -- ha scalato un ingresso dall'abbonamento
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.profiles(id) on delete set null;
create index if not exists checkins_card_idx on public.checkins(card_id);

-- Prima casella libera della tessera e testi da scrivere.
-- boxes: prima casella vuota, "gg/mm hh:mm". rows: prima riga vuota (dopo i titoli), data nella colonna
-- "Data"/"Giorno" (altrimenti la prima) e ora nella colonna "Ora"/"Orario" se c'è, altrimenti insieme alla data.
-- Se le righe sono finite ne aggiunge una (max 101 righe come il controllo della tabella).
create or replace function private.card_mark(k public.manual_cards, p_at timestamptz)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  t timestamp := p_at at time zone 'Europe/Rome';
  nrows int := jsonb_array_length(k.cells);
  ncols int := jsonb_array_length(k.cells -> 0);
  r int; c int; dcol int; tcol int;
  hdr text;
begin
  if k.layout = 'boxes' then
    for r in 0 .. nrows - 1 loop
      for c in 0 .. jsonb_array_length(k.cells -> r) - 1 loop
        if btrim(coalesce(k.cells -> r ->> c, '')) = '' then
          return jsonb_build_object('r', r, 'c', jsonb_build_array(c), 'v', jsonb_build_array(to_char(t, 'DD/MM HH24:MI')));
        end if;
      end loop;
    end loop;
    return null;  -- tessera piena
  end if;

  for c in 0 .. ncols - 1 loop
    hdr := coalesce(k.cells -> 0 ->> c, '');
    if dcol is null and hdr ~* '(data|giorno)' then dcol := c; end if;
    if tcol is null and hdr ~* '(^|\s)(ora|orario)(\s|$)' then tcol := c; end if;
  end loop;
  dcol := coalesce(dcol, 0);
  if tcol = dcol then tcol := null; end if;

  r := null;
  for c in 1 .. nrows - 1 loop
    if not exists (select 1 from jsonb_array_elements_text(k.cells -> c) x where btrim(x) <> '') then r := c; exit; end if;
  end loop;
  if r is null then
    if nrows >= 101 then return null; end if;
    r := nrows;  -- riga nuova
  end if;
  if tcol is null then
    return jsonb_build_object('r', r, 'c', jsonb_build_array(dcol), 'v', jsonb_build_array(to_char(t, 'DD/MM/YY HH24:MI')));
  end if;
  return jsonb_build_object('r', r, 'c', jsonb_build_array(dcol, tcol), 'v', jsonb_build_array(to_char(t, 'DD/MM/YY'), to_char(t, 'HH24:MI')));
end $$;

-- applica (o toglie, con p_clear) il segno sulla tessera
create or replace function private.card_apply(p_card uuid, p_mark jsonb, p_clear boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  k public.manual_cards;
  v_cells jsonb;
  r int := (p_mark ->> 'r')::int;
  i int;
  c int;
  v text;
begin
  select * into k from public.manual_cards where id = p_card for update;
  if not found then return; end if;
  v_cells := k.cells;
  if not p_clear and r >= jsonb_array_length(v_cells) then
    -- riga nuova, larga come i titoli
    v_cells := v_cells || jsonb_build_array((select coalesce(jsonb_agg(''::text), '[]'::jsonb) from generate_series(1, jsonb_array_length(v_cells -> 0))));
  end if;
  if r >= jsonb_array_length(v_cells) then return; end if;
  for i in 0 .. jsonb_array_length(p_mark -> 'c') - 1 loop
    c := (p_mark -> 'c' ->> i)::int;
    v := p_mark -> 'v' ->> i;
    if c >= jsonb_array_length(v_cells -> r) then continue; end if;
    if p_clear then
      -- toglie solo se la casella contiene ancora quello che era stato scritto
      if v_cells -> r ->> c = v then v_cells := jsonb_set(v_cells, array[r::text, c::text], '""'::jsonb); end if;
    else
      v_cells := jsonb_set(v_cells, array[r::text, c::text], to_jsonb(v));
    end if;
  end loop;
  update public.manual_cards set cells = v_cells where id = k.id;
end $$;

-- Unico punto in cui si decide e si registra un ingresso (QR, tablet, staff).
-- p_method: 'qr' | 'kiosk' | 'staff'. p_at: data e ora dell'ingresso (solo staff, per segnare ingressi passati).
drop function if exists private.do_checkin(uuid, uuid, uuid);
create or replace function private.do_checkin(p_user uuid, p_staff uuid, p_kiosk uuid, p_method text default null, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  m public.memberships;
  k public.manual_cards;
  mark jsonb;
  v_at timestamptz := coalesce(p_at, now());
  meth text := coalesce(p_method, case when p_kiosk is not null then 'kiosk' else 'staff' end);
  cert_ok boolean;
  need_cert boolean;
  ok boolean := true;
  why text := null;
  warn text := null;
  cid uuid;
  left_boxes int;
  plan text;
begin
  -- serializza gli ingressi della stessa persona: niente doppio scalo con due richieste parallele
  perform pg_advisory_xact_lock(hashtextextended('checkin:' || p_user::text, 0));

  select * into p from public.profiles where id = p_user;
  if not found then
    return jsonb_build_object('found', false, 'allowed', false, 'reason', 'Utente non trovato');
  end if;
  m := private.active_membership(p.id, (v_at at time zone 'Europe/Rome')::date);
  select * into k from public.manual_cards where user_id = p.id and not completed order by created_at desc limit 1 for update;
  if k.id is not null then mark := private.card_mark(k, v_at); end if;
  select block_without_certificate into need_cert from public.gym_settings where id = 1;
  cert_ok := exists (select 1 from public.medical_certificates c where c.user_id = p.id and c.verified and c.expires_on >= (v_at at time zone 'Europe/Rome')::date);

  if not p.is_active then ok := false; why := 'Account disattivato';
  elsif not private.is_approved(p.id) then ok := false; why := 'Iscrizione non approvata';
  elsif mark is null and m.id is null then
    ok := false;
    why := case when k.id is not null then 'Tessera finita: chiedi al gestore quella nuova' else 'Nessuna tessera o abbonamento attivo: chiedi al gestore' end;
  elsif need_cert and not cert_ok then
    if meth = 'staff' then
      warn := 'Certificato medico mancante, scaduto o non verificato';  -- lo staff è presente: registra e avvisa
    else
      ok := false; why := 'Certificato medico mancante, scaduto o non verificato';
    end if;
  end if;

  -- senza blocco (scelta di Enrico): si entra lo stesso, lo staff vede l'avviso nell'elenco ingressi
  if ok and not cert_ok and warn is null then warn := 'Certificato medico da consegnare o scaduto'; end if;

  -- già entrato: col QR una volta al giorno, per lo staff entro 3 ore dallo stesso orario
  if ok and exists (
    select 1 from public.checkins x where x.user_id = p.id and x.allowed and x.cancelled_at is null
      and case when meth = 'staff'
               then x.checked_at between v_at - interval '3 hours' and v_at + interval '3 hours'
               else (x.checked_at at time zone 'Europe/Rome')::date = (v_at at time zone 'Europe/Rome')::date end
  ) then
    return jsonb_build_object('found', true, 'allowed', true, 'duplicate', true,
      'name', p.first_name || ' ' || p.last_name, 'avatar_url', p.avatar_url,
      'plan', coalesce(case when mark is not null then k.title end, m.plan_name), 'end_date', m.end_date, 'entries_left', m.entries_left,
      'reason', 'Ingresso già registrato');
  end if;

  if not ok then mark := null; end if;
  if mark is null then k := null; end if;

  insert into public.checkins (user_id, checked_at, allowed, reason, staff_id, method, kiosk_id, card_id, card_mark, membership_id, entry_counted)
  values (p.id, v_at, ok, coalesce(why, warn), p_staff, meth, p_kiosk, k.id, mark,
          case when ok and mark is null then m.id end,
          ok and mark is null and m.entries_left is not null)
  returning id into cid;

  if ok and mark is not null then
    perform private.card_apply(k.id, mark, false);
    select * into k from public.manual_cards where id = k.id;
    if k.layout = 'boxes' then
      select count(*) into left_boxes from jsonb_array_elements(k.cells) rw, jsonb_array_elements_text(rw) x where btrim(x) = '';
    end if;
    plan := k.title;
  elsif ok and m.entries_left is not null then
    update public.memberships set entries_left = entries_left - 1 where id = m.id and entries_left > 0 returning * into m;
  end if;
  if ok and mark is null then plan := m.plan_name; end if;

  if ok then
    update public.bookings b set status = 'attended', updated_at = now()
      from public.sessions s
      where b.session_id = s.id and b.user_id = p.id and b.status = 'booked'
        and s.starts_at between v_at - interval '1 hour' and v_at + interval '2 hours';
    update public.visit_bookings set status = 'attended', updated_at = now()
      where user_id = p.id and status = 'booked' and day = (v_at at time zone 'Europe/Rome')::date;
  end if;

  return jsonb_build_object('found', true, 'allowed', ok, 'duplicate', false, 'reason', coalesce(why, warn), 'checkin_id', cid,
    'name', p.first_name || ' ' || p.last_name, 'avatar_url', p.avatar_url,
    'plan', plan, 'end_date', case when mark is null then m.end_date end,
    'entries_left', case when mark is not null then left_boxes else m.entries_left end,
    'card_mark', case when ok then mark -> 'v' end,
    'certificate_ok', cert_ok);
end $$;

-- ===== Cliente: inquadra il QR fisso (o apre il link del QR) =====
create or replace function public.qr_checkin(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  failed int;
  res jsonb;
begin
  if uid is null then raise exception 'Devi effettuare l''accesso'; end if;

  select count(*) into failed from private.checkin_attempts
    where user_id = uid and not ok and created_at > now() - interval '10 minutes';
  if failed >= 10 then
    return jsonb_build_object('status', 'rate_limited', 'allowed', false,
      'reason', 'Troppi tentativi: riprova tra qualche minuto o chiedi in sala');
  end if;

  if p_code is null or p_code !~ '^[0-9a-f]{32}$' or not exists (select 1 from private.gym_qr where code = p_code) then
    insert into private.checkin_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('status', 'invalid', 'allowed', false, 'reason', 'QR non valido: usa quello appeso in palestra');
  end if;

  if not private.gym_open_at(now()) then
    insert into private.checkin_attempts (user_id, ok) values (uid, false);
    return jsonb_build_object('status', 'closed', 'allowed', false, 'reason', 'La palestra ora è chiusa: l''ingresso si segna solo negli orari di apertura');
  end if;

  res := private.do_checkin(uid, null, null, 'qr', null);
  insert into private.checkin_attempts (user_id, ok) values (uid, (res ->> 'allowed')::boolean);
  delete from private.checkin_attempts where user_id = uid and created_at < now() - interval '1 day';
  return res || jsonb_build_object('status',
    case when not (res ->> 'allowed')::boolean then 'denied' when (res ->> 'duplicate')::boolean then 'duplicate' else 'ok' end);
end $$;

-- ===== Staff: registra un ingresso (anche passato) e lo annulla =====
create or replace function public.staff_checkin(p_user uuid, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not (private.is_staff() and private.is_approved() and private.can_view_client(p_user)) then raise exception 'Non autorizzato'; end if;
  if p_at is not null and (p_at > now() + interval '5 minutes' or p_at < now() - interval '90 days') then
    raise exception 'Data non valida: si possono segnare ingressi degli ultimi 90 giorni';
  end if;
  return private.do_checkin(p_user, (select auth.uid()), null, 'staff', p_at);
end $$;

-- il pass personale letto dallo staff usa la stessa logica
create or replace function public.checkin(p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not private.is_staff() or not private.is_approved() then raise exception 'Non autorizzato'; end if;
  select id into uid from public.profiles where qr_token = p_token;
  if uid is null then
    return jsonb_build_object('found', false, 'allowed', false, 'reason', 'QR non riconosciuto');
  end if;
  return private.do_checkin(uid, (select auth.uid()), null, 'staff', null);
end $$;

create or replace function public.staff_cancel_checkin(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare x public.checkins;
begin
  if not (private.is_staff() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  select * into x from public.checkins where id = p_id for update;
  if not found or not private.can_view_client(x.user_id) then raise exception 'Ingresso non trovato'; end if;
  if x.cancelled_at is not null then return; end if;
  if x.allowed and x.card_id is not null and x.card_mark is not null then
    perform private.card_apply(x.card_id, x.card_mark, true);
  end if;
  if x.allowed and x.entry_counted and x.membership_id is not null then
    update public.memberships set entries_left = entries_left + 1 where id = x.membership_id and entries_left is not null;
  end if;
  update public.checkins set allowed = false, cancelled_at = now(), cancelled_by = (select auth.uid()),
    reason = 'Annullato dallo staff' where id = x.id;
  insert into public.audit_log (actor_id, action, table_name, row_id, details)
    values ((select auth.uid()), 'cancel', 'checkins', x.id::text, to_jsonb(x));
end $$;

-- ===== 4. Prenotazione facoltativa di una fascia oraria =====
create table if not exists public.visit_bookings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  start_time time not null,
  note text check (note is null or length(note) <= 200),
  status text not null default 'booked' check (status in ('booked','cancelled','attended')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists visit_bookings_one_per_day on public.visit_bookings(user_id, day) where status <> 'cancelled';
create index if not exists visit_bookings_day_idx on public.visit_bookings(day);
drop trigger if exists visit_bookings_touch on public.visit_bookings;
create trigger visit_bookings_touch before update on public.visit_bookings for each row execute function private.touch_updated_at();

alter table public.visit_bookings enable row level security;
drop policy if exists vb_select on public.visit_bookings;
create policy vb_select on public.visit_bookings for select to authenticated
  using (private.is_approved() and private.can_view_client(user_id));
-- si scrive solo con le funzioni qui sotto
revoke all on public.visit_bookings from anon, authenticated;
grant select on public.visit_bookings to authenticated;

-- fasce di un'ora che iniziano ogni 30 minuti, dentro l'orario di apertura del giorno
create or replace function private.visit_slot_starts(p_day date)
returns setof time language sql stable security definer set search_path = '' as $$
  select g::time from public.gym_settings s, jsonb_array_elements(s.opening_hours) h,
    generate_series(p_day + (h ->> 'open')::time, p_day + (h ->> 'close')::time - interval '1 hour', interval '30 minutes') g
  where s.id = 1 and (h ->> 'day')::int = extract(dow from p_day)::int
    and nullif(h ->> 'open', '') is not null and nullif(h ->> 'close', '') is not null
$$;

-- per ogni fascia: quante persone si sovrappongono (senza dire chi) e se è la mia
create or replace function public.visit_slots(p_day date)
returns table (start_time time, booked int, mine boolean)
language sql stable security definer set search_path = '' as $$
  select t,
    (select count(*)::int from public.visit_bookings b
      where b.day = p_day and b.status <> 'cancelled'
        and b.start_time > t - interval '1 hour' and b.start_time < t + interval '1 hour'),
    exists (select 1 from public.visit_bookings b
      where b.day = p_day and b.status <> 'cancelled' and b.start_time = t and b.user_id = (select auth.uid()))
  from private.visit_slot_starts(p_day) t
  where private.is_approved() and p_day between current_date and current_date + 14
  order by t
$$;

create or replace function public.book_visit(p_day date, p_start time, p_note text default null, p_user uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  target uuid := coalesce(p_user, me);
  cap int;
  n int;
  new_id uuid;
  p public.profiles;
begin
  if me is null or not private.is_approved() then raise exception 'Non autorizzato'; end if;
  if target <> me and not (private.is_staff() and private.can_view_client(target)) then raise exception 'Non autorizzato'; end if;
  select * into p from public.profiles where id = target;
  if not found or not p.is_active or not private.is_approved(target) then raise exception 'Cliente non attivo'; end if;
  if p_day is null or p_day < (now() at time zone 'Europe/Rome')::date or p_day > (now() at time zone 'Europe/Rome')::date + 14 then
    raise exception 'Si prenota da oggi a 14 giorni';
  end if;
  if not exists (select 1 from private.visit_slot_starts(p_day) t where t = p_start) then raise exception 'Fascia non disponibile'; end if;
  if p_day + p_start < (now() at time zone 'Europe/Rome') - interval '30 minutes' then raise exception 'Questa fascia è già passata'; end if;
  if length(coalesce(p_note, '')) > 200 then raise exception 'Nota troppo lunga (max 200 caratteri)'; end if;

  -- un posto alla volta per fascia: serializza le prenotazioni dello stesso giorno
  perform pg_advisory_xact_lock(hashtextextended('visit:' || p_day::text, 0));
  if exists (select 1 from public.visit_bookings where user_id = target and day = p_day and status <> 'cancelled') then
    raise exception 'C''è già una prenotazione per questo giorno: annullala per cambiare orario';
  end if;
  select max_capacity into cap from public.gym_settings where id = 1;
  select count(*) into n from public.visit_bookings b
    where b.day = p_day and b.status <> 'cancelled'
      and b.start_time > p_start - interval '1 hour' and b.start_time < p_start + interval '1 hour';
  if n >= coalesce(cap, 8) then raise exception 'Fascia piena: scegli un altro orario'; end if;

  insert into public.visit_bookings (user_id, day, start_time, note, created_by)
    values (target, p_day, p_start, nullif(btrim(coalesce(p_note, '')), ''), me)
    returning id into new_id;

  -- avvisa il trainer (o gli admin) se prenota il cliente da sé
  if target = me then
    perform private.notify(c, 'Nuova prenotazione',
      p.first_name || ' ' || p.last_name || ' viene ' || to_char(p_day, 'DD/MM') || ' alle ' || to_char(p_start, 'HH24:MI'),
      'booking', '/staff/checkin', 'visit:' || new_id::text || ':' || c::text)
    from private.coaches_of(target) c;
  end if;
  return new_id;
end $$;

create or replace function public.cancel_visit(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare b public.visit_bookings;
begin
  if not private.is_approved() then raise exception 'Non autorizzato'; end if;
  select * into b from public.visit_bookings where id = p_id for update;
  if not found or not (b.user_id = (select auth.uid()) or (private.is_staff() and private.can_view_client(b.user_id))) then
    raise exception 'Prenotazione non trovata';
  end if;
  if b.status <> 'booked' then raise exception 'Questa prenotazione non si può più annullare'; end if;
  update public.visit_bookings set status = 'cancelled' where id = b.id;
end $$;

-- ===== Permessi =====
revoke execute on function private.gym_open_at(timestamptz), private.card_mark(public.manual_cards, timestamptz),
  private.card_apply(uuid, jsonb, boolean), private.do_checkin(uuid, uuid, uuid, text, timestamptz),
  private.visit_slot_starts(date) from public, anon, authenticated;
revoke execute on function public.admin_gym_qr(boolean), public.qr_checkin(text), public.staff_checkin(uuid, timestamptz),
  public.checkin(uuid), public.staff_cancel_checkin(uuid), public.visit_slots(date),
  public.book_visit(date, time, text, uuid), public.cancel_visit(uuid) from public, anon;
grant execute on function public.admin_gym_qr(boolean), public.qr_checkin(text), public.staff_checkin(uuid, timestamptz),
  public.checkin(uuid), public.staff_cancel_checkin(uuid), public.visit_slots(date),
  public.book_visit(date, time, text, uuid), public.cancel_visit(uuid) to authenticated;

-- controllo: deve restituire qr_pronto = true, 7 funzioni e rls_prenotazioni = true
select exists (select 1 from private.gym_qr) as qr_pronto,
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('admin_gym_qr','qr_checkin','staff_checkin','staff_cancel_checkin','visit_slots','book_visit','cancel_visit')) as funzioni,
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'visit_bookings') as rls_prenotazioni;
