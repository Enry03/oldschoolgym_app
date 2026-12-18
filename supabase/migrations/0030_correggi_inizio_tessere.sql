-- 0030: correzione della data di inizio delle tessere messa dalla 0029.
-- Errore: per trovare la prima data scritta a mano la 0029 leggeva TUTTE le caselle della tessera, anche note
-- e orari: "1/2 ora" diventava 1 febbraio, "8.05" diventava 8 maggio. Così alcune tessere sono partite
-- mesi prima e risultano scadute.
-- Correzione: si legge solo la colonna "Data"/"Giorno" (tessere a righe) o le caselle (tessere a caselle),
-- solo testi che INIZIANO con gg/mm (o gg/mm/aa), e non più di 6 mesi prima della creazione della tessera.
-- Si ricalcola SOLO dove l'inizio è ancora quello messo dalla 0029: le date già corrette a mano dal gestore restano.

begin;

-- 1. Inizio calcolato dalla 0029 (versione vecchia della funzione), da confrontare dopo
create temp table tessere_0029 on commit drop as
select k.id,
       least(k.created_at::date,
             (select min((c.checked_at at time zone 'Europe/Rome')::date) from public.checkins c where c.card_id = k.id and c.cancelled_at is null),
             private.card_first_date(k)) as inizio_0029
from public.manual_cards k
where not k.completed;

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

-- 3. Ricalcolo (la scadenza la ricalcola il trigger)
create temp table tessere_corrette on commit drop as
select k.id, k.starts_on as prima,
       least(k.created_at::date,
             (select min((c.checked_at at time zone 'Europe/Rome')::date) from public.checkins c where c.card_id = k.id and c.cancelled_at is null),
             private.card_first_date(k)) as dopo
from public.manual_cards k join tessere_0029 o on o.id = k.id
where k.starts_on = o.inizio_0029;

update public.manual_cards k set starts_on = x.dopo
from tessere_corrette x
where x.id = k.id and x.dopo is distinct from x.prima;

-- Verifica: tessere aperte con inizio e scadenza (corrette = cambiate adesso)
select p.first_name || ' ' || p.last_name as cliente, k.title as tessera,
       x.prima as inizio_prima, k.starts_on as inizio_ora, k.expires_on as scadenza_ora,
       case when x.id is not null and x.prima is distinct from k.starts_on then 'CORRETTA' else '' end as cambiata,
       case when k.expires_on < current_date then 'SCADUTA' else '' end as stato
from public.manual_cards k
join public.profiles p on p.id = k.user_id
left join tessere_corrette x on x.id = k.id
where not k.completed
order by cambiata desc, cliente;

commit;
