-- 0029: scadenza degli abbonamenti e delle tessere, giorni di chiusura, avvisi di scadenza.
-- - Carnet 12 ingressi = valido 5 settimane, 24 ingressi = 9 settimane dalla data di inizio.
-- - La scadenza si allunga di un giorno per ogni chiusura della palestra nel periodo
--   (festivi e chiusure scelte dal gestore; la domenica non conta: è già chiusa e già dentro le settimane).
-- - Vale per abbonamenti (memberships) e tessere (manual_cards), anche per quelli già attivi.
-- - Avvisi a cliente e gestore 7 giorni e 1 giorno prima della scadenza e quando restano 2/1/0 ingressi.

-- ===== 1. Giorni di chiusura =====
-- un giorno una volta sola (tolgo eventuali doppioni, resta il primo inserito)
delete from public.closures c using public.closures d
  where c.day = d.day and (c.created_at, c.id) > (d.created_at, d.id);
create unique index if not exists closures_day_key on public.closures(day);

-- Festivi italiani + 24/12 e 31/12, dal 2026 al 2030 (Pasqua è domenica: la segno per il calendario, non allunga nulla)
insert into public.closures (day, reason)
select d::date, r from (values
  ('01-01','Capodanno'), ('01-06','Epifania'), ('04-25','Festa della Liberazione'), ('05-01','Festa dei Lavoratori'),
  ('06-02','Festa della Repubblica'), ('08-15','Ferragosto'), ('11-01','Ognissanti'), ('12-08','Immacolata'),
  ('12-24','Vigilia di Natale'), ('12-25','Natale'), ('12-26','Santo Stefano'), ('12-31','San Silvestro')
) f(md, r), generate_series(2026, 2030) y, lateral (select (y || '-' || md)::date as d) x
where d >= date '2026-12-01'
union all
select e::date + k, case k when 0 then 'Pasqua' else 'Lunedì dell''Angelo (Pasquetta)' end
from unnest(array[date '2027-03-28', date '2028-04-16', date '2029-04-01', date '2030-04-21']) e, generate_series(0, 1) k
on conflict (day) do nothing;

-- Fine validità: start + giorni - 1, più un giorno per ogni chiusura (non di domenica) che cade nel periodo.
-- Ripete finché il periodo allungato non prende altre chiusure.
create or replace function private.valid_until(p_start date, p_days int)
returns date language plpgsql stable security definer set search_path = '' as $$
declare e date; n int; prev date;
begin
  if p_start is null or p_days is null or p_days < 1 then return null; end if;
  e := p_start + p_days - 1;
  loop
    prev := e;
    select count(*) into n from public.closures c
      where c.day between p_start and e and extract(dow from c.day) <> 0;
    e := p_start + p_days - 1 + n;
    exit when e = prev;
  end loop;
  return e;
end $$;

-- Giorni di validità per numero di ingressi (12 → 5 settimane, 24 → 9 settimane, altri: nessuna scadenza)
create or replace function private.days_for_entries(p_entries int)
returns int language sql immutable set search_path = '' as $$
  select case p_entries when 12 then 35 when 24 then 63 end
$$;

-- ===== 2. Listino =====
update public.plans set duration_days = private.days_for_entries(entries),
  features = case when exists (select 1 from unnest(features) f where f ilike 'Valido %') then features
                  else features || ('Valido ' || (private.days_for_entries(entries) / 7) || ' settimane (+ giorni di chiusura)') end
  where kind = 'entries' and private.days_for_entries(entries) is not null;

-- ===== 3. Abbonamenti =====
alter table public.memberships add column if not exists valid_days int check (valid_days is null or valid_days between 1 and 3660);
comment on column public.memberships.valid_days is 'Giorni di validità dalla data di inizio: la scadenza si ricalcola con chiusure e sospensioni';

create or replace function private.membership_defaults()
returns trigger language plpgsql security definer set search_path = '' as $$
declare pl public.plans;
begin
  if new.plan_id is not null and tg_op = 'INSERT' then
    select * into pl from public.plans where id = new.plan_id;
    if new.valid_days is null and new.end_date is null and pl.duration_days is not null then
      new.valid_days := pl.duration_days;
    end if;
    if new.entries_left is null and pl.kind = 'entries' then
      new.entries_left := pl.entries;
    end if;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := coalesce(new.created_by, (select auth.uid()));
  end if;
  if new.valid_days is not null then
    -- validità + giorni sospesi, allungata dalle chiusure
    new.end_date := private.valid_until(new.start_date,
      new.valid_days + coalesce(new.suspended_to - new.suspended_from + 1, 0));
  elsif tg_op = 'UPDATE' and new.suspended_to is not null and new.suspended_from is not null
     and (old.suspended_to is distinct from new.suspended_to or old.suspended_from is distinct from new.suspended_from)
     and new.end_date is not null then
    -- abbonamenti senza validità in giorni (vecchi): come prima
    new.end_date := new.end_date
      - coalesce(old.suspended_to - old.suspended_from + 1, 0)
      + (new.suspended_to - new.suspended_from + 1);
  end if;
  return new;
end $$;

-- abbonamenti già attivi da 12 / 24 ingressi: prendono la validità (il trigger calcola la scadenza)
update public.memberships m set valid_days = private.days_for_entries(coalesce(
    (select pl.entries from public.plans pl where pl.id = m.plan_id and pl.kind = 'entries'),
    case when m.plan_name ~* '(^|\D)12\s*ingress' then 12 when m.plan_name ~* '(^|\D)24\s*ingress' then 24 end))
  where m.valid_days is null and m.status in ('active','suspended');

-- ===== 4. Tessere =====
alter table public.manual_cards
  add column if not exists starts_on date,
  add column if not exists valid_days int check (valid_days is null or valid_days between 1 and 3660),
  add column if not exists expires_on date;

-- lo staff sceglie inizio e validità (la scadenza la calcola solo il server)
grant insert (starts_on, valid_days), update (starts_on, valid_days) on public.manual_cards to authenticated;

-- Ingressi totali della tessera: righe sotto i titoli, oppure caselle
create or replace function private.card_slots(k public.manual_cards)
returns int language sql immutable set search_path = '' as $$
  select case when k.layout = 'rows' then jsonb_array_length(k.cells) - 1
              else (select count(*)::int from jsonb_array_elements(k.cells) r, jsonb_array_elements(r) x) end
$$;
-- Ingressi ancora liberi (righe o caselle vuote)
create or replace function private.card_left(k public.manual_cards)
returns int language sql immutable set search_path = '' as $$
  select case when k.layout = 'rows' then
           (select count(*)::int from jsonb_array_elements(k.cells) with ordinality r(v, i)
             where i > 1 and not exists (select 1 from jsonb_array_elements_text(r.v) x where btrim(x) <> ''))
         else (select count(*)::int from jsonb_array_elements(k.cells) r, jsonb_array_elements_text(r) x where btrim(x) = '') end
$$;

create or replace function private.card_expiry()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.starts_on := coalesce(new.starts_on, (now() at time zone 'Europe/Rome')::date);
  new.expires_on := private.valid_until(new.starts_on, new.valid_days);
  return new;
end $$;
drop trigger if exists manual_cards_expiry on public.manual_cards;
create trigger manual_cards_expiry before insert or update on public.manual_cards
  for each row execute function private.card_expiry();

-- Tessere aperte già esistenti: inizio = primo ingresso (QR/staff o data scritta a mano "gg/mm" nella tessera),
-- altrimenti il giorno in cui è stata creata. Validità dal numero di ingressi (12 o 24).
create or replace function private.card_first_date(k public.manual_cards)
returns date language plpgsql stable set search_path = '' as $$
declare t text; m text[]; d date; best date; today date := (now() at time zone 'Europe/Rome')::date;
begin
  for t in select x from jsonb_array_elements(k.cells) with ordinality r(v, i), jsonb_array_elements_text(r.v) x
           where (k.layout = 'boxes' or i > 1) and btrim(x) <> '' loop
    m := regexp_match(t, '(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?');
    continue when m is null;
    begin
      if m[3] is not null then
        d := make_date(case when length(m[3]) = 2 then 2000 + m[3]::int else m[3]::int end, m[2]::int, m[1]::int);
      else
        d := make_date(extract(year from today)::int, m[2]::int, m[1]::int);
        if d > today then d := (d - interval '1 year')::date; end if;
      end if;
    exception when others then continue;
    end;
    if d <= today and d > today - 400 and (best is null or d < best) then best := d; end if;
  end loop;
  return best;
end $$;

update public.manual_cards k set
  starts_on = least(k.created_at::date,
                    (select min((c.checked_at at time zone 'Europe/Rome')::date) from public.checkins c where c.card_id = k.id and c.cancelled_at is null),
                    private.card_first_date(k)),
  valid_days = private.days_for_entries(private.card_slots(k))
  where not k.completed and k.starts_on is null;
-- le altre (chiuse o con numeri diversi) hanno solo la data di inizio, senza scadenza
update public.manual_cards k set starts_on = k.created_at::date where k.starts_on is null;

-- il cliente vede anche inizio e scadenza delle sue tessere
drop function if exists public.my_manual_cards();
create or replace function public.my_manual_cards()
returns table (id uuid, title text, layout text, cells jsonb, completed boolean, paid boolean, paid_on date, amount_cents int,
               created_at timestamptz, starts_on date, valid_days int, expires_on date)
language sql stable security definer set search_path = '' as $$
  select k.id, k.title, k.layout, k.cells, k.completed, k.paid, k.paid_on, k.amount_cents, k.created_at, k.starts_on, k.valid_days, k.expires_on
  from public.manual_cards k
  where k.user_id = (select auth.uid()) and private.is_approved()
  order by k.created_at desc
$$;
revoke execute on function public.my_manual_cards() from public, anon;
grant execute on function public.my_manual_cards() to authenticated;

-- ===== 5. Chiusure aggiunte o tolte: ricalcolo le scadenze aperte =====
create or replace function private.on_closures_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Europe/Rome')::date;
begin
  update public.memberships set valid_days = valid_days
    where valid_days is not null and (status in ('active','suspended') or (status = 'expired' and end_date >= today - 60));
  -- tornate valide grazie a una chiusura aggiunta
  update public.memberships set status = 'active'
    where status = 'expired' and valid_days is not null and end_date >= today and coalesce(entries_left, 1) > 0;
  update public.manual_cards set valid_days = valid_days where valid_days is not null and not completed;
  return null;
end $$;
drop trigger if exists closures_recalc on public.closures;
create trigger closures_recalc after insert or update or delete on public.closures
  for each statement execute function private.on_closures_change();

revoke execute on function private.valid_until(date, int), private.days_for_entries(int), private.card_slots(public.manual_cards),
  private.card_left(public.manual_cards), private.card_first_date(public.manual_cards), private.card_expiry(),
  private.on_closures_change() from public, anon, authenticated;

-- ===== 6. Ingressi: una tessera scaduta col QR non vale più (lo staff può segnarla con avviso) =====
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
  k_expired date;  -- tessera aperta ma scaduta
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
  -- tessera scaduta: col QR non vale più (si passa all'abbonamento, se c'è); lo staff la può ancora usare con avviso
  if k.id is not null and k.expires_on < (v_at at time zone 'Europe/Rome')::date then
    k_expired := k.expires_on;
    if meth <> 'staff' then mark := null; end if;
  end if;
  select block_without_certificate into need_cert from public.gym_settings where id = 1;
  cert_ok := exists (select 1 from public.medical_certificates c where c.user_id = p.id and c.verified and c.expires_on >= (v_at at time zone 'Europe/Rome')::date);

  if not p.is_active then ok := false; why := 'Account disattivato';
  elsif not private.is_approved(p.id) then ok := false; why := 'Iscrizione non approvata';
  elsif mark is null and m.id is null then
    ok := false;
    why := case when k_expired is not null then 'Tessera scaduta il ' || to_char(k_expired, 'DD/MM') || ': chiedi al gestore quella nuova'
                when k.id is not null then 'Tessera finita: chiedi al gestore quella nuova' else 'Nessuna tessera o abbonamento attivo: chiedi al gestore' end;
  elsif need_cert and not cert_ok then
    if meth = 'staff' then
      warn := 'Certificato medico mancante, scaduto o non verificato';  -- lo staff è presente: registra e avvisa
    else
      ok := false; why := 'Certificato medico mancante, scaduto o non verificato';
    end if;
  end if;

  -- senza blocco (scelta di Enrico): si entra lo stesso, lo staff vede l'avviso nell'elenco ingressi
  if ok and not cert_ok and warn is null then warn := 'Certificato medico da consegnare o scaduto'; end if;
  if ok and mark is not null and k_expired is not null then
    warn := concat_ws(' · ', warn, 'Tessera scaduta il ' || to_char(k_expired, 'DD/MM'));
  end if;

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

-- ===== 7. Avvisi automatici (cron ogni ora): scadenze e ingressi anche delle tessere, e al gestore =====
create or replace function private.run_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare r record; inact int; weeks int; daytime boolean;
begin
  update public.memberships set status = 'expired'
    where status = 'active' and end_date < current_date;

  -- abbonamenti e tessere in scadenza tra 7 giorni e domani: al cliente (se ha l'app) e al gestore
  for r in select m.id, m.user_id, m.end_date as d, m.plan_name as what, p.first_name, p.last_name, p.offline
           from public.memberships m join public.profiles p on p.id = m.user_id
           where m.status = 'active' and m.end_date in (current_date + 7, current_date + 1) and p.is_active
           union all
           select k.id, k.user_id, k.expires_on, k.title, p.first_name, p.last_name, p.offline
           from public.manual_cards k join public.profiles p on p.id = k.user_id
           where not k.completed and k.expires_on in (current_date + 7, current_date + 1) and p.is_active loop
    if not r.offline then
      perform private.notify(r.user_id, 'Abbonamento in scadenza ⏰',
        'Il tuo abbonamento "' || r.what || '" scade ' || case when r.d = current_date + 1 then 'domani' else 'il ' || to_char(r.d, 'DD/MM') end
          || '. Rinnovalo in reception!',
        'membership', '/app/abbonamento', 'exp-' || r.user_id || '-' || r.d || '-' || (r.d - current_date));
    end if;
    perform private.notify(a.id, 'Scade ' || case when r.d = current_date + 1 then 'domani' else 'il ' || to_char(r.d, 'DD/MM') end
        || ': ' || trim(r.first_name || ' ' || r.last_name),
      r.what || ' scade il ' || to_char(r.d, 'DD/MM/YYYY') || '.', 'membership', '/staff/clienti/' || r.user_id,
      'exp-staff-' || a.id || '-' || r.id || '-' || r.d || '-' || (r.d - current_date))
    from public.profiles a where a.role = 'admin' and a.is_active and private.is_approved(a.id);
  end loop;

  for r in select c.user_id, c.expires_on from public.medical_certificates c
           where c.expires_on in (current_date + 30, current_date + 7, current_date) loop
    perform private.notify(r.user_id, 'Certificato medico in scadenza 🩺',
      'Il certificato scade il ' || to_char(r.expires_on, 'DD/MM/YYYY') || '. Caricane uno nuovo dal profilo.',
      'certificate', '/app/profilo', 'cert-' || r.user_id || '-' || r.expires_on || '-' || (r.expires_on - current_date));
  end loop;

  for r in select p.id, p.first_name from public.profiles p
           where p.birth_date is not null and to_char(p.birth_date, 'MM-DD') = to_char(current_date, 'MM-DD') loop
    perform private.notify(r.id, 'Buon compleanno ' || r.first_name || '! 🎂',
      'Tutta la squadra OldSchool ti fa gli auguri. Passa in reception: c''è una sorpresa.',
      'birthday', '/app', 'bday-' || r.id || '-' || extract(year from current_date));
  end loop;

  for r in select b.user_id, s.id, s.title, s.starts_at from public.bookings b join public.sessions s on s.id = b.session_id
           where b.status = 'booked' and not s.is_cancelled and s.starts_at between now() + interval '1 hour' and now() + interval '3 hours' loop
    perform private.notify(r.user_id, 'Lezione tra poco 💪',
      r.title || ' alle ' || to_char(r.starts_at at time zone 'Europe/Rome', 'HH24:MI') || '. Ti aspettiamo!',
      'reminder', '/app/calendario', 'rem-' || r.user_id || '-' || r.id);
  end loop;

  -- solleciti pagamenti scaduti
  for r in select p.user_id, p.id, p.amount_cents, p.due_date from public.payments p
           where p.status = 'pending' and p.due_date is not null and p.due_date <= current_date loop
    perform private.notify(r.user_id, 'Pagamento in sospeso',
      'Hai un pagamento di € ' || to_char(r.amount_cents / 100.0, 'FM999990.00') || ' scaduto il ' || to_char(r.due_date, 'DD/MM') || '.',
      'payment', '/app/abbonamento', 'pay-' || r.id || '-' || current_date);
  end loop;

  -- no-show: lezioni passate senza presenza
  update public.bookings b set status = 'no_show', updated_at = now()
    from public.sessions s
    where b.session_id = s.id and b.status = 'booked' and s.ends_at < now() - interval '1 hour';

  -- ----- nuovi avvisi: solo di giorno (9-20 ora italiana), per non svegliare nessuno con le notifiche -----
  daytime := extract(hour from now() at time zone 'Europe/Rome') between 9 and 19;
  if not daytime then return; end if;
  select inactivity_days, plan_change_weeks into inact, weeks from public.gym_settings where id = 1;

  -- ingressi in esaurimento (2, 1, finiti), se non c'è già un altro abbonamento valido o un'altra tessera: cliente e gestore
  for r in select m.id, m.user_id, m.entries_left as n, m.plan_name as what, p.first_name, p.last_name, p.offline
           from public.memberships m join public.profiles p on p.id = m.user_id
           where m.status = 'active' and m.entries_left is not null and m.entries_left <= 2
             and (m.end_date is null or m.end_date >= current_date) and p.is_active
             and not exists (select 1 from public.memberships m2 where m2.user_id = m.user_id and m2.id <> m.id and m2.status = 'active'
                             and (m2.end_date is null or m2.end_date >= current_date) and coalesce(m2.entries_left, 1) > 0
                             and m2.start_date >= m.start_date)
           union all
           select k.id, k.user_id, private.card_left(k), k.title, p.first_name, p.last_name, p.offline
           from public.manual_cards k join public.profiles p on p.id = k.user_id
           where not k.completed and p.is_active and private.card_slots(k) >= 3 and private.card_left(k) <= 2
             and (k.expires_on is null or k.expires_on >= current_date)
             and not exists (select 1 from public.manual_cards k2 where k2.user_id = k.user_id and k2.id <> k.id
                             and not k2.completed and k2.created_at > k.created_at) loop
    if not r.offline then
      perform private.notify(r.user_id,
        case when r.n = 0 then 'Ingressi finiti 🥊' when r.n = 1 then 'Ti resta 1 ingresso' else 'Ti restano 2 ingressi' end,
        case when r.n = 0 then 'Il tuo abbonamento "' || r.what || '" è finito. Rinnovalo in reception per continuare ad allenarti.'
             else 'Il tuo abbonamento "' || r.what || '" sta per finire. Rinnovalo in reception quando vuoi.' end,
        'membership', '/app/abbonamento', 'entries-' || r.id || '-' || r.n);
    end if;
    perform private.notify(a.id,
      case when r.n = 0 then 'Ingressi finiti: ' else 'Ultimi ' || r.n || ' ingressi: ' end || trim(r.first_name || ' ' || r.last_name),
      r.what || case when r.n = 0 then ' è finito.' when r.n = 1 then ': resta 1 ingresso.' else ': restano 2 ingressi.' end,
      'membership', '/staff/clienti/' || r.user_id, 'entries-staff-' || a.id || '-' || r.id || '-' || r.n)
    from public.profiles a where a.role = 'admin' and a.is_active and private.is_approved(a.id);
  end loop;

  -- clienti che non vengono da N giorni (impostazioni, 10 di default): avviso al cliente e a chi lo segue
  for r in select p.id, p.first_name, p.last_name, x.last_at
           from public.profiles p
           cross join lateral (select coalesce((select max(c.checked_at) from public.checkins c where c.user_id = p.id and c.allowed), p.created_at) as last_at) x
           where p.role = 'client' and p.is_active and private.is_approved(p.id)
             and (private.active_membership(p.id)).id is not null
             and x.last_at < now() - make_interval(days => inact)
             and x.last_at > now() - interval '120 days' loop
    perform private.notify(r.id, 'Ci manchi, ' || r.first_name || '! 🥊',
      'Non ti vediamo da ' || (current_date - r.last_at::date) || ' giorni. Il sacco ti aspetta: passa quando vuoi.',
      'absence', '/app', 'absent-' || r.id || '-' || r.last_at::date);
    perform private.notify(c, 'Da richiamare: ' || trim(r.first_name || ' ' || r.last_name),
      'Non viene da ' || (current_date - r.last_at::date) || ' giorni.', 'followup', '/staff/clienti/' || r.id,
      'absent-staff-' || c || '-' || r.id || '-' || r.last_at::date)
    from private.coaches_of(r.id) c;
  end loop;

  -- cambio scheda: allo staff dopo N settimane (6 di default), al cliente 2 settimane dopo
  for r in select w.id, w.user_id, w.title, coalesce(w.starts_on, w.created_at::date) as since, p.first_name, p.last_name
           from public.workout_plans w join public.profiles p on p.id = w.user_id
           where w.is_active and not w.is_template and p.is_active and p.role = 'client' and private.is_approved(p.id)
             and coalesce(w.starts_on, w.created_at::date) <= current_date - weeks * 7
             and (w.ends_on is null or w.ends_on >= current_date)
             and not exists (select 1 from public.workout_plans w2 where w2.user_id = w.user_id and w2.is_active and not w2.is_template
                             and coalesce(w2.starts_on, w2.created_at::date) > coalesce(w.starts_on, w.created_at::date)) loop
    perform private.notify(c, 'È ora di cambiare scheda 📋',
      trim(r.first_name || ' ' || r.last_name) || ' usa "' || r.title || '" da ' || ((current_date - r.since) / 7) || ' settimane.',
      'plan_change', '/staff/clienti/' || r.user_id, 'plan-staff-' || c || '-' || r.id)
    from private.coaches_of(r.user_id) c;
    if r.since <= current_date - (weeks + 2) * 7 then
      perform private.notify(r.user_id, 'La tua scheda ha ' || ((current_date - r.since) / 7) || ' settimane',
        'Chiedi al trainer di aggiornarla: cambiare stimoli aiuta a progredire.', 'plan_change', '/app/messaggi', 'plan-client-' || r.id);
    end if;
  end loop;
end $$;

revoke execute on function private.run_reminders(), private.do_checkin(uuid, uuid, uuid, text, timestamptz) from public, anon, authenticated;

-- ===== Verifica: deve mostrare le chiusure inserite, i piani con validità e le scadenze calcolate =====
select 'chiusure da oggi' as cosa, count(*)::text as valore from public.closures where day >= current_date
union all select 'piani con validità', string_agg(name || ' = ' || duration_days || ' gg', ', ') from public.plans where kind = 'entries' and duration_days is not null
union all select 'abbonamenti con scadenza nuova', count(*)::text from public.memberships where valid_days is not null
union all select 'tessere aperte con scadenza', count(*)::text from public.manual_cards where valid_days is not null and not completed;

-- elenco da controllare: inizio e scadenza di ogni abbonamento/tessera aperti (il gestore può correggere l'inizio dall'app)
select p.first_name || ' ' || p.last_name as cliente, m.plan_name as cosa, m.start_date as inizio, m.end_date as scade, m.status::text as stato
from public.memberships m join public.profiles p on p.id = m.user_id where m.valid_days is not null
union all
select p.first_name || ' ' || p.last_name, k.title, k.starts_on, k.expires_on,
       case when k.expires_on < current_date then 'SCADUTA' else 'aperta' end
from public.manual_cards k join public.profiles p on p.id = k.user_id where not k.completed
order by 4 nulls last;
