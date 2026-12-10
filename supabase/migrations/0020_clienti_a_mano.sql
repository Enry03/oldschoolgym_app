-- 0020: "Clienti a mano". Schede cliente scritte dallo staff, separate dagli account dell'app
-- (il gestore all'inizio segna tutto a mano). Per ogni cliente una o più "tessere ingressi":
-- una griglia libera (righe × colonne scelte dal gestore, la prima riga sono i titoli delle colonne)
-- con lo stato pagato indipendente dalla tessera conclusa.
-- Solo staff approvato (admin, reception, trainer) vede e scrive; cancellare solo admin/reception.
-- profile_id serve in futuro per collegare il cliente a mano al suo account dell'app.
-- Si può rieseguire.

create table if not exists public.manual_clients (
  id uuid primary key default gen_random_uuid(),
  first_name text not null check (length(btrim(first_name)) between 1 and 60),
  last_name text not null check (length(btrim(last_name)) between 1 and 60),
  phone text check (phone is null or length(phone) <= 30),
  birth_date date check (birth_date is null or birth_date between date '1900-01-01' and current_date),
  height_cm numeric(5,1) check (height_cm is null or height_cm between 50 and 250),
  weight_kg numeric(5,1) check (weight_kg is null or weight_kg between 20 and 300),
  notes text check (notes is null or length(notes) <= 2000),
  cert_ok boolean not null default false,
  cert_expires_on date,
  profile_id uuid unique references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.manual_cards (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.manual_clients(id) on delete cascade,
  title text not null default 'Tessera ingressi' check (length(btrim(title)) between 1 and 60),
  -- rows: ogni riga è un ingresso e la prima riga ha i titoli (es. Data, Tipo)
  -- boxes: ogni casella è un ingresso (es. 8x8 = 64 caselle)
  layout text not null default 'rows' check (layout in ('rows','boxes')),
  cells jsonb not null check (
    jsonb_typeof(cells) = 'array'
    and jsonb_array_length(cells) between 1 and 101
    and octet_length(cells::text) <= 100000
  ),
  completed boolean not null default false,
  paid boolean not null default false,
  paid_on date,
  amount_cents int check (amount_cents is null or amount_cents between 0 and 1000000),
  notes text check (notes is null or length(notes) <= 1000),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists manual_cards_client_idx on public.manual_cards(client_id);

-- updated_at
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists manual_clients_touch on public.manual_clients;
create trigger manual_clients_touch before update on public.manual_clients for each row execute function private.touch_updated_at();
drop trigger if exists manual_cards_touch on public.manual_cards;
create trigger manual_cards_touch before update on public.manual_cards for each row execute function private.touch_updated_at();

-- registro attività: pagamenti delle tessere e cancellazioni (non ogni cella scritta)
drop trigger if exists audit_manual_cards on public.manual_cards;
create trigger audit_manual_cards after update of paid, paid_on, amount_cents or delete on public.manual_cards
  for each row execute function private.audit();
drop trigger if exists audit_manual_clients on public.manual_clients;
create trigger audit_manual_clients after delete on public.manual_clients
  for each row execute function private.audit();

-- RLS
alter table public.manual_clients enable row level security;
alter table public.manual_cards enable row level security;

drop policy if exists mc_select on public.manual_clients;
drop policy if exists mc_insert on public.manual_clients;
drop policy if exists mc_update on public.manual_clients;
drop policy if exists mc_delete on public.manual_clients;
create policy mc_select on public.manual_clients for select to authenticated
  using (private.is_staff() and private.is_approved());
create policy mc_insert on public.manual_clients for insert to authenticated
  with check (private.is_staff() and private.is_approved());
create policy mc_update on public.manual_clients for update to authenticated
  using (private.is_staff() and private.is_approved())
  with check (private.is_staff() and private.is_approved());
create policy mc_delete on public.manual_clients for delete to authenticated
  using (private.is_front() and private.is_approved());

drop policy if exists mk_select on public.manual_cards;
drop policy if exists mk_insert on public.manual_cards;
drop policy if exists mk_update on public.manual_cards;
drop policy if exists mk_delete on public.manual_cards;
create policy mk_select on public.manual_cards for select to authenticated
  using (private.is_staff() and private.is_approved());
create policy mk_insert on public.manual_cards for insert to authenticated
  with check (private.is_staff() and private.is_approved());
create policy mk_update on public.manual_cards for update to authenticated
  using (private.is_staff() and private.is_approved())
  with check (private.is_staff() and private.is_approved());
create policy mk_delete on public.manual_cards for delete to authenticated
  using (private.is_front() and private.is_approved());

revoke all on public.manual_clients, public.manual_cards from anon, authenticated;
grant select, delete on public.manual_clients, public.manual_cards to authenticated;
-- si scrivono solo i campi del modulo: chi l'ha creata e il collegamento all'account
-- (profile_id, da fare in futuro con una funzione per l'admin) non si toccano dall'app
grant insert (first_name, last_name, phone, birth_date, height_cm, weight_kg, notes, cert_ok, cert_expires_on),
      update (first_name, last_name, phone, birth_date, height_cm, weight_kg, notes, cert_ok, cert_expires_on)
  on public.manual_clients to authenticated;
grant insert (client_id, title, layout, cells, completed, paid, paid_on, amount_cents, notes),
      update (title, layout, cells, completed, paid, paid_on, amount_cents, notes)
  on public.manual_cards to authenticated;

-- controllo: deve restituire 2 righe con rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename in ('manual_clients','manual_cards');
