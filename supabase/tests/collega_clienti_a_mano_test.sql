-- Test di 0021 (collegare cliente a mano e account). Su un Postgres locale con le migrazioni 0001-0021, mai su produzione.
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
grant execute on all functions in schema t to authenticated, anon;

-- A admin, T trainer, R reception, C1 cliente con email confermata, C2 cliente con email NON confermata, C3 altro cliente
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1','a1@test.it', now(), '{"first_name":"Ada","last_name":"Admin"}'),
 ('00000000-0000-0000-0000-0000000000b1','t1@test.it', now(), '{"first_name":"Tino","last_name":"Trainer"}'),
 ('00000000-0000-0000-0000-0000000000d1','r1@test.it', now(), '{"first_name":"Rita","last_name":"Reception"}'),
 ('00000000-0000-0000-0000-0000000000c1','mario@test.it', now(), '{"first_name":"Mario","last_name":"Rossi"}'),
 ('00000000-0000-0000-0000-0000000000c2','luca@test.it', null, '{"first_name":"Luca","last_name":"Bianchi"}'),
 ('00000000-0000-0000-0000-0000000000c3','anna@test.it', now(), '{"first_name":"Anna","last_name":"Verdi"}');
update public.profiles set approval_status = 'approved', is_active = true,
  role = case email when 'a1@test.it' then 'admin' when 't1@test.it' then 'trainer' when 'r1@test.it' then 'reception' else 'client' end::public.user_role
 where email like '%@test.it';
update public.profiles set approval_status = 'pending' where email = 'luca@test.it';

-- clienti a mano scritti dallo staff
insert into public.manual_clients (id, first_name, last_name, email, phone, height_cm, weight_kg, notes, cert_ok, cert_expires_on) values
 ('00000000-0000-0000-0000-00000000aa01','Mario','Rossi','Mario@Test.it','333111', 180, 82, 'Spalla destra delicata', true, current_date + 200),
 ('00000000-0000-0000-0000-00000000aa02','Luca','Bianchi','luca@test.it', null, null, null, null, false, null),
 ('00000000-0000-0000-0000-00000000aa03','Anna','Verdi', null, null, null, null, null, false, null);
insert into public.manual_cards (client_id, title, layout, cells, paid, notes) values
 ('00000000-0000-0000-0000-00000000aa01','Tessera ottobre','rows','[["Data","Tipo"],["1/10","sala"],[""," "]]', true, 'nota interna dello staff');

\echo '===== EMAIL ====='
set role authenticated;
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.fails($$insert into public.manual_clients (first_name, last_name, email) values ('X','Y','MARIO@test.it')$$, 'stessa email su due clienti a mano');
select t.fails($$update public.manual_clients set email = 'non-una-email' where id = '00000000-0000-0000-0000-00000000aa03'$$, 'email non valida');
update public.manual_clients set email = 'anna.vecchia@test.it' where id = '00000000-0000-0000-0000-00000000aa03';
select t.ok((select email = 'anna.vecchia@test.it' from public.manual_clients where id = '00000000-0000-0000-0000-00000000aa03'), 'il trainer scrive l''email');
select t.fails($$update public.manual_clients set profile_id = '00000000-0000-0000-0000-0000000000c3' where id = '00000000-0000-0000-0000-00000000aa03'$$, 'profile_id non scrivibile dall''app');

\echo '===== CHI PUÒ COLLEGARE ====='
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000c1')$$, 'trainer non collega');
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000c1')$$, 'reception non collega');
select t.as_user('00000000-0000-0000-0000-0000000000c3');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000c3', true)$$, 'il cliente non si collega da solo');

\echo '===== CONTROLLO EMAIL ====='
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa02','00000000-0000-0000-0000-0000000000c2')$$, 'email non confermata senza conferma admin');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000c3')$$, 'email diversa senza conferma admin');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000b1', true)$$, 'non si collega un account dello staff');

\echo '===== COLLEGAMENTO ====='
select public.link_manual_client('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000c1');
select t.ok((select profile_id = '00000000-0000-0000-0000-0000000000c1' from public.manual_clients where id = '00000000-0000-0000-0000-00000000aa01'), 'stessa email confermata (maiuscole ignorate): collegato');
select t.ok((select phone = '333111' from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'), 'telefono copiato');
select t.ok((select count(*) = 1 from public.measurements where user_id = '00000000-0000-0000-0000-0000000000c1' and height_cm = 180 and weight_kg = 82), 'altezza e peso nelle misure');
select t.ok((select count(*) = 1 from public.medical_certificates where user_id = '00000000-0000-0000-0000-0000000000c1' and verified and expires_on = current_date + 200), 'certificato verificato');
select t.ok((select count(*) = 1 from public.client_notes where client_id = '00000000-0000-0000-0000-0000000000c1' and body like '%Spalla destra%'), 'note nelle note interne');
select t.ok((select count(*) >= 1 from public.audit_log where table_name = 'manual_clients' and row_id = '00000000-0000-0000-0000-00000000aa01'), 'collegamento nel registro attività');
select public.link_manual_client('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000c1');
select t.ok((select count(*) = 1 from public.measurements where user_id = '00000000-0000-0000-0000-0000000000c1'), 'ripetere il collegamento non duplica i dati');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa01','00000000-0000-0000-0000-0000000000c3', true)$$, 'cliente a mano già collegato a un altro account');
select t.fails($$select public.link_manual_client('00000000-0000-0000-0000-00000000aa03','00000000-0000-0000-0000-0000000000c1', true)$$, 'account già collegato a un altro cliente a mano');
-- in reception l'admin ha riconosciuto la persona: email non confermata ma conferma esplicita
select public.link_manual_client('00000000-0000-0000-0000-00000000aa02','00000000-0000-0000-0000-0000000000c2', true);
select t.ok((select profile_id is not null from public.manual_clients where id = '00000000-0000-0000-0000-00000000aa02'), 'con conferma dell''admin si collega anche un account in attesa');

\echo '===== TESSERE DAL CLIENTE ====='
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.ok((select count(*) = 1 and bool_and(paid) from public.my_manual_cards()), 'Mario vede la sua tessera');
select t.ok((select to_jsonb(x) ? 'notes' = false from public.my_manual_cards() x limit 1), 'senza le note dello staff');
select t.ok((select count(*) = 0 from public.manual_cards), 'nessun accesso diretto alle tessere');
select t.ok((select count(*) = 0 from public.manual_clients), 'nessun accesso diretto ai clienti a mano');
select t.as_user('00000000-0000-0000-0000-0000000000c3');
select t.ok((select count(*) = 0 from public.my_manual_cards()), 'Anna non vede le tessere di Mario');
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.ok((select count(*) = 0 from public.my_manual_cards()), 'account ancora in attesa: niente tessere');

\echo '===== SCOLLEGARE ====='
select t.fails($$select public.unlink_manual_client('00000000-0000-0000-0000-00000000aa01')$$, 'il cliente non si scollega');
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.unlink_manual_client('00000000-0000-0000-0000-00000000aa01');
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.ok((select count(*) = 0 from public.my_manual_cards()), 'dopo lo scollegamento Mario non vede più la tessera');

reset role;
rollback;
