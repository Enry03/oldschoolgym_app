-- 0022: bacheca con avvisi urgenti e scadenza.
-- - is_urgent: avviso importante (palestra chiusa, allagata...) mostrato in rosso in cima alla home
--   e notificato con titolo "Avviso:" invece del megafono.
-- - expires_at: dopo questa data l'annuncio sparisce da clienti e sito (lo staff lo vede ancora).
-- - la notifica apre direttamente l'annuncio (/app/news?id=...).
-- Si può rieseguire.

alter table public.announcements add column if not exists is_urgent boolean not null default false;
alter table public.announcements add column if not exists expires_at timestamptz;
alter table public.announcements drop constraint if exists announcements_expires_check;
alter table public.announcements add constraint announcements_expires_check
  check (expires_at is null or expires_at > published_at);
-- limiti di lunghezza (prima mancavano)
alter table public.announcements drop constraint if exists announcements_len_check;
alter table public.announcements add constraint announcements_len_check
  check (length(title) between 1 and 140 and length(body) between 1 and 4000 and length(category) <= 30) not valid;

drop policy if exists ann_select on public.announcements;
create policy ann_select on public.announcements for select to anon, authenticated
  using ((published_at <= now() and (expires_at is null or expires_at > now()) and (audience = 'all'
    or (audience = 'clients' and (select auth.uid()) is not null)
    or (audience = 'staff' and private.is_staff()))) or private.is_front());

create or replace function private.on_announcement()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, title, body, kind, link)
  select p.id,
         left(case when new.is_urgent then 'Avviso: ' else '📣 ' end || new.title, 140),
         left(new.body, 140),
         'news',
         '/app/news?id=' || new.id
  from public.profiles p
  where p.is_active and p.approval_status = 'approved'
    and (new.audience = 'all' or (new.audience = 'clients' and p.role = 'client') or (new.audience = 'staff' and p.role <> 'client'));
  return new;
end $$;
revoke execute on function private.on_announcement() from public, anon, authenticated;

create index if not exists announcements_published_idx on public.announcements (published_at desc);

-- Verifica: deve restituire 2 righe (is_urgent, expires_at)
select column_name from information_schema.columns
where table_schema = 'public' and table_name = 'announcements' and column_name in ('is_urgent', 'expires_at');
