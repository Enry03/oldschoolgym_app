import { m } from 'motion/react'
import { Download, FileCheck2, Mail, MessageCircle, Phone, Plus, Search, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Avatar, Badge, Button, Chips, Empty, Field, Input, Loading, PageHeader, Select, Sheet, Textarea, Toggle } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { cardCount, daysUntil, downloadCsv, euro, fmtDate, fmtRelative, fullName, isoDate, roleLabel } from '../../lib/format'
import { findMatches } from '../../lib/duplicates'
import { useAsync } from '../../lib/hooks'
import { errMsg, SUPABASE_URL, supabase } from '../../lib/supabase'
import type { Certificate, ManualCard, Membership, Profile } from '../../lib/types'

type Filter = 'tutti' | 'attivi' | 'scaduti' | 'scadenza' | 'certificato' | 'staff' | 'attesa'

type CardLite = Pick<ManualCard, 'user_id' | 'title' | 'layout' | 'cells' | 'completed' | 'paid' | 'amount_cents' | 'created_at'>

export interface ClientRow extends Profile {
  membership?: Membership
  cert?: Certificate
  /** tessera ingressi aperta più recente (o l'ultima, se sono tutte concluse) */
  card?: CardLite & { used: number; total: number; open: boolean }
  /** pagamenti ancora da incassare */
  due_cents: number
  last_entry?: string
  /** può entrare: abbonamento attivo o tessera aperta con ingressi liberi */
  active: boolean
}

export function useClients() {
  return useAsync(async () => {
    const since = new Date(Date.now() - 180 * 86400000).toISOString()
    const [p, m, c, k, pay, ck] = await Promise.all([
      supabase.from('profiles').select('*').order('first_name'),
      supabase.from('memberships').select('*').order('end_date', { ascending: false, nullsFirst: true }),
      supabase.from('medical_certificates').select('*').order('expires_on', { ascending: false }),
      supabase.from('manual_cards').select('user_id, title, layout, cells, completed, paid, amount_cents, created_at').order('created_at', { ascending: false }),
      supabase.from('payments').select('user_id, amount_cents').eq('status', 'pending'),
      supabase.from('checkins').select('user_id, checked_at').eq('allowed', true).gte('checked_at', since).order('checked_at', { ascending: false }).limit(5000),
    ])
    const ms = (m.data as Membership[]) ?? []
    const cs = (c.data as Certificate[]) ?? []
    const ks = ((k.data as CardLite[]) ?? []).map((x) => {
      const n = cardCount(x)
      return { ...x, ...n, open: !x.completed && n.used < n.total }
    })
    const due = new Map<string, number>()
    ;((pay.data as { user_id: string; amount_cents: number }[]) ?? []).forEach((x) => due.set(x.user_id, (due.get(x.user_id) ?? 0) + x.amount_cents))
    const last = new Map<string, string>()
    ;((ck.data as { user_id: string; checked_at: string }[]) ?? []).forEach((x) => !last.has(x.user_id) && last.set(x.user_id, x.checked_at))
    return ((p.data as Profile[]) ?? []).map((x) => {
      const membership = ms.find((y) => y.user_id === x.id && y.status === 'active') ?? ms.find((y) => y.user_id === x.id)
      const card = ks.find((y) => y.user_id === x.id && y.open) ?? ks.find((y) => y.user_id === x.id)
      // le tessere non pagate con un prezzo contano anche loro come "da pagare"
      const cardDue = ks.filter((y) => y.user_id === x.id && !y.paid && (y.amount_cents ?? 0) > 0).reduce((a, y) => a + (y.amount_cents ?? 0), 0)
      return {
        ...x,
        membership,
        cert: cs.find((y) => y.user_id === x.id),
        card,
        due_cents: (due.get(x.id) ?? 0) + cardDue,
        last_entry: last.get(x.id),
        active: isActive(membership) || !!card?.open,
      }
    }) as ClientRow[]
  })
}

export const isActive = (m?: Membership) => !!m && m.status === 'active' && (!m.end_date || (daysUntil(m.end_date) ?? 0) >= 0)

export default function Clients() {
  const { isFront, profile } = useAuth()
  const [params] = useSearchParams()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>((params.get('filtro') as Filter) ?? 'tutti')
  const [add, setAdd] = useState(false)
  const { data, loading, reload } = useClients()

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data ?? []).filter((c) => {
      if (filter === 'staff') {
        if (c.role === 'client') return false
      } else if (c.role !== 'client') return false
      // le iscrizioni non approvate stanno solo nel filtro "In attesa"
      if (filter === 'attesa') {
        if (c.approval_status === 'approved') return false
      } else if (c.approval_status !== 'approved') return false
      if (profile?.role === 'trainer' && filter !== 'staff' && c.trainer_id !== profile.id) return false
      if (filter === 'attivi' && !c.active) return false
      if (filter === 'scaduti' && c.active) return false
      if (filter === 'scadenza') {
        const d = daysUntil(c.membership?.end_date)
        if (!isActive(c.membership) || d === null || d > 7) return false
      }
      if (filter === 'certificato') {
        const d = daysUntil(c.cert?.expires_on)
        if (d !== null && d > 30) return false
      }
      if (!s) return true
      return `${c.first_name} ${c.last_name} ${c.email ?? ''} ${c.phone ?? ''}`.toLowerCase().includes(s)
    })
  }, [data, q, filter, profile])

  function exportCsv() {
    downloadCsv(
      `clienti-${isoDate()}.csv`,
      list.map((c) => ({
        Nome: c.first_name,
        Cognome: c.last_name,
        Email: c.email,
        Telefono: c.phone,
        'Data di nascita': c.birth_date,
        App: c.offline ? 'No' : 'Sì',
        Abbonamento: c.membership?.plan_name,
        Scadenza: c.membership?.end_date,
        Tessera: c.card ? `${c.card.used}/${c.card.total}${c.card.paid ? '' : ' da pagare'}` : '',
        'Da pagare €': c.due_cents ? (c.due_cents / 100).toFixed(2).replace('.', ',') : '',
        'Ultimo ingresso': c.last_entry?.slice(0, 10),
        'Certificato fino al': c.cert?.expires_on,
        Marketing: c.consent_marketing ? 'Sì' : 'No',
        Iscritto: c.created_at.slice(0, 10),
      })),
    )
  }

  return (
    <div>
      <PageHeader
        title="Clienti"
        kicker={`${list.length} ${filter === 'staff' ? 'membri dello staff' : 'clienti'}`}
        right={
          <div className="flex gap-2">
            {isFront && (
              <Button size="sm" variant="ghost" aria-label="Esporta CSV" onClick={exportCsv}>
                <Download className="size-4" />
              </Button>
            )}
            <Button size="sm" icon={<UserPlus className="size-4" />} onClick={() => setAdd(true)}>
              Nuovo
            </Button>
          </div>
        }
      />
      <div className="relative mb-3">
        <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input placeholder="Cerca per nome, email o telefono" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
      </div>
      <Chips<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'tutti', label: 'Tutti' },
          { value: 'attivi', label: 'Attivi' },
          { value: 'scadenza', label: 'In scadenza' },
          { value: 'scaduti', label: 'Scaduti' },
          { value: 'certificato', label: 'Certificato' },
          { value: 'staff', label: 'Staff' },
          ...(isFront ? [{ value: 'attesa' as Filter, label: 'In attesa' }] : []),
        ]}
      />
      <div className="mt-4 space-y-2">
        {loading ? (
          <Loading rows={6} />
        ) : list.length === 0 ? (
          <Empty title="Nessun risultato" text="Prova a cambiare filtro o ricerca." />
        ) : (
          list.map((c, i) => {
            const left = daysUntil(c.membership?.end_date)
            const certLeft = daysUntil(c.cert?.expires_on)
            return (
              <m.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.025 } }}>
                <Link to={`/staff/clienti/${c.id}`} className="card flex items-center gap-3 p-3 transition hover:border-gold/40">
                  <Avatar p={c} size={46} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{fullName(c)}</div>
                    {c.role !== 'client' ? (
                      <div className="truncate text-xs text-muted">{roleLabel[c.role]}</div>
                    ) : (
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                        {isActive(c.membership) ? (
                          <span className="text-cream/90">
                            {c.membership!.plan_name}
                            {c.membership!.entries_left != null ? ` · ${c.membership!.entries_left} ingressi` : ''}
                            {c.membership!.end_date ? ` · fino al ${fmtDate(c.membership!.end_date, 'd/M')}` : ''}
                          </span>
                        ) : (
                          !c.card?.open && <span>{c.membership ? `${c.membership.plan_name} scaduto` : 'Nessun abbonamento'}</span>
                        )}
                        {c.card && (c.card.open || !isActive(c.membership)) && (
                          <span className={c.card.open ? 'text-cream/90' : ''}>
                            {c.card.open ? `Tessera ${c.card.used}/${c.card.total}` : 'Tessera finita'}
                            {!c.card.paid && <span className="text-danger"> · da pagare</span>}
                          </span>
                        )}
                        {c.due_cents > 0 && <span className="text-danger">Deve {euro(c.due_cents)}</span>}
                        <span>{c.last_entry ? `Entrato ${fmtRelative(c.last_entry)}` : 'Nessun ingresso recente'}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {c.offline && <Badge tone="gray">Senza app</Badge>}
                    {c.approval_status === 'pending' && <Badge tone="gold">In attesa</Badge>}
                    {c.approval_status === 'rejected' && <Badge tone="red">Rifiutato</Badge>}
                    {c.role === 'client' && c.approval_status === 'approved' &&
                      (isActive(c.membership) && left !== null && left <= 7 ? <Badge tone="gold">{left} gg</Badge> : c.active ? <Badge tone="green">Attivo</Badge> : <Badge tone="red">Scaduto</Badge>)}
                    {c.role === 'client' && (certLeft === null || certLeft < 0) && (
                      <span className="flex items-center gap-1 text-[10px] text-danger">
                        <FileCheck2 className="size-3" /> cert.
                      </span>
                    )}
                  </div>
                </Link>
              </m.div>
            )
          })
        )}
      </div>
      <NewClientSheet open={add} onClose={() => setAdd(false)} onSaved={reload} existing={data ?? []} />
    </div>
  )
}

// Nuovo cliente: di base "senza app" (segnato dallo staff, basta nome e cognome). Con l'invito invece
// riceve subito l'email per scegliere la password e va approvato come chi si iscrive dall'app.
function NewClientSheet({ open, onClose, onSaved, existing }: { open: boolean; onClose: () => void; onSaved: () => void; existing: Profile[] }) {
  const blank = { first_name: '', last_name: '', email: '', phone: '', birth_date: '', notes: '', role: 'client' }
  const [f, setF] = useState(blank)
  const [invite, setInvite] = useState(false)
  const [busy, setBusy] = useState(false)
  const { isAdmin, isFront } = useAuth()
  const nav = useNavigate()
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const email = f.email.trim().toLowerCase()
  // avviso doppioni: qualcuno con lo stesso nome, email, telefono o data di nascita è già tra i clienti
  const dupes = f.first_name.trim() && f.last_name.trim() ? findMatches({ ...f, birth_date: f.birth_date || null }, existing.filter((x) => x.role === 'client')) : []

  async function save() {
    if (!f.first_name.trim() || !f.last_name.trim()) return toast.error('Nome e cognome sono obbligatori')
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast.error('Email non valida')
    if (invite && !email) return toast.error("Per l'invito serve l'email")
    setBusy(true)
    if (invite) {
      const { data } = await supabase.auth.getSession()
      const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-create-user`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${data.session?.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ first_name: f.first_name.trim(), last_name: f.last_name.trim(), email, phone: f.phone.trim(), role: f.role, redirect_to: `${window.location.origin}/nuova-password` }),
      })
      const j = await res.json().catch(() => ({}))
      setBusy(false)
      if (!res.ok) return toast.error(j.error ?? 'Errore nella creazione')
      toast.success("Invito inviato: riceverà un'email per la password. Approvalo dalla dashboard dopo foto, data di nascita e regolamento")
      setF(blank)
      onSaved()
      return onClose()
    }
    const { data, error } = await supabase.rpc('create_offline_client', {
      p_first_name: f.first_name.trim(),
      p_last_name: f.last_name.trim(),
      p_phone: f.phone.trim() || null,
      p_email: email || null,
      p_birth_date: f.birth_date || null,
      p_notes: f.notes.trim() || null,
    })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    toast.success('Cliente aggiunto')
    setF(blank)
    onClose()
    nav(`/staff/clienti/${data}`)
  }

  return (
    <Sheet open={open} onClose={onClose} title="Nuovo cliente" footer={<Button block size="lg" loading={busy} onClick={save}>{invite ? 'Crea e invia invito' : 'Aggiungi cliente'}</Button>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nome">
            <Input value={f.first_name} maxLength={60} onChange={set('first_name')} />
          </Field>
          <Field label="Cognome">
            <Input value={f.last_name} maxLength={60} onChange={set('last_name')} />
          </Field>
        </div>
        {dupes.length > 0 && (
          <div className="rounded-xl bg-gold/10 px-3 py-2 text-xs text-cream/90">
            <p className="font-semibold">Forse c'è già:</p>
            {dupes.map(({ x, why }) => (
              <Link key={x.id} to={`/staff/clienti/${x.id}`} onClick={onClose} className="block underline-offset-2 hover:underline">
                {fullName(x)} ({why.join(', ')}{x.offline ? ', senza app' : x.approval_status === 'pending' ? ', iscrizione da approvare' : ''})
              </Link>
            ))}
          </div>
        )}
        <p className="text-xs text-muted">Il resto è facoltativo.</p>
        <Field label="Email" hint={invite ? 'Riceverà un link per scegliere la password' : "Se poi entra nell'app con questa email, ritrova tutto"}>
          <Input type="email" inputMode="email" autoComplete="off" value={f.email} maxLength={254} onChange={set('email')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Telefono">
            <Input type="tel" value={f.phone} maxLength={30} onChange={set('phone')} />
          </Field>
          {!invite && (
            <Field label="Data di nascita">
              <Input type="date" value={f.birth_date} onChange={set('birth_date')} />
            </Field>
          )}
        </div>
        {!invite && (
          <Field label="Note">
            <Textarea rows={2} maxLength={2000} value={f.notes} onChange={set('notes')} />
          </Field>
        )}
        {isFront && <Toggle checked={invite} onChange={setInvite} label="Invia subito l'invito all'app" desc="Altrimenti resta un cliente senza app: lo inviti quando vuole" />}
        {invite && isAdmin && (
          <Field label="Ruolo">
            <Select value={f.role} onChange={set('role')}>
              <option value="client">Cliente</option>
              <option value="trainer">Personal trainer</option>
              <option value="reception">Reception</option>
              <option value="admin">Amministratore</option>
            </Select>
          </Field>
        )}
      </div>
    </Sheet>
  )
}

export function ContactButtons({ c }: { c: Profile }) {
  return (
    <div className="flex gap-2">
      {c.phone && (
        <a href={`tel:${c.phone}`} className="grid size-10 place-items-center rounded-xl bg-white/5 text-gold" aria-label="Chiama">
          <Phone className="size-4" />
        </a>
      )}
      {c.phone && (
        <a href={`https://wa.me/${c.phone.replace(/\D/g, '').replace(/^3/, '393')}`} target="_blank" rel="noreferrer" className="grid size-10 place-items-center rounded-xl bg-white/5 text-success" aria-label="WhatsApp">
          <MessageCircle className="size-4" />
        </a>
      )}
      {c.email && (
        <a href={`mailto:${c.email}`} className="grid size-10 place-items-center rounded-xl bg-white/5 text-info" aria-label="Email">
          <Mail className="size-4" />
        </a>
      )}
      <Link to={`/staff/messaggi?con=${c.id}`} className="grid size-10 place-items-center rounded-xl bg-gold text-ink" aria-label="Chat in app">
        <Plus className="size-4" />
      </Link>
    </div>
  )
}
