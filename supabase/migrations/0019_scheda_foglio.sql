-- 0019: la scheda diventa un foglio bianco con griglie libere.
-- workout_plans.sheet = { "grids": [ { "id", "title", "cells": [[testo, ...], ...] } ], "photos": true|false }
-- Il trainer sceglie righe e colonne e scrive quello che vuole nelle celle; le righe con un esercizio
-- restano anche in workout_plan_items (diario, record e timer del cliente continuano a funzionare).
-- Le schede di prima restano valide: sheet resta null e l'app le converte in griglie quando si aprono.
-- Si può rieseguire.

alter table public.workout_plans add column if not exists sheet jsonb;

alter table public.workout_plans drop constraint if exists workout_plans_sheet_ck;
alter table public.workout_plans add constraint workout_plans_sheet_ck
  check (
    sheet is null or (
      jsonb_typeof(sheet) = 'object'
      and jsonb_typeof(sheet -> 'grids') = 'array'
      and jsonb_array_length(sheet -> 'grids') <= 31
      and octet_length(sheet::text) <= 300000
    )
  );

-- controllo: deve restituire una riga con data_type = jsonb
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'workout_plans' and column_name = 'sheet';
