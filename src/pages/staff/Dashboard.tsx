import { PushBanner } from '../../components/PushCard'
import PendingSignups from '../../components/PendingSignups'
import { m } from 'motion/react'
import { AlertTriangle, ArrowUpRight, Bell, CalendarClock, ChevronRight, ClipboardList, FileWarning, Ticket, UserPlus, UserX, Users, Wallet } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Avatar, Badge, Card, IconButton, SectionTitle, Skeleton, Stat } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { CLIENT_PREVIEW } from '../../layouts/Layouts'
import { euro, fmtDate, fmtTime, greeting } from '../../lib/format'
import { useAsync, useNotifications } from '../../lib/hooks'
import { supabase } from '../../lib/supabase'

const Charts = lazy(() => import('../../components/Charts'))

interface Dash {
  active_members: number
  total_clients: number
  checkins_today: number
  in_gym_now: number
  revenue_month_cents: number | null
  revenue_month: { payments: number; cards: number; sales: number } | null
  pending_payments_cents: number | null
  expiring_7d: number
  certs_expiring_30d: number
  new_leads: number
  at_risk: number
  today_sessions: { id: string; title: string; starts_at: string; capacity: number; booked: number }[]
  checkins_week: { day: string; n: number }[]
}

export default function StaffDashboard() {
  const { profile, isFront, isAdmin } = useAuth()
  const nav = useNavigate()
  const { unread } = useNotifications(profile?.id)
  const { data: d, loading } = useAsync(async () => {
    const { data, error } = await supabase.rpc('admin_dashboard')
    if (error) throw error
    return data as Dash
  })
  const { data: recent } = useAsync(async () => {
    const { data } = await supabase.from('checkins').select('id, checked_at, allowed, reason, profiles!checkins_user_id_fkey(first_name, last_name, avatar_url)').order('checked_at', { ascending: false }).limit(6)
    return (data as unknown as { id: string; checked_at: string; allowed: boolean; reason: string | null; profiles: { first_name: string; last_name: string; avatar_url: string | null } }[]) ?? []
  })

  return (
    <div>
      <PushBanner />
      <div className="flex items-center justify-end gap-2">
        <Link to={CLIENT_PREVIEW} className="glass rounded-full px-4 py-2.5 text-xs font-semibold text-cream/80 hover:text-cream">
          Vedi vista cliente
        </Link>
        <IconButton aria-label="Notifiche" badge={unread} onClick={() => nav('/staff/notifiche')} className="glass !bg-transparent">
          <Bell className="size-5" />
        </IconButton>
      </div>
      <h1 className="mb-8 mt-5 text-[34px] font-bold leading-[1.05] tracking-[-0.035em]">
        {greeting()}
        {profile?.first_name && (
          <>
            ,<br />
            <span className="text-gold">{profile.first_name}</span>
          </>
        )}
      </h1>

      {isAdmin && <PendingSignups />}

      {loading || !d ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {/* La card grande: chi c'è in sala adesso */}
            <m.button type="button" whileTap={{ scale: 0.98 }} onClick={() => nav('/staff/checkin')} className="col-span-2 rounded-[28px] bg-gold p-5 text-left text-ink md:col-span-2 md:row-span-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium opacity-70">In sala ora</span>
                <span className="grid size-10 place-items-center rounded-full bg-ink text-gold">
                  <ArrowUpRight className="size-5" />
                </span>
              </div>
              <div className="mt-3 flex items-end gap-2">
                <span className="num text-[72px] leading-[0.85]">{d.in_gym_now}</span>
                <span className="mb-1 text-sm font-medium opacity-70">{d.checkins_today} ingressi oggi</span>
              </div>
            </m.button>
            <Stat icon={<Users />} label="Iscritti attivi" value={d.active_members} sub={`su ${d.total_clients} clienti`} onClick={() => nav('/staff/clienti')} />
            {isFront ? (
              <Stat icon={<Wallet />} label={`Incassato a ${fmtDate(new Date(), 'MMMM')}`} value={euro(d.revenue_month_cents ?? 0)} sub={d.pending_payments_cents ? `${euro(d.pending_payments_cents)} ancora da incassare` : 'Nessun sospeso · tocca per il dettaglio'} onClick={() => nav('/staff/statistiche#incassi')} />
            ) : (
              <Stat icon={<CalendarClock />} label="Lezioni oggi" value={d.today_sessions.length} />
            )}
            <Stat icon={<UserPlus />} label="Richieste di prova" value={d.new_leads} sub="Dal sito" onClick={() => nav('/staff/lead')} />
            <Stat icon={<CalendarClock />} label="Scadono in 7 giorni" value={d.expiring_7d} sub="abbonamenti" onClick={() => nav('/staff/clienti?filtro=scadenza')} />
          </div>

          {/* Da controllare: solo le voci che hanno qualcosa */}
          {(() => {
            const alerts = [
              { n: d.certs_expiring_30d, t: 'certificati scadono entro 30 giorni', icon: FileWarning, to: '/staff/clienti?filtro=certificato' },
              { n: d.at_risk, t: 'clienti non vengono da un po\'', icon: AlertTriangle, to: '/staff/statistiche' },
            ].filter((a) => a.n > 0)
            if (alerts.length === 0) return null
            return (
              <div className="card mt-3 divide-y divide-line/50 p-0">
                {alerts.map((a) => (
                  <Link key={a.t} to={a.to} className="flex items-center gap-3 p-3">
                    <a.icon className="size-[18px] shrink-0 text-gold" strokeWidth={1.75} />
                    <span className="w-6 text-right font-semibold tabular-nums">{a.n}</span>
                    <span className="flex-1 text-sm text-cream/80">{a.t}</span>
                    <ChevronRight className="size-4 text-muted" />
                  </Link>
                ))}
              </div>
            )
          })()}

          <FollowUps />

          <div className="mt-2 grid gap-4 md:grid-cols-2">
            <div>
              <SectionTitle action={<Link to="/staff/calendario" className="text-xs font-semibold text-gold">Gestisci</Link>}>Lezioni di oggi</SectionTitle>
              {d.today_sessions.length === 0 ? (
                <p className="card p-4 text-sm text-muted">Nessuna lezione oggi</p>
              ) : (
                <div className="card divide-y divide-line/50 p-0">
                  {d.today_sessions.map((s) => {
                    const pct = s.booked / Math.max(1, s.capacity)
                    return (
                      <Link key={s.id} to={`/staff/calendario?sessione=${s.id}`} className="flex items-center gap-3 p-3">
                        <div className="w-12 font-semibold tabular-nums">{fmtTime(s.starts_at)}</div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-semibold">{s.title}</div>
                          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10">
                            <div className={`h-full ${pct >= 1 ? 'bg-danger' : 'bg-gold'}`} style={{ width: `${Math.min(100, pct * 100)}%` }} />
                          </div>
                        </div>
                        <Badge tone={pct >= 1 ? 'red' : 'gray'}>
                          {s.booked}/{s.capacity}
                        </Badge>
                      </Link>
                    )
                  })}
                </div>
              )}
            </div>
            <div>
              <SectionTitle>Ingressi ultimi 7 giorni</SectionTitle>
              <Card className="p-3">
                {d.checkins_week.some((w) => w.n > 0) ? (
                  <Suspense fallback={<Skeleton className="h-48" />}>
                    <Charts kind="bar" data={d.checkins_week.map((w) => ({ x: fmtDate(w.day, 'EEE'), y: w.n }))} />
                  </Suspense>
                ) : (
                  <p className="p-1 text-sm text-muted">Ancora nessun ingresso questa settimana</p>
                )}
              </Card>
            </div>
          </div>
        </>
      )}

      <SectionTitle action={<Link to="/staff/checkin" className="text-xs font-semibold text-gold">Scanner</Link>}>Ultimi ingressi</SectionTitle>
      <div className="card divide-y divide-line/50 p-0">
        {(recent ?? []).length === 0 && <p className="p-4 text-sm text-muted">Ancora nessun ingresso registrato</p>}
        {(recent ?? []).map((c) => (
          <div key={c.id} className="flex items-center gap-3 p-3">
            <Avatar p={c.profiles} size={32} />
            <div className="flex-1">
              <div className="text-sm font-semibold">
                {c.profiles?.first_name} {c.profiles?.last_name}
              </div>
              <div className="text-xs text-muted">{c.allowed ? 'Ingresso consentito' : c.reason}</div>
            </div>
            <span className="text-xs text-muted">{fmtTime(c.checked_at)}</span>
            <span className={`size-2.5 rounded-full ${c.allowed ? 'bg-success' : 'bg-danger'}`} />
          </div>
        ))}
      </div>
    </div>
  )
}

interface FollowPerson {
  id: string
  first_name: string
  last_name: string
  avatar_url: string | null
}
interface Followups {
  absence_days: number
  plan_weeks: number
  absent: (FollowPerson & { days: number; ever: boolean })[]
  plans: (FollowPerson & { plan_id: string; title: string; weeks: number })[]
  entries: (FollowPerson & { entries_left: number; plan_name: string })[]
}

/** Clienti da seguire: assenti, schede da cambiare, ingressi finiti. Il trainer vede solo i suoi. */
function FollowUps() {
  const { data: f } = useAsync(async () => {
    const { data, error } = await supabase.rpc('staff_followups')
    if (error) throw error
    return data as Followups
  })
  if (!f) return null
  const rows = [
    ...f.absent.map((p) => ({ key: `a${p.id}`, p, icon: UserX, text: p.ever ? `non viene da ${p.days} giorni` : `iscritto da ${p.days} giorni, mai venuto` })),
    ...f.plans.map((p) => ({ key: `p${p.plan_id}`, p, icon: ClipboardList, text: `scheda "${p.title}" da ${p.weeks} settimane` })),
    ...f.entries.map((p) => ({ key: `e${p.id}`, p, icon: Ticket, text: p.entries_left === 0 ? 'ingressi finiti' : `ancora ${p.entries_left} ${p.entries_left === 1 ? 'ingresso' : 'ingressi'}` })),
  ]
  return (
    <>
      <SectionTitle>Da seguire</SectionTitle>
      {rows.length === 0 ? (
        <p className="card p-4 text-sm text-muted">Tutto in ordine: nessun cliente assente da più di {f.absence_days} giorni, nessuna scheda più vecchia di {f.plan_weeks} settimane.</p>
      ) : (
        <div className="card divide-y divide-line/50 p-0">
          {rows.slice(0, 12).map((r) => (
            <Link key={r.key} to={`/staff/clienti/${r.p.id}`} className="flex items-center gap-3 p-3">
              <Avatar p={r.p} size={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">
                  {r.p.first_name} {r.p.last_name}
                </div>
                <div className="flex items-center gap-1 text-xs text-muted">
                  <r.icon className="size-3.5 shrink-0" aria-hidden /> {r.text}
                </div>
              </div>
              <ChevronRight className="size-4 text-muted" />
            </Link>
          ))}
        </div>
      )}
    </>
  )
}
