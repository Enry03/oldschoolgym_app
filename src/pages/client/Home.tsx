import { PushBanner } from '../../components/PushCard'
import { AlertTriangle, ArrowUpRight, Bell, CalendarPlus, ChevronRight, Dumbbell, Gift, LineChart, MessageCircle, Newspaper, Users } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar, Badge, IconButton, Ring, SectionTitle, Skeleton } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { daysUntil, fmtDate, fmtTime, greeting } from '../../lib/format'
import { useAsync, useNotifications } from '../../lib/hooks'
import { supabase } from '../../lib/supabase'
import type { Announcement, Certificate, Membership, SessionRow } from '../../lib/types'

export function useMyMembership(uid?: string) {
  return useAsync(async () => {
    if (!uid) return null
    const { data } = await supabase.from('memberships').select('*').eq('user_id', uid).order('end_date', { ascending: false, nullsFirst: true }).limit(5)
    const list = (data as Membership[]) ?? []
    const today = new Date().toISOString().slice(0, 10)
    return list.find((m) => m.status === 'active' && (!m.end_date || m.end_date >= today)) ?? list[0] ?? null
  }, [uid])
}

export default function ClientHome() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const { unread } = useNotifications(profile?.id)
  const { data: membership, loading: mLoading } = useMyMembership(profile?.id)

  const { data: next } = useAsync(async () => {
    const now = new Date()
    const to = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30)
    const { data } = await supabase.rpc('get_sessions', { p_from: now.toISOString(), p_to: to.toISOString() })
    return ((data as SessionRow[]) ?? []).filter((s) => s.my_status === 'booked' || s.my_status === 'waitlist').slice(0, 2)
  }, [profile?.id])

  const { data: occupancy } = useAsync(async () => {
    const { data } = await supabase.rpc('gym_occupancy')
    return data as { now: number; capacity: number; by_hour: { h: number; n: number }[] } | null
  })

  const { data: news } = useAsync(async () => {
    const { data } = await supabase.from('announcements').select('*').order('is_urgent', { ascending: false }).order('is_pinned', { ascending: false }).order('published_at', { ascending: false }).limit(5)
    return (data as Announcement[]) ?? []
  })

  const { data: cert } = useAsync(async () => {
    if (!profile) return null
    const { data } = await supabase.from('medical_certificates').select('*').eq('user_id', profile.id).order('expires_on', { ascending: false }).limit(1).maybeSingle()
    return data as Certificate | null
  }, [profile?.id])

  const active = membership && membership.status === 'active' && (!membership.end_date || (daysUntil(membership.end_date) ?? 0) >= 0)
  const left = daysUntil(membership?.end_date)
  const total = membership?.end_date ? Math.max(1, (new Date(membership.end_date).getTime() - new Date(membership.start_date).getTime()) / 86400000) : 1
  const certDays = daysUntil(cert?.expires_on)
  const occ = occupancy ? Math.min(1, occupancy.now / Math.max(1, occupancy.capacity)) : 0

  const firstName = profile?.first_name
  const occLabel = occ < 0.35 ? 'tranquilla' : occ < 0.7 ? 'media' : 'piena'
  const others = news?.filter((n) => !n.is_urgent) ?? []

  return (
    <div>
      {/* Barra in alto: avatar e notifiche, il saluto sta sotto in grande */}
      <div className="flex items-center justify-between">
        <Link to="/app/profilo" aria-label="Profilo">
          <Avatar p={profile} size={40} />
        </Link>
        <IconButton aria-label="Notifiche" badge={unread} onClick={() => nav('/app/notifiche')} className="glass !bg-transparent">
          <Bell className="size-5" />
        </IconButton>
      </div>

      <h1 className="mt-6 text-[34px] font-bold leading-[1.05] tracking-[-0.035em]">
        {greeting()}
        {firstName && (
          <>
            ,<br />
            <span className="text-gold">{firstName}</span>
          </>
        )}
      </h1>
      {occupancy && (
        <div className="glass mt-4 inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm">
          <span className="relative flex size-2">
            <span className="absolute inset-0 rounded-full bg-success" />
          </span>
          <span className="font-semibold tabular-nums">
            {occupancy.now} su {occupancy.capacity}
          </span>
          <span className="text-muted">in sala, {occLabel}</span>
        </div>
      )}

      <div className="mt-6 space-y-3 empty:hidden">
        {/* Avvisi urgenti della palestra (chiusure, guasti...) */}
        {news
          ?.filter((n) => n.is_urgent)
          .map((n) => (
            <Link key={n.id} to={`/app/news?id=${n.id}`} className="flex items-start gap-3 rounded-2xl border border-danger/30 bg-danger/10 p-4">
              <AlertTriangle className="mt-0.5 size-[18px] shrink-0 text-danger" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{n.title}</span>
                <span className="line-clamp-2 block text-xs text-cream/80">{n.body}</span>
              </span>
              <ChevronRight className="mt-0.5 size-4 shrink-0 text-danger" />
            </Link>
          ))}
        <PushBanner />
        {cert === null || (certDays !== null && certDays < 15) ? (
          <button onClick={() => nav('/app/profilo#certificato')} className="flex w-full items-center gap-3 rounded-2xl border border-danger/30 bg-danger/10 p-4 text-left">
            <AlertTriangle className="size-[18px] shrink-0 text-danger" />
            <span className="flex-1 text-sm">
              {cert === null ? 'Carica il certificato medico per poter entrare' : certDays! < 0 ? 'Il certificato medico è scaduto' : `Il certificato medico scade tra ${certDays} giorni`}
            </span>
            <ChevronRight className="size-4 text-danger" />
          </button>
        ) : null}
      </div>

      {/* Abbonamento: la card grande e gialla della pagina */}
      <div className="mt-6">
        {mLoading ? (
          <Skeleton className="h-48 rounded-[28px]" />
        ) : (
          <Link to="/app/abbonamento" className={`relative block overflow-hidden rounded-[28px] p-5 ${active ? 'bg-gold text-ink' : 'card text-cream'}`}>
            {active && <span aria-hidden className="pointer-events-none absolute -right-6 -top-10 h-40 w-40 rounded-full border-[18px] border-ink/[0.06]" />}
            <div className="relative flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-[13px] font-medium opacity-70">Il tuo abbonamento</div>
                <div className="mt-1 text-[22px] font-bold leading-tight tracking-[-0.02em]">{membership?.plan_name ?? 'Nessun piano attivo'}</div>
              </div>
              {active && left !== null && membership?.entries_left == null && (
                <Ring value={left / total} size={64} stroke={6} color="#08090B">
                  <span className="text-[11px] font-semibold">{Math.round((left / total) * 100)}%</span>
                </Ring>
              )}
            </div>
            <div className="relative mt-6 flex items-end justify-between gap-4">
              <div>
                {active && (membership?.entries_left != null || left !== null) ? (
                  <>
                    <div className="num text-[64px] leading-[0.9]">{membership?.entries_left ?? left}</div>
                    <div className="mt-1.5 text-sm font-medium opacity-75">
                      {membership?.entries_left != null ? 'ingressi rimasti' : 'giorni rimasti'}
                      {membership?.end_date ? ` · fino al ${fmtDate(membership.end_date, 'd MMM')}` : ''}
                    </div>
                  </>
                ) : (
                  <div className="text-sm opacity-75">{!membership ? 'Passa in reception per attivarlo' : active ? 'Attivo' : 'Scaduto, rinnovalo in reception'}</div>
                )}
              </div>
              <span className={`grid size-12 shrink-0 place-items-center rounded-full ${active ? 'bg-ink text-gold' : 'bg-white/10 text-cream'}`}>
                <ArrowUpRight className="size-5" />
              </span>
            </div>
          </Link>
        )}
      </div>

      {/* Prossima lezione */}
      <SectionTitle action={<Link to="/app/calendario" className="text-sm font-medium text-gold">Calendario</Link>}>Prossime lezioni</SectionTitle>
      {next && next.length > 0 ? (
        <div className="space-y-2">
          {next.map((s) => (
            <Link key={s.id} to="/app/calendario" className="card flex items-center gap-4 p-4">
              <div className="grid size-16 shrink-0 place-items-center rounded-2xl bg-white/[0.06] text-center">
                <div>
                  <div className="text-[11px] font-medium uppercase text-muted">{fmtDate(s.starts_at, 'EEE')}</div>
                  <div className="num text-2xl leading-none">{fmtDate(s.starts_at, 'd')}</div>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[17px] font-semibold tracking-[-0.01em]">{s.title}</div>
                <div className="mt-0.5 text-sm text-muted">
                  {fmtTime(s.starts_at)} · {s.trainer_name ?? 'Staff OldSchool'}
                </div>
              </div>
              <Badge tone={s.my_status === 'booked' ? 'green' : 'gold'}>{s.my_status === 'booked' ? 'Prenotato' : 'In attesa'}</Badge>
            </Link>
          ))}
        </div>
      ) : (
        <Link to="/app/calendario" className="card flex items-center gap-4 p-4">
          <span className="grid size-12 place-items-center rounded-2xl bg-white/[0.06]">
            <CalendarPlus className="size-5 text-muted" />
          </span>
          <div className="flex-1 text-[15px]">Nessuna lezione prenotata</div>
          <ChevronRight className="size-4 text-muted" />
        </Link>
      )}

      {/* Scorciatoie a griglia: la scheda è la più grande */}
      <SectionTitle>Per te</SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        <Link to="/app/allenamento" className="card relative row-span-2 flex min-h-[200px] flex-col justify-between overflow-hidden p-4">
          <Dumbbell aria-hidden className="pointer-events-none absolute -bottom-4 -right-4 size-32 rotate-[-20deg] text-white/[0.05]" strokeWidth={1.5} />
          <span className="grid size-11 place-items-center rounded-full bg-gold text-ink">
            <Dumbbell className="size-5" strokeWidth={2} />
          </span>
          <div className="relative">
            <div className="text-[19px] font-bold leading-tight tracking-[-0.02em]">La tua scheda</div>
            <div className="mt-1 text-sm text-muted">Esercizi e pesi</div>
          </div>
        </Link>
        {[
          { to: '/app/allenamento?tab=progressi', icon: LineChart, label: 'Progressi' },
          { to: '/app/messaggi', icon: MessageCircle, label: 'Trainer' },
        ].map((a) => (
          <Link key={a.to} to={a.to} className="card flex min-h-[94px] flex-col justify-between p-4">
            <a.icon className="size-5 text-gold" strokeWidth={1.8} />
            <span className="text-[15px] font-semibold">{a.label}</span>
          </Link>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        {[
          { to: '/app/news', icon: Newspaper, label: 'Bacheca' },
          { to: '/app/invita', icon: Gift, label: 'Invita' },
          { to: '/app/personal', icon: Users, label: 'Personal' },
        ].map((a) => (
          <Link key={a.to} to={a.to} className="card flex flex-col items-center gap-2 px-2 py-4">
            <a.icon className="size-5 text-cream/80" strokeWidth={1.8} />
            <span className="text-[13px] font-medium">{a.label}</span>
          </Link>
        ))}
      </div>

      {/* Bacheca: card che scorrono di lato */}
      {others.length > 0 && (
        <>
          <SectionTitle action={<Link to="/app/news" className="text-sm font-medium text-gold">Tutte</Link>}>Bacheca</SectionTitle>
          <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
            {others.slice(0, 5).map((n) => (
              <Link key={n.id} to={`/app/news?id=${n.id}`} className="card flex min-h-[132px] w-[78%] shrink-0 snap-start flex-col justify-between p-4">
                <span className="self-start rounded-full bg-white/[0.08] px-2.5 py-1 text-xs font-medium text-cream/80">{n.category}</span>
                <div>
                  <div className="line-clamp-2 text-[17px] font-semibold leading-snug tracking-[-0.01em]">{n.title}</div>
                  <div className="mt-1 text-xs text-muted">{fmtDate(n.published_at, 'd MMMM')}</div>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
