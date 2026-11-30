-- 0018: foto non più obbligatoria per approvare le iscrizioni + schede più flessibili.
-- * gym_settings.require_photo_for_approval passa a false (resta l'interruttore in Admin per riattivarla);
-- * workout_plans.days: elenco ordinato dei giorni della scheda (anche vuoti, con il nome che si vuole);
-- * workout_plans.period: durata (settimanale, mensile...), usata per proporre la data di fine;
-- * workout_plan_items.show_photo: il trainer decide se nella scheda compare la foto dell'esercizio.
-- Si può rieseguire: usa "if not exists" e ricrea i vincoli.

alter table public.gym_settings alter column require_photo_for_approval set default false;
update public.gym_settings set require_photo_for_approval = false where require_photo_for_approval;

alter table public.workout_plans add column if not exists days text[] not null default '{}';
alter table public.workout_plans add column if not exists period text;
alter table public.workout_plan_items add column if not exists show_photo boolean not null default true;

-- le schede già esistenti tengono i loro giorni nell'ordine in cui comparivano
update public.workout_plans w set days = d.days
  from (
    select plan_id, array_agg(day_label order by first_sort) days
      from (select plan_id, day_label, min(sort) first_sort from public.workout_plan_items group by plan_id, day_label) x
     group by plan_id
  ) d
 where d.plan_id = w.id and cardinality(w.days) = 0;

alter table public.workout_plans drop constraint if exists workout_plans_days_ck;
alter table public.workout_plans add constraint workout_plans_days_ck
  check (cardinality(days) <= 31 and length(array_to_string(days, '')) <= 31 * 40);

alter table public.workout_plans drop constraint if exists workout_plans_period_ck;
alter table public.workout_plans add constraint workout_plans_period_ck
  check (period is null or period in ('settimanale', 'bisettimanale', 'mensile', 'bimestrale', 'trimestrale'));

alter table public.workout_plan_items drop constraint if exists workout_plan_items_day_label_ck;
alter table public.workout_plan_items add constraint workout_plan_items_day_label_ck
  check (length(day_label) between 1 and 40) not valid;
