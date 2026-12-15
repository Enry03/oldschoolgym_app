-- Test di 0023 (clienti senza app e unione con l'account). Postgres locale con le migrazioni 0001-0023, mai su produzione.
-- Ogni controllo stampa "OK ..." oppure "FALLITO ...": alla fine non deve esserci nessun FALLITO.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
begin; -- tutto annullato alla fine

alter table auth.users add column if not exists email_confirmed_at timestamptz; -- c'è già su Supabase, manca nello stub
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
  select set_config('request.jwt.claim.sub', u::text, false), set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, false)
$$;
create table t.ids (k text primary key, id uuid);
grant all on t.ids to authenticated;
grant execute on all functions in schema t to authenticated, anon;

-- A admin, T trainer, T2 altro trainer, R reception, C1 account con email confermata, C2 email non confermata, C3 altro cliente
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1','a1@test.it', now(), '{"first_name":"Ada","last_name":"Admin"}'),
 ('00000000-0000-0000-0000-0000000000b1','t1@test.it', now(), '{"first_name":"Tino","last_name":"Trainer"}'),
 ('00000000-0000-0000-0000-0000000000b2','t2@test.it', now(), '{"first_name":"Tea","last_name":"Trainer"}'),
 ('00000000-0000-0000-0000-0000000000d1','r1@test.it', now(), '{"first_name":"Rita","last_name":"Reception"}'),
 ('00000000-0000-0000-0000-0000000000c1','luigi@test.it', now(), '{"first_name":"Luigi","last_name":"Verdi"}'),
 ('00000000-0000-0000-0000-0000000000c2','sara@test.it', null, '{"first_name":"Sara","last_name":"Blu"}'),
 ('00000000-0000-0000-0000-0000000000c3','anna@test.it', now(), '{"first_name":"Anna","last_name":"Gialli"}');
update public.profiles set approval_status = 'approved', is_active = true,
  role = case email when 'a1@test.it' then 'admin' when 't1@test.it' then 'trainer' when 't2@test.it' then 'trainer' when 'r1@test.it' then 'reception' else 'client' end::public.user_role
 where email like '%@test.it';
update public.profiles set approval_status = 'pending', birth_date = null where email in ('luigi@test.it', 'sara@test.it');

\echo '===== NUOVO CLIENTE SENZA APP ====='
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000c3');
select t.fails($$select public.create_offline_client('X','Y')$$, 'un cliente non crea clienti');
select t.as_user('00000000-0000-0000-0000-0000000000b1');
insert into t.ids values ('luigi', public.create_offline_client('Luigi','Verdi','333','Luigi@Test.it', date '1990-05-01', 'Ginocchio sinistro'));
insert into t.ids values ('sara', public.create_offline_client('Sara','Blu', null, 'sara@test.it'));
select t.ok((select offline and trainer_id = '00000000-0000-0000-0000-0000000000b1' and approval_status = 'approved' and email = 'luigi@test.it'
  from public.profiles where id = (select id from t.ids where k = 'luigi')), 'creato dal trainer: senza app, assegnato a lui, email in minuscolo');
select t.ok((select count(*) = 1 from public.client_notes where client_id = (select id from t.ids where k = 'luigi')), 'note nelle note interne');
select t.fails($$select public.create_offline_client('A','B', null, 'LUIGI@test.it')$$, 'stessa email su due clienti senza app');
select t.fails($$select public.create_offline_client('', 'B')$$, 'nome obbligatorio');
update public.profiles set offline = false, first_name = 'Hack' where id = (select id from t.ids where k = 'luigi');
select t.ok((select offline and first_name = 'Luigi' from public.profiles where id = (select id from t.ids where k = 'luigi')), 'il trainer non modifica il profilo');

\echo '===== DATI COME UN CLIENTE NORMALE ====='
insert into public.manual_cards (user_id, title, cells, paid, notes) values ((select id from t.ids where k = 'luigi'), 'Tessera', '[["Data"],["1/12"]]', true, 'nota staff');
insert into public.measurements (user_id, weight_kg, created_by) values ((select id from t.ids where k = 'luigi'), 80, auth.uid());
insert into public.workout_plans (user_id, title, created_by) values ((select id from t.ids where k = 'luigi'), 'Forza', auth.uid());
select t.ok((select count(*) = 1 from public.manual_cards), 'il trainer scrive tessere, misure e schede del suo cliente');
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select t.ok((select count(*) = 0 from public.manual_cards), 'un altro trainer non vede le tessere');
select t.fails($$insert into public.manual_cards (user_id, title, cells) values ((select id from t.ids where k = 'luigi'), 'X', '[["a"]]')$$, 'un altro trainer non crea tessere');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.ok((select count(*) = 1 from public.manual_cards where user_id = (select id from t.ids where k = 'luigi')), 'la reception vede le tessere di tutti');
insert into public.memberships (user_id, plan_name, entries_left) values ((select id from t.ids where k = 'luigi'), '10 ingressi', 10);
update public.profiles set email = 'sara.nuova@test.it' where id = (select id from t.ids where k = 'sara');
update public.profiles set offline = false where id = (select id from t.ids where k = 'sara');
select t.ok((select offline from public.profiles where id = (select id from t.ids where k = 'sara')), 'senza app non si cambia dall''app');
update public.profiles set email = 'sara@test.it' where id = (select id from t.ids where k = 'sara');

\echo '===== CHI PUÒ UNIRE ====='
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'luigi'), '00000000-0000-0000-0000-0000000000c1')$$, 'reception non unisce');
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'luigi'), '00000000-0000-0000-0000-0000000000c1')$$, 'trainer non unisce');
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'luigi'), '00000000-0000-0000-0000-0000000000c1', true)$$, 'il cliente non si unisce da solo');

\echo '===== CONTROLLI ====='
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'sara'), '00000000-0000-0000-0000-0000000000c2')$$, 'email non confermata senza conferma admin');
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'luigi'), '00000000-0000-0000-0000-0000000000c3')$$, 'email diversa senza conferma admin');
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'luigi'), '00000000-0000-0000-0000-0000000000b1', true)$$, 'non si unisce a un account dello staff');
select t.fails($$select public.merge_offline_client('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000c1', true)$$, 'un account con app non si unisce a un altro');
select t.fails($$select public.merge_offline_client((select id from t.ids where k = 'luigi'), (select id from t.ids where k = 'sara'), true)$$, 'due clienti senza app non si uniscono');

\echo '===== UNIONE ====='
select public.merge_offline_client((select id from t.ids where k = 'luigi'), '00000000-0000-0000-0000-0000000000c1');
select t.ok((select count(*) = 0 from public.profiles where id = (select id from t.ids where k = 'luigi')), 'scheda senza app sparita');
select t.ok((select count(*) = 1 from public.manual_cards where user_id = '00000000-0000-0000-0000-0000000000c1'), 'tessera passata');
select t.ok((select count(*) = 1 from public.measurements where user_id = '00000000-0000-0000-0000-0000000000c1'), 'misure passate');
select t.ok((select count(*) = 1 from public.workout_plans where user_id = '00000000-0000-0000-0000-0000000000c1'), 'scheda di allenamento passata');
select t.ok((select count(*) = 1 from public.memberships where user_id = '00000000-0000-0000-0000-0000000000c1'), 'abbonamento passato');
select t.ok((select count(*) = 1 from public.client_notes where client_id = '00000000-0000-0000-0000-0000000000c1'), 'note passate');
select t.ok((select phone = '333' and birth_date = date '1990-05-01' and trainer_id = '00000000-0000-0000-0000-0000000000b1' and approval_status = 'pending'
  from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'), 'telefono, nascita e trainer copiati; resta da approvare');
select t.ok((select count(*) >= 1 from public.audit_log where action = 'merge'), 'unione nel registro attività');
-- in reception l'admin ha riconosciuto la persona: email non confermata ma conferma esplicita
select public.merge_offline_client((select id from t.ids where k = 'sara'), '00000000-0000-0000-0000-0000000000c2', true);
select t.ok((select count(*) = 0 from public.profiles where id = (select id from t.ids where k = 'sara')), 'con la conferma dell''admin si unisce anche senza email confermata');

\echo '===== TESSERE DAL CLIENTE ====='
update public.profiles set approval_status = 'approved' where id = '00000000-0000-0000-0000-0000000000c1';
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.ok((select count(*) = 1 and bool_and(paid) from public.my_manual_cards()), 'Luigi vede la sua tessera');
select t.ok((select to_jsonb(x) ? 'notes' = false from public.my_manual_cards() x limit 1), 'senza le note dello staff');
select t.ok((select count(*) = 0 from public.manual_cards), 'nessun accesso diretto alle tessere');
select t.ok((select count(*) = 1 from public.workout_plans), 'vede la scheda di allenamento');
select t.as_user('00000000-0000-0000-0000-0000000000c3');
select t.ok((select count(*) = 0 from public.my_manual_cards()), 'Anna non vede le tessere di Luigi');
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.ok((select count(*) = 0 from public.my_manual_cards()), 'account ancora in attesa: niente tessere');

\echo '===== CANCELLAZIONE ACCOUNT ====='
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000c3';
select t.ok((select count(*) = 0 from public.profiles where id = '00000000-0000-0000-0000-0000000000c3'), 'cancellando l''account sparisce anche il profilo');

rollback;
