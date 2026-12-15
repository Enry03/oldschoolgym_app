import { m } from 'motion/react'
import { Check, FileCheck2, Link2, Minus, Pencil, Phone, Plus, Search, Trash2, Unlink, UserPlus } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge, Button, Chips, Empty, Field, Input, Loading, PageHeader, SectionTitle, Segmented, Sheet, Textarea, Toggle } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { cardCount, daysUntil, euro, fmtDate, fullName, isoDate } from '../../lib/format'
import { useAsync } from '../../lib/hooks'
import { errMsg, supabase } from '../../lib/supabase'
import type { ManualCard, ManualClient, Profile } from '../../lib/types'

/* ---------- regole condivise ---------- */

const MAX = { rows: 100, cols: 12, cell: 60 }
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v) || min))


function certState(c: Pick<ManualClient, 'cert_ok' | 'cert_expires_on'>): { tone: 'green' | 'gold' | 'red'; label: string } {
  if (!c.cert_ok) return { tone: 'red', label: 'Certificato: no' }
  const d = daysUntil(c.cert_expires_on)
  if (d === null) return { tone: 'green', label: 'Certificato: sì' }
  if (d < 0) return { tone: 'red', label: `Certificato scaduto il ${fmtDate(c.cert_expires_on, 'd/M/yy')}` }
  if (d <= 30) return { tone: 'gold', label: `Certificato scade il ${fmtDate(c.cert_expires_on, 'd/M/yy')}` }
  return { tone: 'green', label: `Certificato fino al ${fmtDate(c.cert_expires_on, 'd/M/yy')}` }
}

const numOrNull = (s: string) => {
  const n = Number(s.replace(',', '.'))
  return s.trim() === '' || !Number.isFinite(n) ? null : n
}

/* ================= ELENCO ================= */

type Filter = 'tutti' | 'da_pagare' | 'certificato'

export default function ManualClients() {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState<Filter>('tutti')
  const [add, setAdd] = useState(false)
  const nav = useNavigate()
  const { data, loading, error } = useAsync(async () => {
    const [c, k] = await Promise.all([
      supabase.from('manual_clients').select('*').order('last_name').order('first_name'),
      supabase.from('manual_cards').select('id, client_id, layout, cells, completed, paid, created_at').order('created_at', { ascending: false }),
    ])
    if (c.error) throw c.error
    const cards = (k.data as ManualCard[]) ?? []
    return ((c.data as ManualClient[]) ?? []).map((x) => {
      const own = cards.filter((y) => y.client_id === x.id)
      return { ...x, card: own.find((y) => !y.completed) ?? own[0], unpaid: own.filter((y) => !y.paid).length }
    })
  })

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data ?? []).filter((c) => {
      if (filter === 'da_pagare' && !c.unpaid) return false
      if (filter === 'certificato' && certState(c).tone === 'green') return false
      return !s || `${c.first_name} ${c.last_name} ${c.phone ?? ''}`.toLowerCase().includes(s)
    })
  }, [data, q, filter])

  return (
    <div>
      <PageHeader
        title="Clienti a mano"
        kicker={`${list.length} clienti`}
        right={
          <Button size="sm" icon={<UserPlus className="size-4" />} onClick={() => setAdd(true)}>
            Nuovo
          </Button>
        }
      />
      <p className="-mt-2 mb-4 text-sm text-muted">Clienti segnati dallo staff, senza account nell'app. Basta nome e cognome.</p>
      <div className="relative mb-3">
        <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input placeholder="Cerca per nome o telefono" value={q} onChange={(e) => setQ(e.target.value)} className="pl-10" />
      </div>
      <Chips<Filter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'tutti', label: 'Tutti' },
          { value: 'da_pagare', label: 'Da pagare' },
          { value: 'certificato', label: 'Certificato' },
        ]}
      />
      <div className="mt-4 space-y-2">
        {loading ? (
          <Loading rows={5} />
        ) : error ? (
          <Empty title="Sezione non ancora attiva" text="Manca l'aggiornamento del database (0020)." />
        ) : list.length === 0 ? (
          <Empty title={data?.length ? 'Nessun risultato' : 'Nessun cliente'} text={data?.length ? 'Prova a cambiare filtro o ricerca.' : 'Aggiungi il primo con "Nuovo".'} />
        ) : (
          list.map((c, i) => {
            const cert = certState(c)
            const n = c.card && cardCount(c.card)
            return (
              <m.div key={c.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.025 } }}>
                <Link to={`/staff/clienti-a-mano/${c.id}`} className="card flex items-center gap-3 p-3 transition hover:border-gold/40">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{fullName(c)}</div>
                    <div className="truncate text-xs text-muted">{n ? `Ingressi ${n.used}/${n.total}${c.card?.completed ? ' · conclusa' : ''}` : 'Nessuna tessera'}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    {c.unpaid > 0 && <Badge tone="red">Da pagare</Badge>}
                    {cert.tone !== 'green' && (
                      <span className={`flex items-center gap-1 text-[10px] ${cert.tone === 'red' ? 'text-danger' : 'text-gold'}`}>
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
      <ClientSheet open={add} onClose={() => setAdd(false)} onSaved={(id) => nav(`/staff/clienti-a-mano/${id}`)} />
    </div>
  )
}

/* ================= MODULO CLIENTE ================= */

function ClientSheet({ open, onClose, onSaved, client }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; client?: ManualClient }) {
  const blank = { first_name: '', last_name: '', phone: '', email: '', birth_date: '', height_cm: '', weight_kg: '', notes: '', cert_ok: false, cert_expires_on: '' }
  const [f, setF] = useState(blank)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setF(
      client
        ? {
            first_name: client.first_name,
            last_name: client.last_name,
            phone: client.phone ?? '',
            email: client.email ?? '',
            birth_date: client.birth_date ?? '',
            height_cm: client.height_cm?.toString() ?? '',
            weight_kg: client.weight_kg?.toString() ?? '',
            notes: client.notes ?? '',
            cert_ok: client.cert_ok,
            cert_expires_on: client.cert_expires_on ?? '',
          }
        : blank,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client])

  async function save() {
    if (!f.first_name.trim() || !f.last_name.trim()) return toast.error('Nome e cognome sono obbligatori')
    const height = numOrNull(f.height_cm)
    const weight = numOrNull(f.weight_kg)
    if (height !== null && (height < 50 || height > 250)) return toast.error('Altezza in centimetri, tra 50 e 250')
    if (weight !== null && (weight < 20 || weight > 300)) return toast.error('Peso in kg, tra 20 e 300')
    const email = f.email.trim().toLowerCase()
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast.error('Email non valida')
    const row = {
      first_name: f.first_name.trim(),
      last_name: f.last_name.trim(),
      phone: f.phone.trim() || null,
      email: email || null,
      birth_date: f.birth_date || null,
      height_cm: height,
      weight_kg: weight,
      notes: f.notes.trim() || null,
      cert_ok: f.cert_ok,
      cert_expires_on: f.cert_ok ? f.cert_expires_on || null : null,
    }
    setBusy(true)
    const res = client
      ? await supabase.from('manual_clients').update(row).eq('id', client.id).select('id').single()
      : await supabase.from('manual_clients').insert(row).select('id').single()
    setBusy(false)
    if (res.error) return toast.error(res.error.code === '23505' ? 'Questa email è già su un altro cliente a mano' : errMsg(res.error))
    toast.success(client ? 'Dati aggiornati' : 'Cliente aggiunto')
    onClose()
    onSaved(res.data.id)
  }

  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  return (
    <Sheet open={open} onClose={onClose} title={client ? 'Modifica cliente' : 'Nuovo cliente a mano'} footer={<Button block size="lg" loading={busy} onClick={save}>Salva</Button>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nome">
            <Input value={f.first_name} maxLength={60} onChange={set('first_name')} autoFocus={!client} />
          </Field>
          <Field label="Cognome">
            <Input value={f.last_name} maxLength={60} onChange={set('last_name')} />
          </Field>
        </div>
        <p className="text-xs text-muted">Il resto è facoltativo.</p>
        <Field label="Email" hint="Se poi si iscrive all'app con questa email, ritrova i suoi dati">
          <Input type="email" inputMode="email" autoComplete="off" value={f.email} maxLength={254} onChange={set('email')} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Telefono">
            <Input type="tel" value={f.phone} maxLength={30} onChange={set('phone')} />
          </Field>
          <Field label="Data di nascita">
            <Input type="date" value={f.birth_date} onChange={set('birth_date')} />
          </Field>
          <Field label="Altezza (cm)">
            <Input inputMode="decimal" value={f.height_cm} onChange={set('height_cm')} />
          </Field>
          <Field label="Peso (kg)">
            <Input inputMode="decimal" value={f.weight_kg} onChange={set('weight_kg')} />
          </Field>
        </div>
        <Toggle checked={f.cert_ok} onChange={(v) => setF({ ...f, cert_ok: v })} label="Certificato medico consegnato" />
        {f.cert_ok && (
          <Field label="Scadenza certificato" hint="Facoltativa">
            <Input type="date" value={f.cert_expires_on} onChange={set('cert_expires_on')} />
          </Field>
        )}
        <Field label="Note">
          <Textarea rows={3} maxLength={2000} value={f.notes} onChange={set('notes')} />
        </Field>
      </div>
    </Sheet>
  )
}

/* ================= SCHEDA CLIENTE ================= */

export function ManualClientDetail() {
  const { id } = useParams()
  const nav = useNavigate()
  const { isFront, isAdmin } = useAuth()
  const [edit, setEdit] = useState(false)
  const [newCard, setNewCard] = useState(false)
  const { data, loading, reload } = useAsync(async () => {
    const [c, k] = await Promise.all([
      supabase.from('manual_clients').select('*').eq('id', id!).maybeSingle(),
      supabase.from('manual_cards').select('*').eq('client_id', id!).order('created_at', { ascending: false }),
    ])
    return { client: c.data as ManualClient | null, cards: (k.data as ManualCard[]) ?? [] }
  }, [id])

  if (loading && !data) return <Loading rows={4} />
  const c = data?.client
  if (!c) return <Empty title="Cliente non trovato" action={<Link to="/staff/clienti-a-mano" className="text-gold">Torna all'elenco</Link>} />
  const cert = certState(c)

  async function removeClient() {
    if (!confirm(`Eliminare ${fullName(c)} con tutte le sue tessere? Non si può annullare.`)) return
    const { error } = await supabase.from('manual_clients').delete().eq('id', c!.id)
    if (error) return toast.error(errMsg(error))
    toast.success('Cliente eliminato')
    nav('/staff/clienti-a-mano')
  }

  const info = [
    c.phone && ['Telefono', c.phone],
    c.birth_date && ['Nato il', fmtDate(c.birth_date)],
    c.height_cm && ['Altezza', `${c.height_cm} cm`],
    c.weight_kg && ['Peso', `${c.weight_kg} kg`],
  ].filter(Boolean) as [string, string][]

  return (
    <div>
      <PageHeader
        back="/staff/clienti-a-mano"
        kicker="Cliente a mano"
        title={fullName(c)}
        right={
          <div className="flex gap-2">
            {c.phone && (
              <a href={`tel:${c.phone}`} className="grid size-10 place-items-center rounded-xl bg-white/5 text-gold" aria-label="Chiama">
                <Phone className="size-4" />
              </a>
            )}
            <Button size="sm" variant="ghost" aria-label="Modifica dati" onClick={() => setEdit(true)}>
              <Pencil className="size-4" />
            </Button>
          </div>
        }
      />
      <div className="card space-y-3 p-4">
        <Badge tone={cert.tone}>{cert.label}</Badge>
        {info.length > 0 && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            {info.map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {c.notes && <p className="whitespace-pre-wrap text-sm text-muted">{c.notes}</p>}
      </div>
      <AccountLink c={c} isAdmin={isAdmin} onChanged={reload} />

      <div className="mt-6">
        <SectionTitle
          action={
            <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setNewCard(true)}>
              Nuova tessera
            </Button>
          }
        >
          Tessere ingressi
        </SectionTitle>
        {data.cards.length === 0 ? (
          <Empty title="Nessuna tessera" text="Crea una tessera e scegli righe e colonne come preferisci." />
        ) : (
          <div className="space-y-4">
            {data.cards.map((k) => (
              <CardEditor key={k.id} card={k} canDelete={isFront} onDeleted={reload} />
            ))}
          </div>
        )}
      </div>

      {isFront && (
        <Button variant="danger" size="sm" className="mt-8" icon={<Trash2 className="size-4" />} onClick={removeClient}>
          Elimina cliente
        </Button>
      )}
      <ClientSheet open={edit} onClose={() => setEdit(false)} onSaved={reload} client={c} />
      <NewCardSheet open={newCard} onClose={() => setNewCard(false)} clientId={c.id} onSaved={reload} />
    </div>
  )
}

/* ================= COLLEGAMENTO ALL'ACCOUNT ================= */

type Acc = Pick<Profile, 'id' | 'first_name' | 'last_name' | 'email' | 'approval_status'>
const accFields = 'id, first_name, last_name, email, approval_status'

/**
 * Collega il cliente a mano al suo account dell'app (solo admin, funzione link_manual_client).
 * Con la stessa email già confermata basta un tocco; altrimenti l'admin conferma di aver riconosciuto la persona.
 * Al collegamento telefono, misure, certificato e note passano all'account; le tessere restano qui e il cliente le vede.
 */
function AccountLink({ c, isAdmin, onChanged }: { c: ManualClient; isAdmin: boolean; onChanged: () => void }) {
  const [pick, setPick] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data } = useAsync(async () => {
    if (c.profile_id) {
      const { data } = await supabase.from('profiles').select(accFields).eq('id', c.profile_id).maybeSingle()
      return { linked: data as Acc | null, match: null }
    }
    if (!isAdmin || !c.email) return { linked: null, match: null }
    const { data } = await supabase.from('profiles').select(accFields).eq('role', 'client').ilike('email', c.email.replace(/[\\%_]/g, '\\$&')).limit(1).maybeSingle()
    return { linked: null, match: data as Acc | null }
  }, [c.profile_id, c.email, isAdmin])

  async function link(a: Acc, force: boolean) {
    if (force && !confirm(`Collegare ${fullName(c)} all'account di ${fullName(a) || a.email}?\n\nFallo solo se hai riconosciuto la persona: vedrà le tessere e i suoi dati passano all'account.`)) return
    setBusy(true)
    const { error } = await supabase.rpc('link_manual_client', { p_manual: c.id, p_profile: a.id, p_force: force })
    setBusy(false)
    if (error) {
      if (!force && /non coincide|non è confermata/.test(error.message)) return link(a, true)
      return toast.error(errMsg(error))
    }
    toast.success('Collegato: i dati sono passati all’account')
    setPick(false)
    onChanged()
  }

  async function unlink() {
    if (!confirm("Scollegare l'account? Le tessere non saranno più visibili al cliente. Misure, certificato e note già copiati restano sull'account.")) return
    const { error } = await supabase.rpc('unlink_manual_client', { p_manual: c.id })
    if (error) return toast.error(errMsg(error))
    toast.success('Scollegato')
    onChanged()
  }

  if (c.profile_id) {
    return (
      <div className="card mt-3 flex flex-wrap items-center gap-3 p-3 text-sm">
        <Link2 className="size-4 text-gold" />
        <span className="min-w-0 flex-1">
          Collegato all'account{' '}
          {data?.linked ? (
            <Link to={`/staff/clienti/${c.profile_id}`} className="font-semibold text-gold">
              {fullName(data.linked) || data.linked.email}
            </Link>
          ) : (
            'dell’app'
          )}
        </span>
        {isAdmin && (
          <Button size="sm" variant="ghost" icon={<Unlink className="size-4" />} onClick={unlink}>
            Scollega
          </Button>
        )}
      </div>
    )
  }
  if (!isAdmin) return null
  return (
    <div className="card mt-3 space-y-2 p-3 text-sm">
      {data?.match ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="min-w-0 flex-1">
            Si è iscritto all'app con questa email: <strong>{fullName(data.match) || data.match.email}</strong>
            {data.match.approval_status === 'pending' && ' (in attesa di approvazione)'}
          </span>
          <Button size="sm" loading={busy} icon={<Link2 className="size-4" />} onClick={() => link(data.match!, false)}>
            Collega
          </Button>
        </div>
      ) : (
        <p className="text-muted">
          {c.email ? 'Nessun account con questa email per ora: quando si iscrive lo trovi qui e nelle iscrizioni da approvare.' : 'Non ha ancora un account collegato. Scrivi la sua email: quando si iscrive all’app ritrova i suoi dati.'}
        </p>
      )}
      <button type="button" className="text-xs text-gold" onClick={() => setPick(true)}>
        Collega a un altro account…
      </button>
      <AccountPicker open={pick} onClose={() => setPick(false)} onPick={(a) => link(a, true)} busy={busy} />
    </div>
  )
}

function AccountPicker({ open, onClose, onPick, busy }: { open: boolean; onClose: () => void; onPick: (a: Acc) => void; busy: boolean }) {
  const [q, setQ] = useState('')
  const { data } = useAsync(async () => {
    if (!open) return []
    const [p, mc] = await Promise.all([
      supabase.from('profiles').select(accFields).eq('role', 'client').neq('approval_status', 'rejected').order('last_name').limit(500),
      supabase.from('manual_clients').select('profile_id').not('profile_id', 'is', null),
    ])
    const taken = new Set(((mc.data as { profile_id: string }[]) ?? []).map((x) => x.profile_id))
    return ((p.data as Acc[]) ?? []).filter((a) => !taken.has(a.id))
  }, [open])
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return (data ?? []).filter((a) => !s || `${a.first_name} ${a.last_name} ${a.email ?? ''}`.toLowerCase().includes(s)).slice(0, 30)
  }, [data, q])
  return (
    <Sheet open={open} onClose={onClose} title="Collega a un account">
      <div className="space-y-3">
        <Input placeholder="Cerca per nome o email" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        {list.length === 0 ? (
          <p className="text-sm text-muted">Nessun account libero trovato.</p>
        ) : (
          list.map((a) => (
            <button key={a.id} type="button" disabled={busy} onClick={() => onPick(a)} className="card flex w-full items-center gap-3 p-3 text-left disabled:opacity-50">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{fullName(a) || 'Senza nome'}</span>
                <span className="block truncate text-xs text-muted">{a.email}</span>
              </span>
              {a.approval_status === 'pending' && <Badge tone="gold">In attesa</Badge>}
            </button>
          ))
        )}
      </div>
    </Sheet>
  )
}

/* ================= NUOVA TESSERA ================= */

const ROW_HEADER = ['Data', 'Tipo', 'Note']

function NewCardSheet({ open, onClose, clientId, onSaved }: { open: boolean; onClose: () => void; clientId: string; onSaved: () => void }) {
  const [layout, setLayout] = useState<ManualCard['layout']>('rows')
  const [title, setTitle] = useState('Tessera ingressi')
  const [rows, setRows] = useState(12)
  const [cols, setCols] = useState(3)
  const [busy, setBusy] = useState(false)
  const presets = layout === 'rows' ? [[12, 3], [24, 3], [36, 3], [16, 6]] : [[8, 8], [6, 6], [4, 3], [6, 4]]

  function pickLayout(l: ManualCard['layout']) {
    setLayout(l)
    setRows(l === 'rows' ? 12 : 8)
    setCols(l === 'rows' ? 3 : 8)
  }

  async function save() {
    const r = clamp(rows, 1, MAX.rows - (layout === 'rows' ? 1 : 0))
    const k = clamp(cols, 1, MAX.cols)
    const cells =
      layout === 'rows'
        ? [Array.from({ length: k }, (_, j) => ROW_HEADER[j] ?? ''), ...Array.from({ length: r }, () => Array(k).fill(''))]
        : Array.from({ length: r }, () => Array(k).fill(''))
    setBusy(true)
    const { error } = await supabase.from('manual_cards').insert({ client_id: clientId, title: title.trim() || 'Tessera ingressi', layout, cells })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    onClose()
    onSaved()
  }

  return (
    <Sheet open={open} onClose={onClose} title="Nuova tessera" footer={<Button block size="lg" loading={busy} onClick={save}>Crea tessera</Button>}>
      <div className="space-y-4">
        <Field label="Nome">
          <Input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Segmented<ManualCard['layout']>
          value={layout}
          onChange={pickLayout}
          options={[
            { value: 'rows', label: 'Una riga per ingresso' },
            { value: 'boxes', label: 'Una casella per ingresso' },
          ]}
        />
        <p className="text-xs text-muted">
          {layout === 'rows'
            ? 'Tabella con titoli in alto (es. Data, Tipo, Note): ogni riga compilata è un ingresso.'
            : 'Griglia di caselle come un carnet da timbrare: ogni casella compilata è un ingresso.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {presets.map(([r, k]) => (
            <button key={`${r}x${k}`} type="button" onClick={() => {
                setRows(r)
                setCols(k)
              }} className={`rounded-lg px-3 py-1.5 text-sm ${rows === r && cols === k ? 'bg-gold text-ink' : 'bg-white/5'}`}>
              {layout === 'rows' ? `${r} ingressi × ${k} colonne` : `${r}×${k}`}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={layout === 'rows' ? 'Ingressi (righe)' : 'Righe'}>
            <Input type="number" min={1} max={MAX.rows} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
          </Field>
          <Field label="Colonne">
            <Input type="number" min={1} max={MAX.cols} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
          </Field>
        </div>
        <p className="text-xs text-muted">Righe e colonne si possono aggiungere o togliere anche dopo.</p>
      </div>
    </Sheet>
  )
}

/* ================= TESSERA ================= */

type Draft = Pick<ManualCard, 'title' | 'cells' | 'completed' | 'paid' | 'paid_on' | 'amount_cents' | 'notes'>

function CardEditor({ card, canDelete, onDeleted }: { card: ManualCard; canDelete: boolean; onDeleted: () => void }) {
  const [d, setD] = useState<Draft>({ title: card.title, cells: card.cells, completed: card.completed, paid: card.paid, paid_on: card.paid_on, amount_cents: card.amount_cents, notes: card.notes })
  const [amount, setAmount] = useState(card.amount_cents != null ? String(card.amount_cents / 100).replace('.', ',') : '')
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved')
  const first = useRef(true)
  const boxes = card.layout === 'boxes'
  const n = cardCount({ layout: card.layout, cells: d.cells })
  const ncols = d.cells[0]?.length ?? 1

  // salvataggio automatico poco dopo l'ultima modifica; se si esce dalla pagina prima, salva subito
  const pending = useRef<Draft | null>(null)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    setState('dirty')
    pending.current = d
    const t = setTimeout(async () => {
      pending.current = null
      setState('saving')
      const { error } = await supabase.from('manual_cards').update(d).eq('id', card.id)
      if (error) toast.error(errMsg(error))
      setState(error ? 'error' : 'saved')
    }, 700)
    return () => clearTimeout(t)
  }, [d, card.id])
  useEffect(
    () => () => {
      if (pending.current) void supabase.from('manual_cards').update(pending.current).eq('id', card.id).then(({ error }) => error && toast.error(errMsg(error)))
    },
    [card.id],
  )

  const patch = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const setCell = (r: number, c: number, v: string) => patch({ cells: d.cells.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v.slice(0, MAX.cell) : x)) : row)) })
  const filled = (row: string[]) => row.some((x) => x.trim())

  function addRow() {
    if (d.cells.length >= MAX.rows) return toast.error(`Al massimo ${MAX.rows} righe`)
    patch({ cells: [...d.cells, Array(ncols).fill('')] })
  }
  function removeRow() {
    const min = boxes ? 1 : 2
    if (d.cells.length <= min) return
    if (filled(d.cells[d.cells.length - 1]) && !confirm("Togliere l'ultima riga con quello che c'è scritto?")) return
    patch({ cells: d.cells.slice(0, -1) })
  }
  function addCol() {
    if (ncols >= MAX.cols) return toast.error(`Al massimo ${MAX.cols} colonne`)
    patch({ cells: d.cells.map((r) => [...r, '']) })
  }
  function removeCol() {
    if (ncols <= 1) return
    if (d.cells.some((r, i) => (boxes || i > 0) && r[ncols - 1]?.trim()) && !confirm("Togliere l'ultima colonna con quello che c'è scritto?")) return
    patch({ cells: d.cells.map((r) => r.slice(0, -1)) })
  }

  /** Scrive la data di oggi nel primo posto libero (aggiunge una riga se la tabella è piena). */
  function markToday() {
    const today = fmtDate(new Date(), 'dd/MM/yy')
    if (boxes) {
      for (let r = 0; r < d.cells.length; r++) {
        const c = d.cells[r].findIndex((x) => !x.trim())
        if (c >= 0) return setCell(r, c, today)
      }
      return toast.error('Tessera piena: aggiungi una riga')
    }
    const dateCol = Math.max(0, d.cells[0].findIndex((h) => /data|giorno/i.test(h)))
    const r = d.cells.findIndex((row, i) => i > 0 && !filled(row))
    if (r > 0) return setCell(r, dateCol, today)
    if (d.cells.length >= MAX.rows) return toast.error('Tessera piena')
    const row = Array(ncols).fill('')
    row[dateCol] = today
    patch({ cells: [...d.cells, row] })
  }

  function setPaid(v: boolean) {
    patch({ paid: v, paid_on: v ? (d.paid_on ?? isoDate()) : null })
  }

  async function remove() {
    if (!confirm(`Eliminare la tessera "${d.title}"? Non si può annullare.`)) return
    const { error } = await supabase.from('manual_cards').delete().eq('id', card.id)
    if (error) return toast.error(errMsg(error))
    onDeleted()
  }

  const cellCls = 'w-full min-w-0 bg-transparent px-2 py-2 text-sm outline-none focus:bg-gold/10'
  return (
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input aria-label="Nome tessera" value={d.title} maxLength={60} onChange={(e) => patch({ title: e.target.value })} className="min-w-0 flex-1 bg-transparent font-semibold outline-none focus:text-gold" />
        <Badge tone={d.paid ? 'green' : 'red'}>{d.paid ? 'Pagata' : 'Da pagare'}</Badge>
        {d.completed && <Badge tone="blue">Conclusa</Badge>}
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm">
          Ingressi <strong className="text-gold">{n.used}</strong> / {n.total}
        </span>
        <Button size="sm" icon={<Check className="size-4" />} onClick={markToday}>
          Segna ingresso oggi
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        {boxes ? (
          <div className="grid gap-px bg-line" style={{ gridTemplateColumns: `repeat(${ncols}, minmax(4.5rem, 1fr))` }}>
            {d.cells.flatMap((row, r) =>
              row.map((v, c) => (
                <input key={`${r}-${c}`} aria-label={`Ingresso ${r * ncols + c + 1}`} placeholder={String(r * ncols + c + 1)} value={v} onChange={(e) => setCell(r, c, e.target.value)} className={`${cellCls} bg-surface text-center placeholder:text-muted/40 ${v.trim() ? 'text-gold' : ''}`} />
              )),
            )}
          </div>
        ) : (
          <table className="w-full border-collapse text-left">
            <thead>
              <tr>
                <th className="w-8 border-b border-line bg-white/5 text-center text-xs text-muted">#</th>
                {d.cells[0].map((v, c) => (
                  <th key={c} className="min-w-[6rem] border-b border-l border-line bg-white/5">
                    <input aria-label={`Titolo colonna ${c + 1}`} placeholder="Titolo" value={v} onChange={(e) => setCell(0, c, e.target.value)} className={`${cellCls} font-semibold`} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.cells.slice(1).map((row, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="text-center text-xs text-muted">{i + 1}</td>
                  {row.map((v, c) => (
                    <td key={c} className="border-l border-line">
                      <input aria-label={`Ingresso ${i + 1}, ${d.cells[0][c] || `colonna ${c + 1}`}`} value={v} onChange={(e) => setCell(i + 1, c, e.target.value)} className={cellCls} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <SizeBtn label="Riga" onAdd={addRow} onRemove={removeRow} />
        <SizeBtn label="Colonna" onAdd={addCol} onRemove={removeCol} />
      </div>

      <div className="mt-4 space-y-1 border-t border-line pt-3">
        <Toggle checked={d.paid} onChange={setPaid} label="Pagata" desc="Indipendente dalla tessera conclusa: si può pagare all'inizio e usare gli ingressi dopo" />
        {d.paid && (
          <div className="grid grid-cols-2 gap-3 pb-2">
            <Field label="Pagata il">
              <Input type="date" value={d.paid_on ?? ''} onChange={(e) => patch({ paid_on: e.target.value || null })} />
            </Field>
            <Field label="Importo (€)" hint="Facoltativo">
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value)
                  const v = numOrNull(e.target.value)
                  if (v === null || (v >= 0 && v <= 10000)) patch({ amount_cents: v === null ? null : Math.round(v * 100) })
                }}
              />
            </Field>
          </div>
        )}
        <Toggle checked={d.completed} onChange={(v) => patch({ completed: v })} label="Conclusa" desc="Tutti gli ingressi usati o tessera chiusa" />
        <Field label="Note">
          <Textarea rows={2} maxLength={1000} value={d.notes ?? ''} onChange={(e) => patch({ notes: e.target.value || null })} />
        </Field>
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-muted">
        <span aria-live="polite">
          {state === 'saving' ? 'Salvataggio…' : state === 'dirty' ? 'Modifiche in corso…' : state === 'error' ? 'Non salvato, riprova' : `Salvata${d.paid && d.amount_cents ? ` · ${euro(d.amount_cents)}` : ''}`}
        </span>
        {canDelete && (
          <button type="button" onClick={remove} className="flex items-center gap-1 text-danger">
            <Trash2 className="size-3.5" /> Elimina tessera
          </button>
        )}
      </div>
    </div>
  )
}

function SizeBtn({ label, onAdd, onRemove }: { label: string; onAdd: () => void; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center overflow-hidden rounded-lg bg-white/5">
      <button type="button" onClick={onRemove} aria-label={`Togli ${label.toLowerCase()}`} className="px-2 py-1.5 hover:text-gold">
        <Minus className="size-3.5" />
      </button>
      <span className="px-1 text-muted">{label}</span>
      <button type="button" onClick={onAdd} aria-label={`Aggiungi ${label.toLowerCase()}`} className="px-2 py-1.5 hover:text-gold">
        <Plus className="size-3.5" />
      </button>
    </span>
  )
}
