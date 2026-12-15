-- Test di 0024 (QR fisso, ingressi sulla tessera, prenotazione fascia). Postgres locale con le migrazioni 0001-0024, mai su produzione.
-- Ogni controllo stampa "OK ..." oppure "FALLITO ...": alla fine non deve esserci nessun FALLITO.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
begin; -- tutto annullato alla fine

create schema if not exists t;
grant usage on schema t to authenticated, anon;
create or replace function t.ok(c boolean, label text) returns void language plpgsql as $$
begin raise notice '%', case when coalesce(c, false) then 'OK ' else 'FALLITO ' end || label; end $$;
create or replace function t.fails(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise notice 'OK % (bloccato: %)', label, sqlerrm; return; end;
  raise notice 'FALLITO % (doveva essere bloccato)', label;
end $$;
create or replace function t.as_user(u uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', coalesce(u::text, ''), false)
$$;
create table t.v (k text primary key, v text);
grant all on t.v to authenticated, anon;
grant execute on all functions in schema t to authenticated, anon;

-- A admin, T trainer di C1, T2 altro trainer, C1 cliente con tessera, C2 cliente con abbonamento a ingressi, C3 senza niente
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1','a1@test.it','{"first_name":"Ada","last_name":"Admin"}'),
 ('00000000-0000-0000-0000-0000000000b1','t1@test.it','{"first_name":"Tino","last_name":"Trainer"}'),
 ('00000000-0000-0000-0000-0000000000b2','t2@test.it','{"first_name":"Tea","last_name":"Trainer"}'),
 ('00000000-0000-0000-0000-0000000000c1','c1@test.it','{"first_name":"Luigi","last_name":"Verdi"}'),
 ('00000000-0000-0000-0000-0000000000c2','c2@test.it','{"first_name":"Sara","last_name":"Blu"}'),
 ('00000000-0000-0000-0000-0000000000c3','c3@test.it','{"first_name":"Anna","last_name":"Gialli"}');
update public.profiles set approval_status = 'approved', is_active = true,
  role = case email when 'a1@test.it' then 'admin' when 't1@test.it' then 'trainer' when 't2@test.it' then 'trainer' else 'client' end::public.user_role
 where email like '%@test.it';
update public.profiles set trainer_id = '00000000-0000-0000-0000-0000000000b1' where id = '00000000-0000-0000-0000-0000000000c1';
-- sempre aperto (i test non dipendono dall'ora), certificato richiesto, capienza 2
update public.gym_settings set block_without_certificate = true, max_capacity = 2,
  opening_hours = (select jsonb_agg(jsonb_build_object('day', d, 'open', '00:00', 'close', '23:59')) from generate_series(0, 6) d);
insert into public.medical_certificates (user_id, kind, expires_on, verified) values
 ('00000000-0000-0000-0000-0000000000c1', 'Non agonistico', current_date + 100, true),
 ('00000000-0000-0000-0000-0000000000c2', 'Non agonistico', current_date + 100, true);
insert into public.manual_cards (user_id, title, layout, cells) values
 ('00000000-0000-0000-0000-0000000000c1', 'Carnet 3', 'boxes', '[["1",""],["",""]]');
insert into public.memberships (user_id, plan_name, entries_left, end_date) values
 ('00000000-0000-0000-0000-0000000000c2', '10 ingressi', 2, current_date + 30);
insert into t.v select 'code', code from private.gym_qr;
grant select on t.v to authenticated;

\echo '===== QR FISSO ====='
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.fails($$select public.admin_gym_qr()$$, 'il cliente non legge il codice del QR');
select t.ok((select count(*) = 0 from information_schema.tables where table_schema = 'private' and table_name = 'gym_qr' and has_table_privilege('authenticated', 'private.gym_qr', 'select')), 'tabella del codice non leggibile');
select t.ok((public.qr_checkin('0123456789abcdef0123456789abcdef') ->> 'status') = 'invalid', 'codice sbagliato rifiutato');
select t.ok((public.qr_checkin('nonhex') ->> 'status') = 'invalid', 'formato sbagliato rifiutato');
reset role; set role anon;
select t.as_user(null);
select t.fails($$select public.qr_checkin((select v from t.v where k = 'code'))$$, 'senza accesso niente ingresso');

\echo '===== INGRESSO CON LA TESSERA ====='
reset role; set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c1');
insert into t.v values ('r1', public.qr_checkin((select v from t.v where k = 'code'))::text);
select t.ok(((select v from t.v where k = 'r1')::jsonb ->> 'status') = 'ok', 'Luigi entra col QR');
select t.ok(((select v from t.v where k = 'r1')::jsonb ->> 'entries_left')::int = 2, 'restano 2 caselle libere');
select t.ok((select (cells -> 0 ->> 1) = to_char(now() at time zone 'Europe/Rome', 'DD/MM HH24:MI') from public.my_manual_cards()), 'data e ora scritte nella prima casella libera');
select t.ok((select count(*) = 1 and bool_and(method = 'qr' and card_id is not null) from public.checkins where user_id = auth.uid()), 'ingresso registrato in checkins');
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'status') = 'duplicate', 'secondo QR nello stesso giorno = già entrato');
select t.ok((select count(*) = 1 from public.checkins where user_id = auth.uid()), 'nessun secondo ingresso');

\echo '===== ABBONAMENTO A INGRESSI (SENZA TESSERA) ====='
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'status') = 'ok', 'Sara entra con l''abbonamento');
reset role;
select t.ok((select entries_left = 1 from public.memberships where user_id = '00000000-0000-0000-0000-0000000000c2'), 'scalato un ingresso');
set role authenticated;

\echo '===== RIFIUTI ====='
select t.as_user('00000000-0000-0000-0000-0000000000c3');
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'reason') like 'Nessuna tessera%', 'senza tessera né abbonamento: rifiutato');
reset role;
insert into public.manual_cards (user_id, title, layout, cells) values ('00000000-0000-0000-0000-0000000000c3', 'Carnet', 'rows', '[["Data","Ora","Note"]]');
set role authenticated;
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'reason') like 'Certificato%', 'tessera ma senza certificato: rifiutato col QR');
select t.ok((select count(*) = 0 from public.my_manual_cards() where cells -> 1 is not null), 'tessera non toccata dal rifiuto');
reset role;
update public.gym_settings set opening_hours = (select jsonb_agg(jsonb_build_object('day', d, 'open', null, 'close', null)) from generate_series(0, 6) d);
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'status') = 'closed', 'palestra chiusa: niente ingresso');
reset role;
update public.gym_settings set opening_hours = (select jsonb_agg(jsonb_build_object('day', d, 'open', '00:00', 'close', '23:59')) from generate_series(0, 6) d);
set role authenticated;
-- limite tentativi
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select public.qr_checkin('0123456789abcdef0123456789abcdef') from generate_series(1, 10);
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'status') = 'rate_limited', 'dopo 10 errori in 10 minuti si blocca');

\echo '===== SENZA BLOCCO CERTIFICATO (impostazione di produzione) ====='
reset role;
update public.gym_settings set block_without_certificate = false;
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c3');
insert into t.v values ('r4', public.qr_checkin((select v from t.v where k = 'code'))::text);
select t.ok(((select v from t.v where k = 'r4')::jsonb ->> 'status') = 'ok' and ((select v from t.v where k = 'r4')::jsonb ->> 'reason') like 'Certificato%', 'senza blocco entra col QR, con l''avviso del certificato');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.staff_cancel_checkin((select id from public.checkins where user_id = '00000000-0000-0000-0000-0000000000c3' and method = 'qr' and allowed));
reset role;
update public.gym_settings set block_without_certificate = true;
set role authenticated;

\echo '===== STAFF: SEGNA A MANO, ANCHE NEL PASSATO ====='
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.ok((public.staff_checkin('00000000-0000-0000-0000-0000000000c1', now() - interval '2 days') ->> 'allowed')::boolean, 'il trainer segna un ingresso di 2 giorni fa');
select t.ok((select count(*) = 1 from public.manual_cards where user_id = '00000000-0000-0000-0000-0000000000c1'
  and cells -> 1 ->> 0 = to_char((now() - interval '2 days') at time zone 'Europe/Rome', 'DD/MM HH24:MI')), 'sulla tessera con la data di quel giorno');
select t.fails($$select public.staff_checkin('00000000-0000-0000-0000-0000000000c1', now() + interval '1 day')$$, 'niente ingressi nel futuro');
select t.fails($$select public.staff_checkin('00000000-0000-0000-0000-0000000000c3')$$, 'il trainer non segna clienti non suoi');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select t.fails($$select public.staff_checkin('00000000-0000-0000-0000-0000000000c1')$$, 'un altro trainer non segna Luigi');
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.fails($$select public.staff_checkin('00000000-0000-0000-0000-0000000000c1')$$, 'il cliente non usa la funzione staff');
select t.fails($$select private.do_checkin('00000000-0000-0000-0000-0000000000c1', null, null)$$, 'funzione interna non chiamabile');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
insert into t.v values ('r3', public.staff_checkin('00000000-0000-0000-0000-0000000000c3')::text);
select t.ok(((select v from t.v where k = 'r3')::jsonb ->> 'allowed')::boolean and ((select v from t.v where k = 'r3')::jsonb ->> 'reason') like 'Certificato%',
  'lo staff registra anche senza certificato, con l''avviso');
select t.ok((select cells -> 1 ->> 0 = to_char(now() at time zone 'Europe/Rome', 'DD/MM/YY') and cells -> 1 ->> 1 = to_char(now() at time zone 'Europe/Rome', 'HH24:MI')
  from public.manual_cards where user_id = '00000000-0000-0000-0000-0000000000c3'), 'tessera a righe: data in "Data", ora in "Ora", riga nuova');
-- l'ultima casella della tessera di Luigi
select t.ok((public.staff_checkin('00000000-0000-0000-0000-0000000000c1', now() - interval '1 day') ->> 'entries_left')::int = 0, 'ultima casella usata');
select t.ok((public.staff_checkin('00000000-0000-0000-0000-0000000000c1', now() - interval '5 days') ->> 'reason') like 'Tessera finita%', 'tessera piena: rifiutato');

\echo '===== ANNULLA ====='
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.fails($$select public.staff_cancel_checkin((select id from public.checkins where user_id = auth.uid() and method = 'qr'))$$, 'il cliente non annulla');
select t.ok((select count(*) = 0 from public.checkins where cancelled_at is not null), 'niente annullato');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select t.fails($$select public.staff_cancel_checkin((select id from public.checkins where user_id = '00000000-0000-0000-0000-0000000000c1' and method = 'qr'))$$, 'un altro trainer non annulla');
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select public.staff_cancel_checkin((select id from public.checkins where user_id = '00000000-0000-0000-0000-0000000000c1' and method = 'qr'));
select t.ok((select cells -> 0 ->> 1 = '' from public.manual_cards where user_id = '00000000-0000-0000-0000-0000000000c1'), 'annullato: la casella torna vuota');
select t.ok((select not allowed and cancelled_by = auth.uid() from public.checkins where user_id = '00000000-0000-0000-0000-0000000000c1' and method = 'qr'), 'ingresso segnato come annullato');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.staff_cancel_checkin((select id from public.checkins where user_id = '00000000-0000-0000-0000-0000000000c2' and allowed));
reset role;
select t.ok((select entries_left = 2 from public.memberships where user_id = '00000000-0000-0000-0000-0000000000c2'), 'annullato: l''ingresso torna sull''abbonamento');
select t.ok((select count(*) >= 2 from public.audit_log where action = 'cancel' and table_name = 'checkins'), 'annullamenti nel registro');
set role authenticated;
-- dopo l'annullamento il cliente può rientrare col QR lo stesso giorno
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'status') = 'ok', 'dopo l''annullamento si rientra');

\echo '===== ADMIN CAMBIA IL QR ====='
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.fails($$select public.admin_gym_qr(true)$$, 'il trainer non cambia il QR');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.ok((public.admin_gym_qr() ->> 'code') = (select v from t.v where k = 'code'), 'l''admin legge il codice');
select t.ok((public.admin_gym_qr(true) ->> 'code') <> (select v from t.v where k = 'code'), 'l''admin cambia il codice');
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.ok((public.qr_checkin((select v from t.v where k = 'code')) ->> 'status') in ('invalid','rate_limited'), 'il vecchio QR non vale più');

\echo '===== PRENOTAZIONE FASCIA ====='
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.ok((select count(*) > 10 from public.visit_slots(current_date + 1)), 'fasce del giorno dopo');
insert into t.v values ('b1', public.book_visit(current_date + 1, '18:00')::text);
select t.ok((select mine from public.visit_slots(current_date + 1) where start_time = '18:00'), 'la mia fascia è segnata');
select t.fails($$select public.book_visit(current_date + 1, '10:00')$$, 'una sola prenotazione al giorno');
select t.fails($$select public.book_visit(current_date + 20, '10:00')$$, 'non oltre 14 giorni');
select t.fails($$select public.book_visit(current_date - 1, '10:00')$$, 'non nel passato');
select t.fails($$select public.book_visit(current_date + 1, '18:10')$$, 'solo fasce valide');
select t.fails($$select public.book_visit(current_date + 1, '18:00', null, '00000000-0000-0000-0000-0000000000c2')$$, 'il cliente non prenota per altri');
reset role;
select t.ok((select count(*) = 1 from public.notifications where title = 'Nuova prenotazione' and user_id = '00000000-0000-0000-0000-0000000000b1'), 'il trainer riceve l''avviso');
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.ok((select count(*) = 0 from public.visit_bookings), 'Sara non vede le prenotazioni di altri');
select t.ok((select booked = 1 and not mine from public.visit_slots(current_date + 1) where start_time = '18:30'), 'vede solo quante persone ci sono');
select public.book_visit(current_date + 1, '18:30');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.fails($$select public.book_visit(current_date + 1, '18:00', 'col PT', '00000000-0000-0000-0000-0000000000c3')$$, 'fascia piena (capienza 2)');
select public.book_visit(current_date + 1, '10:00', 'col PT', '00000000-0000-0000-0000-0000000000c3');
select t.ok((select count(*) = 3 from public.visit_bookings), 'l''admin prenota per un cliente e vede tutte le prenotazioni');
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.fails($$select public.cancel_visit((select v from t.v where k = 'b1')::uuid)$$, 'Sara non annulla la prenotazione di Luigi');
select t.fails($$update public.visit_bookings set status = 'attended'$$, 'niente scrittura diretta');
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select public.cancel_visit((select v from t.v where k = 'b1')::uuid);
select t.ok((select status = 'cancelled' from public.visit_bookings where id = (select v from t.v where k = 'b1')::uuid), 'Luigi annulla la sua');
select public.book_visit(current_date + 1, '09:00');
select t.ok(true, 'dopo l''annullamento può prenotare un altro orario');
-- ingresso del giorno segna la prenotazione come venuta
select public.book_visit(current_date, (select max(start_time) from public.visit_slots(current_date)));
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.staff_checkin('00000000-0000-0000-0000-0000000000c2');
select t.ok((select status = 'booked' from public.visit_bookings where user_id = '00000000-0000-0000-0000-0000000000c1' and day = current_date), 'la prenotazione resta finché non entra');

\echo '===== UNIONE CON 0023: prenotazioni e ingressi passano all''account ====='
reset role;
select t.ok((select count(*) > 0 from pg_constraint where conrelid = 'public.visit_bookings'::regclass and contype = 'f' and confrelid = 'public.profiles'::regclass), 'prenotazioni collegate a profiles (le sposta merge_offline_client)');

rollback;
