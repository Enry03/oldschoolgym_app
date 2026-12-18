-- 0030: correzione della data di inizio delle tessere messa dalla 0029.
-- Errore: per trovare la prima data scritta a mano la 0029 leggeva TUTTE le caselle della tessera, anche note
-- e orari: "1/2 ora" diventava 1 febbraio, "8.05" diventava 8 maggio. Così alcune tessere sono partite
-- mesi prima e risultano scadute.
-- Correzione: si legge solo la colonna "Data"/"Giorno" (tessere a righe) o le caselle (tessere a caselle),
-- solo testi che INIZIANO con gg/mm (o gg/mm/aa), e non più di 6 mesi prima della creazione della tessera.
-- Ogni istruzione funziona da sola (il SQL Editor può eseguirle separatamente) e si può rieseguire.
-- Si ricalcola SOLO dove l'inizio è ancora quello messo dalla 0029: le date già corrette a mano dal gestore restano.

-- 1. La funzione della 0029 (con l'errore), solo per sapere quale inizio aveva messo
create or replace function private.card_first_date_0029(k public.manual_cards)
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

revoke execute on function private.card_first_date_0029(public.manual_cards) from public, anon, authenticated;

-- 2. Funzione corretta
create or replace function private.card_first_date(k public.manual_cards)
returns date language plpgsql stable set search_path = '' as $$
declare
  t text; m text[]; d date; best date;
  today date := (now() at time zone 'Europe/Rome')::date;
  dcol int := 0;
begin
  if k.layout = 'rows' then
    select (c.i - 1)::int into dcol from jsonb_array_elements_text(k.cells -> 0) with ordinality c(h, i)
      where c.h ~* '(data|giorno)' order by c.i limit 1;
    dcol := coalesce(dcol, 0);
  end if;
  for t in
    select x from jsonb_array_elements(k.cells) with ordinality r(v, i), jsonb_array_elements_text(r.v) with ordinality c(x, j)
    where btrim(x) <> '' and (k.layout = 'boxes' or (i > 1 and j - 1 = dcol))
  loop
    m := regexp_match(t, '^\s*(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?(?!\d)');
    if m is null then
      m := regexp_match(t, '^\s*(\d{1,2})[.-](\d{1,2})[.-](\d{2,4})(?!\d)');  -- 12.11.26 / 12-11-2026 solo con l'anno
    end if;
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
    if d <= today and d >= k.created_at::date - 183 and (best is null or d < best) then best := d; end if;
  end loop;
  return best;
end $$;
revoke execute on function private.card_first_date(public.manual_cards) from public, anon, authenticated;

-- 3. Ricalcolo solo dove l'inizio è ancora quello della 0029 (la scadenza la ricalcola il trigger).
--    Mostra le tessere corrette: inizio di prima, inizio e scadenza di adesso. Nessuna riga = niente da correggere.
with base as (
  select k.id, k.starts_on,
         (select min((c.checked_at at time zone 'Europe/Rome')::date) from public.checkins c
           where c.card_id = k.id and c.cancelled_at is null) as primo_ingresso,
         k.created_at::date as creata,
         private.card_first_date_0029(k) as vecchia,
         private.card_first_date(k) as nuova
  from public.manual_cards k
  where not k.completed
), calc as (
  select id, starts_on as prima, least(creata, primo_ingresso, nuova) as dopo
  from base
  where starts_on = least(creata, primo_ingresso, vecchia)
)
update public.manual_cards k set starts_on = c.dopo
from calc c, public.profiles p
where c.id = k.id and p.id = k.user_id and c.dopo is distinct from c.prima
returning p.first_name || ' ' || p.last_name as cliente, k.title as tessera, c.prima as inizio_prima,
          k.starts_on as inizio_ora, k.expires_on as scadenza_ora;
