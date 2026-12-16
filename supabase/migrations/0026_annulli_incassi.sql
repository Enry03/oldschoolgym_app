-- Annullare incassi senza perdere la contabilità + "Incassi del mese" chiari.
--
-- 1. payments e sales: colonne voided_at / voided_by / void_reason. Un incasso registrato non si cancella
--    più: si ANNULLA (storno). Resta nello storico barrato e non conta negli incassi.
--    * Si possono cancellare solo i pagamenti ancora "da incassare" (status pending): sono solo promemoria.
--    * Le vendite del negozio non si cancellano, si annullano.
--    * Un annullo non si può togliere e l'importo di un incasso annullato non si modifica.
-- 2. Incassi del mese (dashboard) e grafico 6 mesi (statistiche) contano le stesse tre fonti:
--    pagamenti incassati + tessere pagate (data pagamento) + vendite del negozio, tolti gli annullati,
--    con il mese calcolato sull'ora italiana. "Da incassare" comprende anche le tessere non pagate con un prezzo.
-- 3. revenue_detail(mese): l'elenco delle voci che compongono gli incassi del mese (pagina Statistiche).

-- ===== 1. Annullo (storno) =====
alter table public.payments
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.profiles(id) on delete set null,
  add column if not exists void_reason text check (void_reason is null or length(void_reason) <= 300);
alter table public.sales
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references public.profiles(id) on delete set null,
  add column if not exists void_reason text check (void_reason is null or length(void_reason) <= 300);

-- (in plpgsql le condizioni non si fermano a metà: una funzione per tabella)
create or replace function private.guard_void_payment()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.voided_at is not null then
    if new.voided_at is null then raise exception 'Un incasso annullato non si può ripristinare: registralo di nuovo'; end if;
    if (new.amount_cents, new.status, new.paid_at) is distinct from (old.amount_cents, old.status, old.paid_at) then
      raise exception 'Questo pagamento è annullato e non si modifica';
    end if;
    new.voided_at := old.voided_at; new.voided_by := old.voided_by; new.void_reason := old.void_reason;
  elsif new.voided_at is not null then
    if new.status <> 'paid' then raise exception 'Un pagamento da incassare non si annulla: eliminalo'; end if;
    new.voided_at := now();
    new.voided_by := (select auth.uid());
  end if;
  return new;
end $$;
revoke execute on function private.guard_void_payment() from public, anon, authenticated;

create or replace function private.guard_void_sale()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.voided_at is not null then
    if new.voided_at is null then raise exception 'Una vendita annullata non si può ripristinare: registrala di nuovo'; end if;
    if (new.total_cents, new.quantity) is distinct from (old.total_cents, old.quantity) then
      raise exception 'Questa vendita è annullata e non si modifica';
    end if;
    new.voided_at := old.voided_at; new.voided_by := old.voided_by; new.void_reason := old.void_reason;
  elsif new.voided_at is not null then
    new.voided_at := now();
    new.voided_by := (select auth.uid());
  end if;
  return new;
end $$;
revoke execute on function private.guard_void_sale() from public, anon, authenticated;

drop trigger if exists guard_void on public.payments;
create trigger guard_void before update on public.payments for each row execute function private.guard_void_payment();
drop trigger if exists guard_void on public.sales;
create trigger guard_void before update on public.sales for each row execute function private.guard_void_sale();

-- cancellare: solo i pagamenti da incassare, mai le vendite (i trigger di sistema, come l'eliminazione
-- di un account, girano come proprietario e non passano da qui)
drop policy if exists payments_delete_only_pending on public.payments;
create policy payments_delete_only_pending on public.payments as restrictive for delete to authenticated
  using (status = 'pending');
drop policy if exists sales_no_delete on public.sales;
create policy sales_no_delete on public.sales as restrictive for delete to authenticated using (false);

-- ===== 2. Incassi: una sola regola per dashboard e statistiche =====
create or replace function private.revenue_cents(p_from date, p_to date) -- p_to escluso
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'payments', (select coalesce(sum(amount_cents), 0) from public.payments
                 where status = 'paid' and voided_at is null
                   and (paid_at at time zone 'Europe/Rome')::date >= p_from and (paid_at at time zone 'Europe/Rome')::date < p_to),
    'cards', (select coalesce(sum(amount_cents), 0) from public.manual_cards
              where paid and paid_on >= p_from and paid_on < p_to),
    'sales', (select coalesce(sum(total_cents), 0) from public.sales
              where voided_at is null
                and (created_at at time zone 'Europe/Rome')::date >= p_from and (created_at at time zone 'Europe/Rome')::date < p_to)
  )
$$;
revoke execute on function private.revenue_cents(date, date) from public, anon, authenticated;

create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb; inact int; m0 date := date_trunc('month', now() at time zone 'Europe/Rome')::date; rev jsonb;
begin
  if not private.is_staff() then raise exception 'Non autorizzato'; end if;
  select inactivity_days into inact from public.gym_settings where id = 1;
  if private.is_front() then rev := private.revenue_cents(m0, (m0 + interval '1 month')::date); end if;
  select jsonb_build_object(
    'active_members', (select count(distinct m.user_id) from public.memberships m where m.status = 'active' and (m.end_date is null or m.end_date >= current_date)),
    'total_clients', (select count(*) from public.profiles where role = 'client'),
    'checkins_today', (select count(*) from public.checkins where allowed and checked_at >= date_trunc('day', now() at time zone 'Europe/Rome') at time zone 'Europe/Rome'),
    'in_gym_now', (select count(distinct user_id) from public.checkins where allowed and checked_at > now() - interval '90 minutes'),
    'revenue_month_cents', case when rev is not null then (rev->>'payments')::bigint + (rev->>'cards')::bigint + (rev->>'sales')::bigint end,
    'revenue_month', rev,
    'pending_payments_cents', case when private.is_front() then
        (select coalesce(sum(amount_cents),0) from public.payments where status = 'pending')
      + (select coalesce(sum(amount_cents),0) from public.manual_cards where not paid and amount_cents > 0) else null end,
    'expiring_7d', (select count(*) from public.memberships where status = 'active' and end_date between current_date and current_date + 7),
    'certs_expiring_30d', (select count(*) from public.medical_certificates c where c.expires_on between current_date and current_date + 30),
    'new_leads', (select count(*) from public.leads where status = 'new'),
    'at_risk', (select count(*) from public.profiles p where p.role = 'client' and p.is_active
        and (private.active_membership(p.id)).id is not null
        and not exists (select 1 from public.checkins c where c.user_id = p.id and c.checked_at > now() - make_interval(days => inact))),
    'today_sessions', (select coalesce(jsonb_agg(x order by x.starts_at), '[]'::jsonb) from (
        select s.id, s.title, s.starts_at, s.capacity,
          (select count(*) from public.bookings b where b.session_id = s.id and b.status in ('booked','attended')) as booked
        from public.sessions s
        where not s.is_cancelled and (s.starts_at at time zone 'Europe/Rome')::date = (now() at time zone 'Europe/Rome')::date) x),
    'checkins_week', (select coalesce(jsonb_agg(x order by x.day), '[]'::jsonb) from (
        select d::date as day, (select count(*) from public.checkins c where c.allowed and (c.checked_at at time zone 'Europe/Rome')::date = d::date) as n
        from generate_series(current_date - 6, current_date, interval '1 day') d) x)
  ) into res;
  return res;
end $$;

create or replace function public.admin_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare inact int; m0 date := date_trunc('month', now() at time zone 'Europe/Rome')::date;
begin
  if not private.is_front() then raise exception 'Non autorizzato'; end if;
  select inactivity_days into inact from public.gym_settings where id = 1;
  return jsonb_build_object(
    'by_hour', (select coalesce(jsonb_agg(x order by x.h), '[]'::jsonb) from (
       select h, (select count(*) from public.checkins c where c.allowed and c.checked_at > now() - interval '30 days'
                  and extract(hour from c.checked_at at time zone 'Europe/Rome') = h) as n
       from generate_series(6, 22) h) x),
    'by_weekday', (select coalesce(jsonb_agg(x order by x.d), '[]'::jsonb) from (
       select d, (select count(*) from public.checkins c where c.allowed and c.checked_at > now() - interval '60 days'
                  and extract(isodow from c.checked_at at time zone 'Europe/Rome') = d) as n
       from generate_series(1, 7) d) x),
    'top_courses', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
       select s.title, count(*) as n from public.bookings b join public.sessions s on s.id = b.session_id
       where b.status in ('booked','attended') and s.starts_at > now() - interval '60 days'
       group by s.title order by n desc limit 6) x),
    'revenue_months', (select coalesce(jsonb_agg(x order by x.m), '[]'::jsonb) from (
       select to_char(d, 'YYYY-MM') as m,
         (select (r->>'payments')::bigint + (r->>'cards')::bigint + (r->>'sales')::bigint
            from private.revenue_cents(d::date, (d + interval '1 month')::date) r) as cents
       from generate_series(m0 - interval '5 months', m0, interval '1 month') d) x),
    'renewal_rate', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where renewed) / count(*)) end from (
       select exists (select 1 from public.memberships m2 where m2.user_id = m.user_id and m2.start_date > m.start_date) as renewed
       from public.memberships m where m.end_date between current_date - 90 and current_date) r),
    'no_show_rate', (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where b.status = 'no_show') / count(*)) end
       from public.bookings b join public.sessions s on s.id = b.session_id
       where s.starts_at between now() - interval '60 days' and now() and b.status in ('attended','no_show','booked')),
    'at_risk_clients', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
       select p.id, p.first_name, p.last_name, p.phone,
         (select max(c.checked_at) from public.checkins c where c.user_id = p.id and c.allowed) as last_checkin
       from public.profiles p
       where p.role = 'client' and p.is_active and (private.active_membership(p.id)).id is not null
         and not exists (select 1 from public.checkins c where c.user_id = p.id and c.checked_at > now() - make_interval(days => inact))
       order by last_checkin nulls first limit 30) x)
  );
end $$;

-- ===== 3. Da dove vengono gli incassi del mese =====
create or replace function public.revenue_detail(p_month date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare m0 date := date_trunc('month', coalesce(p_month, (now() at time zone 'Europe/Rome')::date))::date;
        m1 date := (m0 + interval '1 month')::date;
begin
  if not (private.is_front() and private.is_approved()) then raise exception 'Non autorizzato'; end if;
  return (select coalesce(jsonb_agg(x order by x.day desc, x.kind), '[]'::jsonb) from (
    select 'payment' as kind, p.id, (p.paid_at at time zone 'Europe/Rome')::date as day, p.user_id,
           coalesce(nullif(trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')), ''), p.customer_name) as who,
           p.description as what, p.method::text as method, p.amount_cents as cents, p.voided_at is not null as voided
      from public.payments p left join public.profiles pr on pr.id = p.user_id
      where p.status = 'paid' and (p.paid_at at time zone 'Europe/Rome')::date >= m0 and (p.paid_at at time zone 'Europe/Rome')::date < m1
    union all
    select 'card', c.id, c.paid_on, c.user_id, trim(coalesce(pr.first_name,'') || ' ' || coalesce(pr.last_name,'')),
           c.title, null, coalesce(c.amount_cents, 0), false
      from public.manual_cards c join public.profiles pr on pr.id = c.user_id
      where c.paid and c.paid_on >= m0 and c.paid_on < m1
    union all
    select 'sale', s.id, (s.created_at at time zone 'Europe/Rome')::date, s.user_id, null,
           s.product_name || case when s.quantity > 1 then ' x' || s.quantity else '' end, s.method::text, s.total_cents, s.voided_at is not null
      from public.sales s
      where (s.created_at at time zone 'Europe/Rome')::date >= m0 and (s.created_at at time zone 'Europe/Rome')::date < m1
  ) x);
end $$;
revoke execute on function public.revenue_detail(date) from public, anon;
grant execute on function public.revenue_detail(date) to authenticated;
revoke execute on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;
revoke execute on function public.admin_stats() from public, anon;
grant execute on function public.admin_stats() to authenticated;

-- Verifica (deve restituire: 3 | 2 | 2 | 1)
select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'payments'
          and column_name in ('voided_at','voided_by','void_reason')) as colonne_annullo,
       (select count(*) from pg_trigger where tgname = 'guard_void') as trigger_annullo,
       (select count(*) from pg_policies where policyname in ('payments_delete_only_pending','sales_no_delete')) as regole_cancellazione,
       (select count(*) from pg_proc where proname = 'revenue_detail') as funzione_dettaglio;
