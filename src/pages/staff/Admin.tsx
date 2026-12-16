import { format } from 'date-fns'
import { m } from 'motion/react'
import { BarChart3, ChevronRight, ClipboardList, Download, History, LogOut, Megaphone, MessageCircle, Pencil, Package, Phone, Plus, ScanLine, Settings, Share2, ShoppingBag, Tablet, Tag, Trash2, Undo2, UserPlus, Users } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, PageHeader, SaveDelete, SectionTitle, Segmented, Select, Sheet, Skeleton, Stat, Textarea, Toggle } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { CLIENT_PREVIEW } from '../../layouts/Layouts'
import { downloadCsv, euro, fmtDate, fmtRelative, fullName, isoDate, methodLabel, roleLabel, whatsappShareUrl } from '../../lib/format'
import { DeleteSheet, EditSheet } from '../client/Profile'
import { useAsync } from '../../lib/hooks'
import { errMsg, supabase } from '../../lib/supabase'
import type { Announcement, GymSettings, Lead, PaymentMethod, Plan, Product } from '../../lib/types'

const Charts = lazy(() => import('../../components/Charts'))

/* ================= MENU ALTRO ================= */
export function More() {
  const { isFront, isAdmin, profile, signOut } = useAuth()
  const nav = useNavigate()
  const [edit, setEdit] = useState(false)
  const [del, setDel] = useState(false)
  const items = [
    { to: '/staff/checkin', icon: ScanLine, label: 'Check-in QR', show: true },
    { to: '/staff/tablet', icon: Tablet, label: 'QR ingresso e tablet', show: isAdmin },
    { to: '/staff/schede', icon: ClipboardList, label: 'Schede ed esercizi', show: true },
    { to: '/staff/messaggi', icon: MessageCircle, label: 'Messaggi', show: true },
    { to: '/staff/comunicazioni', icon: Megaphone, label: 'Comunicazioni e news', show: isFront },
    { to: '/staff/lead', icon: UserPlus, label: 'Lead e prove gratuite', show: isFront },
    { to: '/staff/statistiche', icon: BarChart3, label: 'Statistiche', show: isFront },
    { to: '/staff/listino', icon: Tag, label: 'Listino e codici sconto', show: isAdmin },
    { to: '/staff/shop', icon: ShoppingBag, label: 'Prodotti e vendite', show: isFront },
    { to: '/staff/export', icon: Download, label: 'Export per il commercialista', show: isFront },
    { to: '/staff/impostazioni', icon: Settings, label: 'Impostazioni palestra', show: isAdmin },
    { to: '/staff/registro', icon: History, label: 'Registro attività', show: isAdmin },
    { to: CLIENT_PREVIEW, icon: Users, label: 'Vedi vista cliente', show: true },
  ].filter((i) => i.show)
  return (
    <div>
      <PageHeader title="Altro" kicker="Strumenti di gestione" />
      {/* Il mio account: sul telefono il menu laterale non c'è, quindi Esci ed Elimina stanno qui */}
            <Card className="mb-6 space-y-3">
        <div className="flex items-center gap-3">
          <Avatar p={profile} size={44} />
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{fullName(profile)}</div>
            <div className="truncate text-xs text-muted">{profile?.email} · {roleLabel[profile?.role ?? 'client']}</div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" icon={<Pencil className="size-4" />} onClick={() => setEdit(true)}>
            Modifica
          </Button>
          <Button variant="ghost" icon={<LogOut className="size-4" />} onClick={async () => { await signOut(); nav('/') }}>
            Esci
          </Button>
        </div>
        <Button variant="danger" block icon={<Trash2 className="size-4" />} onClick={() => setDel(true)}>
          Elimina il mio account
        </Button>
      </Card>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((it, i) => (
          <m.div key={it.to} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0, transition: { delay: i * 0.03 } }}>
            <Link to={it.to} className="card flex items-center gap-3 p-4 transition hover:border-gold/40">
              <span className="grid size-11 place-items-center rounded-xl bg-gold/15 text-gold">
                <it.icon className="size-5" />
              </span>
              <span className="flex-1 font-semibold">{it.label}</span>
              <ChevronRight className="size-4 text-muted" />
            </Link>
          </m.div>
        ))}
      </div>

      <EditSheet open={edit} onClose={() => setEdit(false)} />
      <DeleteSheet open={del} onClose={() => setDel(false)} />
    </div>
  )
}

/* ================= COMUNICAZIONI ================= */
export function Comms() {
  const { profile } = useAuth()
  const [tab, setTab] = useState<'news' | 'push'>('news')
  const [edit, setEdit] = useState<Partial<Announcement> | null>(null)
  const [push, setPush] = useState({ title: '', body: '', target: 'all' })
  const [busy, setBusy] = useState(false)
  const { data, reload } = useAsync(async () => {
    const { data } = await supabase.from('announcements').select('*').order('published_at', { ascending: false }).limit(50)
    return (data as Announcement[]) ?? []
  })
  async function saveNews() {
    if (!edit?.title || !edit.body) return toast.error('Titolo e testo obbligatori')
    if (edit.expires_at && new Date(edit.expires_at) <= new Date()) return toast.error('La data di scadenza deve essere futura')
    const row = { title: edit.title, body: edit.body, category: edit.category ?? 'News', is_pinned: !!edit.is_pinned, is_urgent: !!edit.is_urgent, expires_at: edit.expires_at ?? null, audience: edit.audience ?? 'all', created_by: profile!.id }
    const { error } = edit.id ? await supabase.from('announcements').update(row).eq('id', edit.id) : await supabase.from('announcements').insert(row)
    if (error) return toast.error(errMsg(error))
    toast.success(edit.id ? 'News aggiornata' : 'News pubblicata e notificata')
    setEdit(null)
    reload()
  }
  async function sendPush() {
    if (!push.title) return toast.error('Inserisci un titolo')
    setBusy(true)
    const { data, error } = await supabase.rpc('broadcast', { p_title: push.title, p_body: push.body, p_target: push.target })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    toast.success(`Notifica inviata a ${data} persone`)
    setPush({ title: '', body: '', target: 'all' })
  }
  return (
    <div>
      <PageHeader title="Comunicazioni" back="/staff/altro" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'news', label: 'Bacheca' },
          { value: 'push', label: 'Notifica a gruppi' },
        ]}
        className="mb-5"
      />
      {tab === 'news' ? (
        <>
          <Button block icon={<Plus className="size-4" />} onClick={() => setEdit({ category: 'News', audience: 'all' })}>
            Nuova news
          </Button>
          <div className="mt-4 space-y-2">
            {(data ?? []).map((n) => (
              <button key={n.id} onClick={() => setEdit(n)} className="card flex w-full items-center gap-3 p-4 text-left">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    {n.is_urgent && <Badge tone="red">Urgente</Badge>}
                    <Badge tone="gold">{n.category}</Badge>
                    {n.is_pinned && <Badge tone="blue">In evidenza</Badge>}
                    {n.expires_at && new Date(n.expires_at) <= new Date() && <Badge>Scaduta</Badge>}
                  </div>
                  <div className="mt-1 font-semibold">{n.title}</div>
                  <div className="text-xs text-muted">
                    {fmtRelative(n.published_at)}
                    {n.expires_at && ` · visibile fino al ${fmtDate(n.expires_at, 'd MMM')}`}
                  </div>
                </div>
                <a
                  href={whatsappShareUrl(n)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Condividi su WhatsApp"
                  onClick={(e) => e.stopPropagation()}
                  className="grid size-10 shrink-0 place-items-center rounded-xl text-muted active:bg-surface-2"
                >
                  <Share2 className="size-4" />
                </a>
              </button>
            ))}
          </div>
        </>
      ) : (
        <Card className="space-y-3">
          <Field label="A chi">
            <Select value={push.target} onChange={(e) => setPush({ ...push, target: e.target.value })}>
              <option value="all">Tutti</option>
              <option value="clients">Tutti i clienti</option>
              <option value="active">Clienti con abbonamento attivo</option>
              <option value="expired">Clienti scaduti (per farli tornare)</option>
              <option value="marketing">Solo chi ha accettato le promozioni</option>
              <option value="staff">Solo lo staff</option>
            </Select>
          </Field>
          <Field label="Titolo">
            <Input value={push.title} maxLength={140} onChange={(e) => setPush({ ...push, title: e.target.value })} />
          </Field>
          <Field label="Messaggio">
            <Textarea value={push.body} maxLength={2000} onChange={(e) => setPush({ ...push, body: e.target.value })} />
          </Field>
          <p className="text-xs text-muted">Per le promozioni usa il gruppo "Solo chi ha accettato le promozioni" per rispettare il GDPR.</p>
          <Button block size="lg" loading={busy} icon={<Megaphone className="size-4" />} onClick={sendPush}>
            Invia notifica
          </Button>
        </Card>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Modifica news' : 'Nuova news'} footer={
        <div className="flex gap-2">
          {edit?.id && (
            <Button variant="danger" aria-label="Elimina" onClick={async () => { if (!confirm('Eliminare questa news?')) return; const { error } = await supabase.from('announcements').delete().eq('id', edit.id!); if (error) return toast.error(errMsg(error)); setEdit(null); reload() }}>
              <Trash2 className="size-4" />
            </Button>
          )}
          <Button block size="lg" onClick={saveNews}>Pubblica</Button>
        </div>
      }>
        {edit && (
          <div className="space-y-3">
            <Field label="Titolo">
              <Input value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Categoria">
                <Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  {['News', 'Evento', 'Chiusura', 'Promo', 'Corsi'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Visibile a">
                <Select value={edit.audience} onChange={(e) => setEdit({ ...edit, audience: e.target.value as Announcement['audience'] })}>
                  <option value="all">Tutti (anche sito)</option>
                  <option value="clients">Solo iscritti</option>
                  <option value="staff">Solo staff</option>
                </Select>
              </Field>
            </div>
            <Field label="Testo">
              <Textarea className="min-h-40" value={edit.body ?? ''} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
            </Field>
            <Field label="Visibile fino al" hint="Facoltativo: dopo questa data l'annuncio sparisce dalla bacheca dei clienti">
              <Input
                type="date"
                min={isoDate()}
                value={edit.expires_at ? isoDate(new Date(edit.expires_at)) : ''}
                onChange={(e) => setEdit({ ...edit, expires_at: e.target.value ? new Date(`${e.target.value}T23:59:59`).toISOString() : null })}
              />
            </Field>
            <Toggle label="Avviso urgente" desc="In rosso in cima alla home dei clienti (chiusure, guasti...)" checked={!!edit.is_urgent} onChange={(v) => setEdit({ ...edit, is_urgent: v })} />
            <Toggle label="In evidenza" checked={!!edit.is_pinned} onChange={(v) => setEdit({ ...edit, is_pinned: v })} />
            {!edit.id && <p className="text-xs text-muted">Alla pubblicazione arriva una notifica a chi può vederlo.</p>}
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ================= STATISTICHE ================= */
interface Stats {
  by_hour: { h: number; n: number }[]
  by_weekday: { d: number; n: number }[]
  top_courses: { title: string; n: number }[]
  revenue_months: { m: string; cents: number }[]
  renewal_rate: number | null
  no_show_rate: number | null
  at_risk_clients: { id: string; first_name: string; last_name: string; phone: string | null; last_checkin: string | null }[]
}
const WD = ['', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']

interface RevenueRow { kind: 'payment' | 'card' | 'sale'; id: string; day: string; user_id: string | null; who: string | null; what: string; method: PaymentMethod | null; cents: number; voided: boolean }
const kindLabel = { payment: 'Abbonamenti e pagamenti', card: 'Tessere ingressi', sale: 'Negozio' }

// Le voci che compongono "Incassato a <mese>" della dashboard: stessa regola nel database (revenue_detail / admin_dashboard)
function RevenueBlock() {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))
  const { data, loading } = useAsync(async () => {
    const { data, error } = await supabase.rpc('revenue_detail', { p_month: isoDate(month) })
    if (error) throw error
    return (data as RevenueRow[]) ?? []
  }, [month.getTime()])
  const live = (data ?? []).filter((r) => !r.voided)
  const total = live.reduce((a, r) => a + r.cents, 0)
  // chi ha pagato: un totale per cliente (le vendite al banco senza cliente insieme)
  const byWho = Object.values(
    live.reduce<Record<string, { key: string; user_id: string | null; who: string; n: number; cents: number }>>((acc, r) => {
      const key = r.user_id ?? (r.kind === 'sale' ? 'banco' : `x-${r.who ?? ''}`)
      const who = r.who || (r.kind === 'sale' ? 'Vendite al banco' : 'Cliente eliminato')
      acc[key] ??= { key, user_id: r.user_id, who, n: 0, cents: 0 }
      acc[key].n++
      acc[key].cents += r.cents
      return acc
    }, {}),
  ).sort((a, b) => b.cents - a.cents)
  const byMethod = Object.entries(
    live.reduce<Record<string, number>>((acc, r) => {
      const k = r.method ? methodLabel[r.method] : 'Tessere (metodo non indicato)'
      acc[k] = (acc[k] ?? 0) + r.cents
      return acc
    }, {}),
  ).sort((a, b) => b[1] - a[1])
  const isNow = month.getMonth() === new Date().getMonth() && month.getFullYear() === new Date().getFullYear()
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  return (
    <section id="incassi" className="mb-6">
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" aria-label="Mese precedente" onClick={() => shift(-1)}>‹</Button>
        <div className="text-center">
          <div className="text-xs text-muted capitalize">Incassato a {fmtDate(month, 'MMMM yyyy')}</div>
          <div className="font-display text-4xl">{loading ? '…' : euro(total)}</div>
        </div>
        <Button size="sm" variant="ghost" aria-label="Mese successivo" disabled={isNow} onClick={() => shift(1)}>›</Button>
      </div>
      <p className="mt-2 text-center text-xs text-muted">
        Somma di: pagamenti segnati come incassati (per data di incasso), tessere segnate "Pagata" con un importo (per data di pagamento) e vendite del negozio. Gli annullati non contano.
      </p>
      {!loading && (
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {(['payment', 'card', 'sale'] as const).map((k) => (
            <div key={k} className="rounded-2xl bg-surface/60 p-2">
              <div className="text-[11px] text-muted">{kindLabel[k]}</div>
              <div className="font-display text-lg">{euro(live.filter((r) => r.kind === k).reduce((a, r) => a + r.cents, 0))}</div>
            </div>
          ))}
        </div>
      )}
      {byWho.length > 0 && (
        <>
          <SectionTitle>Chi ha pagato</SectionTitle>
          <div className="space-y-1.5">
            {byWho.map((w) => {
              const row = (
                <>
                  <span className="min-w-0 flex-1 truncate">{w.who}</span>
                  <span className="text-xs text-muted">{w.n} {w.n === 1 ? 'voce' : 'voci'}</span>
                  <span className="w-20 text-right font-display">{euro(w.cents)}</span>
                </>
              )
              const cls = 'flex items-center gap-3 rounded-xl bg-surface/50 px-3 py-2 text-sm'
              return w.user_id ? (
                <Link key={w.key} to={`/staff/clienti/${w.user_id}`} className={`${cls} hover:bg-white/5`}>
                  {row}
                </Link>
              ) : (
                <div key={w.key} className={cls}>
                  {row}
                </div>
              )
            })}
          </div>
          <SectionTitle>Come è stato pagato</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {byMethod.map(([k, v]) => (
              <span key={k} className="rounded-full bg-surface/60 px-3 py-1.5 text-xs">
                {k} <strong className="ml-1">{euro(v)}</strong>
              </span>
            ))}
          </div>
        </>
      )}
      <details className="mt-4" open>
        <summary className="cursor-pointer text-sm font-semibold text-muted">Tutte le {data?.length ?? 0} voci, giorno per giorno</summary>
        <div className="mt-2 space-y-1.5">
          {(data ?? []).length === 0 && <p className="text-sm text-muted">Nessun incasso in questo mese.</p>}
          {(data ?? []).map((r) => {
            const label = (
              <>
                <span className="w-12 shrink-0 text-xs text-muted">{fmtDate(r.day, 'd/M')}</span>
                <span className={`min-w-0 flex-1 ${r.voided ? 'line-through opacity-60' : ''}`}>
                  <span className="block truncate">{r.who || (r.kind === 'sale' ? 'Banco' : 'Cliente eliminato')}</span>
                  <span className="block truncate text-xs text-muted">
                    {r.what}
                    {r.method ? ` · ${methodLabel[r.method]}` : ''}
                    {r.voided ? ' · annullato' : ''}
                  </span>
                </span>
                <span className={`font-display ${r.voided ? 'text-muted line-through' : ''}`}>{euro(r.cents)}</span>
              </>
            )
            const cls = 'flex items-center gap-3 rounded-xl bg-surface/50 px-3 py-2 text-sm'
            return r.user_id ? (
              <Link key={r.kind + r.id} to={`/staff/clienti/${r.user_id}`} className={`${cls} hover:bg-white/5`}>
                {label}
              </Link>
            ) : (
              <div key={r.kind + r.id} className={cls}>
                {label}
              </div>
            )
          })}
        </div>
      </details>
    </section>
  )
}

export function StatsPage() {
  const { data: s, loading } = useAsync(async () => {
    const { data, error } = await supabase.rpc('admin_stats')
    if (error) throw error
    return data as Stats
  })
  if (loading || !s) return <Loading rows={5} />
  return (
    <div>
      <PageHeader title="Statistiche" back="/staff/altro" kicker="Incassi e affluenza" />
      <RevenueBlock />
      <div className="grid grid-cols-2 gap-3">
        <Stat tone="gold" label="Tasso di rinnovo" value={s.renewal_rate != null ? `${s.renewal_rate}%` : '—'} sub="abbonamenti scaduti negli ultimi 90 gg" />
        <Stat label="No-show" value={s.no_show_rate != null ? `${s.no_show_rate}%` : '—'} sub="prenotati ma assenti" />
      </div>
      <Suspense fallback={<Skeleton className="mt-6 h-60" />}>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <SectionTitle>Fasce orarie più piene</SectionTitle>
            <Card className="p-3">
              <Charts kind="bar" data={s.by_hour.map((x) => ({ x: `${x.h}`, y: x.n }))} />
            </Card>
          </div>
          <div>
            <SectionTitle>Giorni della settimana</SectionTitle>
            <Card className="p-3">
              <Charts kind="bar" color="#2B5BA8" data={s.by_weekday.map((x) => ({ x: WD[x.d], y: x.n }))} />
            </Card>
          </div>
          <div>
            <SectionTitle>Incassi ultimi 6 mesi</SectionTitle>
            <Card className="p-3">
              <Charts kind="area" unit="€" data={s.revenue_months.map((x) => ({ x: fmtDate(`${x.m}-01`, 'MMM'), y: Math.round(x.cents / 100) }))} />
            </Card>
          </div>
          <div>
            <SectionTitle>Corsi più seguiti</SectionTitle>
            <Card className="space-y-2">
              {s.top_courses.length === 0 && <p className="text-sm text-muted">Ancora nessun dato.</p>}
              {s.top_courses.map((c) => {
                const max = Math.max(...s.top_courses.map((x) => x.n))
                return (
                  <div key={c.title}>
                    <div className="flex justify-between text-sm">
                      <span>{c.title}</span>
                      <span className="text-muted">{c.n}</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
                      <m.div className="h-full rounded-full bg-gold" initial={{ width: 0 }} animate={{ width: `${(c.n / max) * 100}%` }} />
                    </div>
                  </div>
                )
              })}
            </Card>
          </div>
        </div>
      </Suspense>
      <SectionTitle>Clienti a rischio abbandono</SectionTitle>
      <p className="-mt-2 mb-3 text-xs text-muted">Abbonamento attivo ma nessun ingresso recente. Una telefonata può fare la differenza.</p>
      <div className="space-y-2">
        {s.at_risk_clients.length === 0 && <p className="card p-4 text-sm text-muted">Nessuno</p>}
        {s.at_risk_clients.map((c) => (
          <div key={c.id} className="card flex items-center gap-3 p-3">
            <Link to={`/staff/clienti/${c.id}`} className="flex-1">
              <div className="font-semibold">
                {c.first_name} {c.last_name}
              </div>
              <div className="text-xs text-muted">{c.last_checkin ? `Ultimo ingresso ${fmtRelative(c.last_checkin)}` : 'Mai entrato'}</div>
            </Link>
            {c.phone && (
              <a href={`tel:${c.phone}`} className="grid size-10 place-items-center rounded-xl bg-gold text-ink" aria-label="Chiama">
                <Phone className="size-4" />
              </a>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ================= LEAD ================= */
const leadLabel: Record<Lead['status'], string> = { new: 'Nuovo', contacted: 'Contattato', trial: 'Prova fissata', converted: 'Iscritto', lost: 'Perso' }
export function LeadsPage() {
  const [edit, setEdit] = useState<Partial<Lead> | null>(null)
  const { data, loading, reload } = useAsync(async () => {
    const { data } = await supabase.from('leads').select('*').order('created_at', { ascending: false })
    return (data as Lead[]) ?? []
  })
  async function save() {
    if (!edit?.full_name) return toast.error('Nome obbligatorio')
    const row = { full_name: edit.full_name, phone: edit.phone || null, email: edit.email || null, source: edit.source || 'Reception', status: edit.status ?? 'new', trial_date: edit.trial_date || null, notes: edit.notes || null }
    const { error } = edit.id ? await supabase.from('leads').update(row).eq('id', edit.id) : await supabase.from('leads').insert({ ...row, status: 'new' })
    if (error) return toast.error(errMsg(error))
    setEdit(null)
    reload()
  }
  const tone = (s: Lead['status']) => (s === 'new' ? 'gold' : s === 'converted' ? 'green' : s === 'lost' ? 'red' : 'blue')
  return (
    <div>
      <PageHeader title="Lead" back="/staff/altro" kicker="Prove gratuite e richieste info" right={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ status: 'new' })}>Nuovo</Button>} />
      {loading ? (
        <Loading />
      ) : !data?.length ? (
        <Empty icon={<UserPlus className="size-7" />} title="Nessun lead" text="Le richieste di prova dal sito e i pass ospite arrivano qui." />
      ) : (
        <div className="space-y-2">
          {data.map((l) => (
            <button key={l.id} onClick={() => setEdit(l)} className="card flex w-full items-center gap-3 p-3 text-left">
              <div className="flex-1">
                <div className="font-semibold">{l.full_name}</div>
                <div className="text-xs text-muted">
                  {l.source} · {fmtRelative(l.created_at)} {l.trial_date && `· prova ${fmtDate(l.trial_date, 'd/M')}`}
                </div>
              </div>
              <Badge tone={tone(l.status)}>{leadLabel[l.status]}</Badge>
            </button>
          ))}
        </div>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Lead' : 'Nuovo lead'} footer={<Button block size="lg" onClick={save}>Salva</Button>}>
        {edit && (
          <div className="space-y-3">
            <Field label="Nome">
              <Input value={edit.full_name ?? ''} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Telefono">
                <Input value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
              </Field>
              <Field label="Email">
                <Input value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />
              </Field>
              <Field label="Stato">
                <Select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as Lead['status'] })}>
                  {Object.entries(leadLabel).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Data prova">
                <Input type="date" value={edit.trial_date ?? ''} onChange={(e) => setEdit({ ...edit, trial_date: e.target.value })} />
              </Field>
            </div>
            <Field label="Note">
              <Textarea value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
            </Field>
            {edit.phone && (
              <div className="flex gap-2">
                <a className="flex-1" href={`tel:${edit.phone}`}>
                  <Button block variant="ghost" icon={<Phone className="size-4" />}>Chiama</Button>
                </a>
                <a className="flex-1" href={`https://wa.me/${edit.phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">
                  <Button block variant="ghost" icon={<MessageCircle className="size-4" />}>WhatsApp</Button>
                </a>
              </div>
            )}
            {edit.id && (
              <Button variant="danger" block onClick={async () => { if (!confirm(`Eliminare il contatto ${edit.full_name ?? ''}?`)) return; const { error } = await supabase.from('leads').delete().eq('id', edit.id!); if (error) return toast.error(errMsg(error)); setEdit(null); reload() }}>
                Elimina lead
              </Button>
            )}
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ================= LISTINO ================= */
export function PricingPage() {
  const [tab, setTab] = useState<'piani' | 'codici'>('piani')
  const [edit, setEdit] = useState<Partial<Plan> & { featuresText?: string } | null>(null)
  const { data, reload } = useAsync(async () => {
    const { data } = await supabase.from('plans').select('*').order('sort')
    return (data as Plan[]) ?? []
  })
  const { data: codes, reload: reloadCodes } = useAsync(async () => {
    const { data } = await supabase.from('discount_codes').select('*').order('created_at', { ascending: false })
    return (data as { id: string; code: string; description: string | null; percent: number | null; amount_cents: number | null; valid_until: string | null; is_active: boolean }[]) ?? []
  })
  const [code, setCode] = useState({ code: '', percent: '10', valid_until: '', description: '' })

  async function save() {
    if (!edit?.name) return toast.error('Nome obbligatorio')
    const row = {
      name: edit.name,
      description: edit.description ?? null,
      kind: edit.kind ?? 'time',
      duration_days: edit.kind === 'entries' ? edit.duration_days ?? null : edit.duration_days ?? 30,
      entries: edit.kind === 'entries' ? edit.entries ?? 10 : null,
      price_cents: edit.price_cents ?? 0,
      highlight: !!edit.highlight,
      features: (edit.featuresText ?? edit.features?.join('\n') ?? '').split('\n').map((s) => s.trim()).filter(Boolean),
      is_active: edit.is_active ?? true,
      sort: edit.sort ?? (data?.length ?? 0),
    }
    const { error } = edit.id ? await supabase.from('plans').update(row).eq('id', edit.id) : await supabase.from('plans').insert(row)
    if (error) return toast.error(errMsg(error))
    toast.success('Listino aggiornato')
    setEdit(null)
    reload()
  }
  // piano eliminato: gli abbonamenti già venduti restano col loro nome e prezzo (plan_name), perdono solo il collegamento
  async function removePlan() {
    if (!edit?.id || !confirm(`Eliminare il piano "${edit.name}" dal listino? Gli abbonamenti già fatti restano. Se vuoi solo nasconderlo, togli "Attivo".`)) return
    const { error } = await supabase.from('plans').delete().eq('id', edit.id)
    if (error) return toast.error(errMsg(error))
    toast.success('Piano eliminato')
    setEdit(null)
    reload()
  }
  async function removeCode(c: { id: string; code: string }) {
    if (!confirm(`Eliminare il codice ${c.code}? Gli abbonamenti che l'hanno usato restano com'erano.`)) return
    const { error } = await supabase.from('discount_codes').delete().eq('id', c.id)
    if (error) return toast.error(errMsg(error))
    reloadCodes()
  }
  async function addCode() {
    if (!code.code) return
    const { error } = await supabase.from('discount_codes').insert({ code: code.code.toUpperCase(), percent: Number(code.percent), valid_until: code.valid_until || null, description: code.description || null })
    if (error) return toast.error(errMsg(error))
    setCode({ code: '', percent: '10', valid_until: '', description: '' })
    reloadCodes()
  }

  return (
    <div>
      <PageHeader title="Listino" back="/staff/altro" />
      <Segmented value={tab} onChange={setTab} options={[{ value: 'piani', label: 'Abbonamenti' }, { value: 'codici', label: 'Codici sconto' }]} className="mb-5" />
      {tab === 'piani' ? (
        <>
          <Button block icon={<Plus className="size-4" />} onClick={() => setEdit({ kind: 'time', duration_days: 30, is_active: true })}>
            Nuovo piano
          </Button>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {(data ?? []).map((p) => (
              <button key={p.id} onClick={() => setEdit(p)} className={`card p-4 text-left ${!p.is_active ? 'opacity-50' : ''} ${p.highlight ? 'border-gold/60' : ''}`}>
                <div className="flex items-center justify-between">
                  <div className="font-semibold">{p.name}</div>
                  <div className="font-display text-2xl text-gold">{euro(p.price_cents)}</div>
                </div>
                <div className="text-xs text-muted">{p.kind === 'entries' ? `${p.entries} ingressi` : `${p.duration_days} giorni`}</div>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <Card className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Codice">
                <Input value={code.code} onChange={(e) => setCode({ ...code, code: e.target.value.toUpperCase() })} />
              </Field>
              <Field label="Sconto %">
                <Input inputMode="numeric" value={code.percent} onChange={(e) => setCode({ ...code, percent: e.target.value })} />
              </Field>
              <Field label="Valido fino al">
                <Input type="date" value={code.valid_until} onChange={(e) => setCode({ ...code, valid_until: e.target.value })} />
              </Field>
              <Field label="Descrizione">
                <Input value={code.description} onChange={(e) => setCode({ ...code, description: e.target.value })} />
              </Field>
            </div>
            <Button block onClick={addCode}>Crea codice</Button>
          </Card>
          <div className="mt-4 space-y-2">
            {(codes ?? []).map((c) => (
              <div key={c.id} className="card flex items-center gap-3 p-3">
                <span className="rounded-lg bg-gold px-2 py-1 font-varsity text-sm text-ink">{c.code}</span>
                <span className="flex-1 text-sm">
                  -{c.percent}% {c.valid_until && <span className="text-muted">· fino al {fmtDate(c.valid_until, 'd/M/yy')}</span>}
                </span>
                <Toggle label="" checked={c.is_active} onChange={async (v) => { await supabase.from('discount_codes').update({ is_active: v }).eq('id', c.id); reloadCodes() }} />
                <button type="button" aria-label={`Elimina codice ${c.code}`} onClick={() => removeCode(c)} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-danger">
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Modifica piano' : 'Nuovo piano'} footer={<SaveDelete onSave={save} onDelete={edit?.id ? removePlan : undefined} label="Elimina piano" />}>
        {edit && (
          <div className="space-y-3">
            <Field label="Nome">
              <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label="Descrizione breve">
              <Input value={edit.description ?? ''} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </Field>
            <Segmented value={edit.kind ?? 'time'} onChange={(v) => setEdit({ ...edit, kind: v })} options={[{ value: 'time', label: 'A tempo' }, { value: 'entries', label: 'Pacchetto ingressi' }]} />
            <div className="grid grid-cols-2 gap-3">
              <Field label="Prezzo €">
                <Input inputMode="decimal" value={edit.price_cents != null ? edit.price_cents / 100 : ''} onChange={(e) => setEdit({ ...edit, price_cents: Math.round(Number(e.target.value.replace(',', '.')) * 100) })} />
              </Field>
              {edit.kind === 'entries' ? (
                <Field label="Ingressi">
                  <Input inputMode="numeric" value={edit.entries ?? ''} onChange={(e) => setEdit({ ...edit, entries: Number(e.target.value) })} />
                </Field>
              ) : null}
              <Field label={edit.kind === 'entries' ? 'Validità giorni' : 'Durata giorni'}>
                <Input inputMode="numeric" value={edit.duration_days ?? ''} onChange={(e) => setEdit({ ...edit, duration_days: Number(e.target.value) || null })} />
              </Field>
            </div>
            <Field label="Vantaggi (uno per riga)">
              <Textarea value={edit.featuresText ?? edit.features?.join('\n') ?? ''} onChange={(e) => setEdit({ ...edit, featuresText: e.target.value })} />
            </Field>
            <Toggle label="In evidenza sul sito" checked={!!edit.highlight} onChange={(v) => setEdit({ ...edit, highlight: v })} />
            <Toggle label="Attivo" checked={edit.is_active ?? true} onChange={(v) => setEdit({ ...edit, is_active: v })} />
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ================= SHOP ================= */
export function ShopPage() {
  const { profile, isAdmin } = useAuth()
  const [edit, setEdit] = useState<Partial<Product> | null>(null)
  const [sell, setSell] = useState<Product | null>(null)
  const [qty, setQty] = useState(1)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const { data, reload } = useAsync(async () => {
    const { data } = await supabase.from('products').select('*').order('category').order('name')
    return (data as Product[]) ?? []
  })
  const { data: sales, reload: reloadSales } = useAsync(async () => {
    const { data } = await supabase.from('sales').select('*').order('created_at', { ascending: false }).limit(20)
    return (data as { id: string; product_id: string | null; product_name: string; quantity: number; total_cents: number; created_at: string; voided_at: string | null }[]) ?? []
  })
  async function removeProduct() {
    if (!edit?.id || !confirm(`Eliminare "${edit.name}"? Le vendite già fatte restano negli incassi. Se vuoi solo toglierlo dalla vendita, spegni "In vendita".`)) return
    const { error } = await supabase.from('products').delete().eq('id', edit.id)
    if (error) return toast.error(errMsg(error))
    setEdit(null)
    reload()
  }
  // vendita sbagliata: non si cancella (contabilità), si annulla e i pezzi tornano in magazzino
  async function voidSale(x: { id: string; product_id: string | null; product_name: string; quantity: number; total_cents: number }) {
    if (!confirm(`Annullare la vendita di ${x.quantity}× ${x.product_name} (${euro(x.total_cents)})? Resta nello storico barrata, non conta negli incassi e i pezzi tornano in magazzino.`)) return
    const { error } = await supabase.from('sales').update({ voided_at: new Date().toISOString() }).eq('id', x.id)
    if (error) return toast.error(errMsg(error))
    const p = data?.find((y) => y.id === x.product_id)
    if (p) await supabase.from('products').update({ stock: p.stock + x.quantity }).eq('id', p.id)
    toast.success('Vendita annullata')
    reload()
    reloadSales()
  }
  // solo il gestore: vendita inserita per sbaglio, sparisce del tutto (copia nel registro attività)
  async function deleteSale(x: { id: string; product_id: string | null; product_name: string; quantity: number; total_cents: number; voided_at: string | null }) {
    if (!confirm(`Eliminare del tutto la vendita di ${x.quantity}× ${x.product_name}? Usalo solo se è stata inserita per sbaglio.${x.voided_at ? '' : ' I pezzi tornano in magazzino.'}`)) return
    const { error, count } = await supabase.from('sales').delete({ count: 'exact' }).eq('id', x.id)
    if (error) return toast.error(errMsg(error))
    if (!count) return toast.error('Solo il gestore può eliminare una vendita')
    const p = data?.find((y) => y.id === x.product_id)
    if (p && !x.voided_at) await supabase.from('products').update({ stock: p.stock + x.quantity }).eq('id', p.id)
    reload()
    reloadSales()
  }
  async function save() {
    if (!edit?.name) return
    const row = { name: edit.name, category: edit.category ?? 'Integratori', price_cents: edit.price_cents ?? 0, stock: edit.stock ?? 0, is_active: edit.is_active ?? true }
    const { error } = edit.id ? await supabase.from('products').update(row).eq('id', edit.id) : await supabase.from('products').insert(row)
    if (error) return toast.error(errMsg(error))
    setEdit(null)
    reload()
  }
  async function doSell() {
    if (!sell) return
    const { error } = await supabase.from('sales').insert({ product_id: sell.id, product_name: sell.name, quantity: qty, total_cents: sell.price_cents * qty, method, created_by: profile!.id })
    if (error) return toast.error(errMsg(error))
    await supabase.from('products').update({ stock: Math.max(0, sell.stock - qty) }).eq('id', sell.id)
    toast.success(`Venduto: ${euro(sell.price_cents * qty)}`)
    setSell(null)
    setQty(1)
    reload()
    reloadSales()
  }
  return (
    <div>
      <PageHeader title="Shop" back="/staff/altro" kicker="Inventario e vendite al banco" right={<Button size="sm" icon={<Plus className="size-4" />} onClick={() => setEdit({ category: 'Integratori' })}>Prodotto</Button>} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(data ?? []).map((p) => (
          <div key={p.id} className="card p-3">
            <div className="flex items-start justify-between">
              <Package className="size-5 text-gold" />
              <Badge tone={p.stock <= 3 ? 'red' : 'gray'}>{p.stock} pz</Badge>
            </div>
            <button onClick={() => setEdit(p)} className="mt-2 block text-left">
              <div className="line-clamp-1 text-sm font-semibold">{p.name}</div>
              <div className="text-xs text-muted">{p.category}</div>
            </button>
            <div className="mt-2 flex items-center justify-between">
              <span className="font-display text-xl">{euro(p.price_cents)}</span>
              <Button size="sm" disabled={p.stock <= 0} onClick={() => setSell(p)}>
                Vendi
              </Button>
            </div>
          </div>
        ))}
      </div>
      <SectionTitle>Ultime vendite</SectionTitle>
      <div className="space-y-1.5">
        {(sales ?? []).map((s) => (
          <div key={s.id} className={`flex items-center justify-between gap-2 rounded-xl bg-surface/50 px-3 py-2 text-sm ${s.voided_at ? 'opacity-60' : ''}`}>
            <span className={s.voided_at ? 'line-through' : ''}>
              {s.quantity}× {s.product_name}
            </span>
            <span className="flex items-center gap-2 text-muted">
              {s.voided_at ? 'annullata' : `${euro(s.total_cents)} · ${fmtRelative(s.created_at)}`}
              {!s.voided_at && (
                <button type="button" aria-label={`Annulla vendita ${s.product_name}`} title="Annulla vendita (rimborso)" onClick={() => voidSale(s)} className="grid size-7 place-items-center rounded-lg hover:bg-white/5 hover:text-danger">
                  <Undo2 className="size-3.5" />
                </button>
              )}
              {isAdmin && (
                <button type="button" aria-label={`Elimina vendita ${s.product_name}`} title="Elimina (inserita per sbaglio)" onClick={() => deleteSale(s)} className="grid size-7 place-items-center rounded-lg hover:bg-white/5 hover:text-danger">
                  <Trash2 className="size-3.5" />
                </button>
              )}
            </span>
          </div>
        ))}
      </div>
      <Sheet open={!!sell} onClose={() => setSell(null)} title={`Vendi ${sell?.name ?? ''}`} footer={<Button block size="lg" onClick={doSell}>Incassa {euro((sell?.price_cents ?? 0) * qty)}</Button>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantità">
            <Input inputMode="numeric" value={qty} onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))} />
          </Field>
          <Field label="Metodo">
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {Object.entries(methodLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Modifica prodotto' : 'Nuovo prodotto'} footer={<SaveDelete onSave={save} onDelete={edit?.id ? removeProduct : undefined} label="Elimina prodotto" />}>
        {edit && (
          <div className="space-y-3">
            <Field label="Nome">
              <Input value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Categoria">
                <Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                  {['Integratori', 'Bevande', 'Snack', 'Merchandising', 'Accessori'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Prezzo €">
                <Input inputMode="decimal" value={edit.price_cents != null ? edit.price_cents / 100 : ''} onChange={(e) => setEdit({ ...edit, price_cents: Math.round(Number(e.target.value.replace(',', '.')) * 100) })} />
              </Field>
              <Field label="Scorta">
                <Input inputMode="numeric" value={edit.stock ?? 0} onChange={(e) => setEdit({ ...edit, stock: Number(e.target.value) || 0 })} />
              </Field>
            </div>
            <Toggle label="In vendita" checked={edit.is_active ?? true} onChange={(v) => setEdit({ ...edit, is_active: v })} />
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ================= EXPORT ================= */
export function ExportPage() {
  const [from, setFrom] = useState(isoDate(new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
  const [to, setTo] = useState(isoDate())
  const [busy, setBusy] = useState('')
  // giorni e ore in ora italiana (il database salva in UTC: senza conversione un ingresso alle 12:20 risultava alle 11:20)
  const start = () => new Date(`${from}T00:00:00`).toISOString()
  const end = () => new Date(`${to}T23:59:59.999`).toISOString()
  const day = (t: string) => format(new Date(t), 'yyyy-MM-dd')
  async function payments() {
    setBusy('p')
    const { data } = await supabase.from('payments').select('*, profiles!payments_user_id_fkey(first_name, last_name, email)').eq('status', 'paid').gte('paid_at', start()).lte('paid_at', end()).order('paid_at')
    setBusy('')
    const rows = ((data as unknown as { receipt_number: number; paid_at: string; description: string; amount_cents: number; method: string; customer_name: string | null; voided_at: string | null; void_reason: string | null; profiles: { first_name: string; last_name: string; email: string } | null }[]) ?? []).map((p) => ({
      Ricevuta: p.receipt_number,
      Data: day(p.paid_at),
      Cliente: p.profiles ? `${p.profiles.first_name} ${p.profiles.last_name}` : `${p.customer_name ?? 'Cliente'} (account eliminato)`,
      Email: p.profiles?.email,
      Descrizione: p.description,
      Importo: (p.amount_cents / 100).toFixed(2).replace('.', ','),
      Metodo: methodLabel[p.method],
      Annullato: p.voided_at ? `sì, ${day(p.voided_at)}${p.void_reason ? `: ${p.void_reason}` : ''}` : '',
    }))
    if (!rows.length) return toast.info('Nessun pagamento nel periodo')
    downloadCsv(`incassi-${from}_${to}.csv`, rows)
  }
  async function sales() {
    setBusy('s')
    const { data } = await supabase.from('sales').select('*').gte('created_at', start()).lte('created_at', end()).order('created_at')
    setBusy('')
    const rows = ((data as { created_at: string; product_name: string; quantity: number; total_cents: number; method: string; voided_at: string | null }[]) ?? []).map((s) => ({ Data: day(s.created_at), Prodotto: s.product_name, Quantità: s.quantity, Totale: (s.total_cents / 100).toFixed(2).replace('.', ','), Metodo: methodLabel[s.method], Annullata: s.voided_at ? `sì, ${day(s.voided_at)}` : '' }))
    if (!rows.length) return toast.info('Nessuna vendita nel periodo')
    downloadCsv(`vendite-${from}_${to}.csv`, rows)
  }
  async function checkins() {
    setBusy('c')
    const { data } = await supabase.from('checkins').select('checked_at, allowed, reason, profiles!checkins_user_id_fkey(first_name, last_name)').gte('checked_at', start()).lte('checked_at', end()).order('checked_at')
    setBusy('')
    const rows = ((data as unknown as { checked_at: string; allowed: boolean; reason: string | null; profiles: { first_name: string; last_name: string } }[]) ?? []).map((c) => ({ Data: format(new Date(c.checked_at), 'yyyy-MM-dd HH:mm'), Cliente: `${c.profiles?.first_name} ${c.profiles?.last_name}`, Esito: c.allowed ? 'OK' : c.reason }))
    if (!rows.length) return toast.info('Nessun ingresso nel periodo')
    downloadCsv(`ingressi-${from}_${to}.csv`, rows)
  }
  return (
    <div>
      <PageHeader title="Export" back="/staff/altro" kicker="CSV apribili con Excel" />
      <Card className="grid grid-cols-2 gap-3">
        <Field label="Dal">
          <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="Al">
          <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </Card>
      <div className="mt-4 grid gap-3">
        <Button size="lg" loading={busy === 'p'} icon={<Download className="size-5" />} onClick={payments}>
          Incassi abbonamenti
        </Button>
        <Button size="lg" variant="navy" loading={busy === 's'} icon={<Download className="size-5" />} onClick={sales}>
          Vendite prodotti
        </Button>
        <Button size="lg" variant="ghost" loading={busy === 'c'} icon={<Download className="size-5" />} onClick={checkins}>
          Registro ingressi
        </Button>
      </div>
      <p className="mt-4 text-xs text-muted">L'elenco clienti si esporta dalla pagina Clienti. Le ricevute dell'app non sono documenti fiscali.</p>
    </div>
  )
}

/* ================= IMPOSTAZIONI ================= */
export function SettingsPage() {
  const { settings, refreshSettings } = useAuth()
  const [f, setF] = useState<GymSettings | null>(settings)
  const [busy, setBusy] = useState(false)
  useEffect(() => setF(settings), [settings])
  if (!f) return <Loading />
  async function save() {
    setBusy(true)
    const { id: _id, ...rest } = f!
    const { error } = await supabase.from('gym_settings').update({ ...rest, updated_at: new Date().toISOString() }).eq('id', 1)
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    await refreshSettings()
    toast.success('Impostazioni salvate')
  }
  const set = <K extends keyof GymSettings>(k: K, v: GymSettings[K]) => setF({ ...f, [k]: v })
  return (
    <div>
      <PageHeader title="Impostazioni" back="/staff/altro" />
      <Card className="space-y-3">
        <div className="label text-gold">Palestra</div>
        <Field label="Nome">
          <Input value={f.name} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Slogan">
          <Input value={f.tagline ?? ''} onChange={(e) => set('tagline', e.target.value)} />
        </Field>
        <Field label="Indirizzo">
          <Input value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Telefono">
            <Input value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} />
          </Field>
          <Field label="WhatsApp">
            <Input value={f.whatsapp ?? ''} onChange={(e) => set('whatsapp', e.target.value)} />
          </Field>
          <Field label="Email">
            <Input value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} />
          </Field>
          <Field label="Instagram">
            <Input value={f.instagram ?? ''} onChange={(e) => set('instagram', e.target.value)} />
          </Field>
        </div>
      </Card>
      <Card className="mt-4 space-y-2">
        <div className="label text-gold">Orari di apertura</div>
        {f.opening_hours.map((h, i) => (
          <div key={h.day} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <span className="col-span-3 text-sm sm:col-span-1">{h.label}</span>
            <Input type="time" value={h.open ?? ''} onChange={(e) => set('opening_hours', f.opening_hours.map((x, j) => (j === i ? { ...x, open: e.target.value || null } : x)))} className="min-w-0 !px-2 !py-2" />
            <Input type="time" value={h.close ?? ''} onChange={(e) => set('opening_hours', f.opening_hours.map((x, j) => (j === i ? { ...x, close: e.target.value || null } : x)))} className="min-w-0 !px-2 !py-2" />
            <button className="text-xs text-muted" onClick={() => set('opening_hours', f.opening_hours.map((x, j) => (j === i ? { ...x, open: null, close: null } : x)))}>
              Chiuso
            </button>
          </div>
        ))}
      </Card>
      <Card className="mt-4 space-y-3">
        <div className="label text-gold">Regole</div>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Disdetta (ore)">
            <Input inputMode="numeric" value={f.cancel_hours} onChange={(e) => set('cancel_hours', Number(e.target.value) || 0)} />
          </Field>
          <Field label="Capienza sala">
            <Input inputMode="numeric" value={f.max_capacity} onChange={(e) => set('max_capacity', Number(e.target.value) || 1)} />
          </Field>
          <Field label="Assente dopo gg">
            <Input inputMode="numeric" value={f.inactivity_days} onChange={(e) => set('inactivity_days', Math.min(90, Number(e.target.value) || 10))} />
          </Field>
        </div>
        {f.plan_change_weeks != null && (
          <Field label="Avviso cambio scheda dopo (settimane)" hint="Al trainer arriva l'avviso dopo queste settimane, al cliente 2 settimane dopo">
            <Input inputMode="numeric" value={f.plan_change_weeks} onChange={(e) => set('plan_change_weeks', Math.max(2, Math.min(26, Number(e.target.value) || 6)))} />
          </Field>
        )}
        <p className="text-xs text-muted">Chi non viene da più giorni di quelli indicati riceve un messaggio &quot;Ci manchi&quot; e il suo trainer (o l'admin) un avviso per richiamarlo.</p>
        <Toggle label="Blocca ingresso senza certificato valido" desc="Il check-in viene rifiutato se il certificato manca o è scaduto" checked={f.block_without_certificate} onChange={(v) => set('block_without_certificate', v)} />
      </Card>
      <Card className="mt-4 space-y-3">
        <div className="label text-gold">Iscrizioni</div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Età minima" hint="Sotto non si approva">
            <Input inputMode="numeric" value={f.min_age} onChange={(e) => set('min_age', Math.max(0, Math.min(99, Number(e.target.value) || 0)))} />
          </Field>
          <Field label="Maggiore età" hint="Sotto serve il genitore">
            <Input inputMode="numeric" value={f.adult_age} onChange={(e) => set('adult_age', Math.max(14, Math.min(25, Number(e.target.value) || 18)))} />
          </Field>
        </div>
        <Toggle label="Foto obbligatoria per approvare" desc="La reception scatta la foto prima dell'approvazione: serve per riconoscere chi entra" checked={f.require_photo_for_approval} onChange={(v) => set('require_photo_for_approval', v)} />
        <Field label="Versione informativa privacy" hint="Alzala di 1 quando cambia il testo dell'informativa: i clienti dovranno riaccettarla al prossimo accesso.">
          <Input inputMode="numeric" value={f.privacy_version} onChange={(e) => set('privacy_version', Math.max(1, Math.min(999999, Number(e.target.value) || 1)))} />
        </Field>
        <Field label={`Regolamento (versione ${f.rules_version})`} hint="Una regola per riga. Se lo modifichi, i clienti dovranno riaccettarlo al prossimo accesso.">
          <Textarea rows={12} maxLength={20000} value={f.rules_text} onChange={(e) => set('rules_text', e.target.value)} />
        </Field>
      </Card>
      <Button block size="lg" className="mt-5" loading={busy} onClick={save}>
        Salva impostazioni
      </Button>
      <p className="mt-4 text-center text-xs text-muted">Per nominare trainer, reception o altri admin apri la scheda della persona in Clienti e cambia il ruolo.</p>
    </div>
  )
}

/* ================= REGISTRO ================= */
const actionLabel: Record<string, string> = { insert: 'ha creato', update: 'ha modificato', delete: 'ha eliminato' }
const tableLabel: Record<string, string> = { memberships: 'un abbonamento', payments: 'un pagamento', plans: 'un piano', medical_certificates: 'un certificato', sales: 'una vendita', gym_settings: 'le impostazioni', profiles: 'un profilo' }
export function AuditPage() {
  const { data, loading } = useAsync(async () => {
    const [a, s] = await Promise.all([supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(150), supabase.rpc('get_staff')])
    const names = new Map(((s.data as { id: string; first_name: string }[]) ?? []).map((x) => [x.id, x.first_name]))
    return ((a.data as { id: number; actor_id: string | null; action: string; table_name: string; created_at: string }[]) ?? []).map((x) => ({ ...x, who: x.actor_id ? names.get(x.actor_id) ?? 'Staff' : 'Sistema' }))
  })
  return (
    <div>
      <PageHeader title="Registro" back="/staff/altro" kicker="Chi ha modificato cosa" />
      {loading ? (
        <Loading />
      ) : (
        <div className="space-y-1.5">
          {(data ?? []).map((a) => (
            <div key={a.id} className="flex items-center gap-3 rounded-xl bg-surface/50 px-3 py-2.5 text-sm">
              <History className="size-4 shrink-0 text-muted" />
              <span className="flex-1">
                <b>{a.who}</b> {actionLabel[a.action] ?? a.action} {tableLabel[a.table_name] ?? a.table_name}
              </span>
              <span className="text-xs text-muted">{fmtRelative(a.created_at)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
