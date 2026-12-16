import { m } from 'motion/react'
import { CalendarCheck, CheckCircle2, ClipboardList, FileHeart, PauseCircle, Plus, Receipt, Send, StickyNote, Trash2, Users, ChevronRight, Pencil } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Avatar, Badge, Button, Card, Empty, Field, Input, Loading, PageHeader, SaveDelete, SectionTitle, Segmented, Select, Sheet, Toggle } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { bookingLabel, euro, fmtDate, fmtRelative, fullName, isoDate, methodLabel, roleLabel } from '../../lib/format'
import { findMatches } from '../../lib/duplicates'
import { useAsync } from '../../lib/hooks'
import { periodEnd } from '../../lib/plans'
import { errMsg, signedUrl, SUPABASE_URL, supabase } from '../../lib/supabase'
import type { Certificate, Membership, Payment, PaymentMethod, Plan, Product, Profile, StaffMember, WorkoutLog, WorkoutPlan } from '../../lib/types'
import { BadgesGrid, MeasureSheet, ProgressTab } from '../client/Training'
import { statusBadge } from '../client/Membership'
import { CheckinList, StaffEntryButton, type CheckinRow } from '../../components/Entries'
import { ContactButtons } from './Clients'
import { PlanEditor } from './Workouts'

const CardsTab = lazy(() => import('./CardsTab'))

type Tab = 'info' | 'abbonamento' | 'tessere' | 'schede' | 'diario' | 'progressi' | 'presenze'

export default function ClientDetail() {
  const { id } = useParams()
  const { isFront, isAdmin } = useAuth()
  const [tab, setTab] = useState<Tab>('info')
  const { data: c, loading, reload } = useAsync(async () => {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', id!).single()
    if (error) throw error
    return data as Profile
  }, [id])

  if (loading) return <Loading rows={4} />
  if (!c) return <Empty title="Cliente non trovato" />

  const tabs: { value: Tab; label: string }[] = [
    { value: 'info', label: 'Scheda' },
    ...(isFront ? [{ value: 'abbonamento' as Tab, label: 'Abbonamento' }] : []),
    ...(c.role === 'client' ? [{ value: 'tessere' as Tab, label: 'Tessere' }] : []),
    { value: 'schede', label: 'Allenamento' },
    { value: 'diario', label: 'Diario' },
    { value: 'progressi', label: 'Progressi' },
    { value: 'presenze', label: 'Presenze' },
  ]

  return (
    <div>
      <PageHeader title="" back="/staff/clienti" />
      <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="-mt-14 mb-5 flex flex-col items-center text-center">
        <Avatar p={c} size={72} />
        <h1 className="mt-3 text-2xl font-semibold leading-none">{fullName(c)}</h1>
        <div className="mt-1 flex items-center gap-2 text-sm text-muted">
          <Badge tone={c.role === 'client' ? 'gray' : 'gold'}>{roleLabel[c.role]}</Badge>
          {!c.is_active && <Badge tone="red">Disattivato</Badge>}
          <span>Iscritto {fmtRelative(c.created_at)}</span>
        </div>
        <div className="mt-3">
          <ContactButtons c={c} />
        </div>
        {(c.offline || (isAdmin && c.role === 'client')) && <OfflineBox c={c} canInvite={isFront && c.offline} canMerge={isAdmin && c.role === 'client'} />}
      </m.div>
      <Segmented<Tab> value={tab} onChange={setTab} options={tabs} className="mb-5" />
      {tab === 'info' && <InfoTab c={c} onChanged={reload} isAdmin={isAdmin} isFront={isFront} />}
      {tab === 'abbonamento' && <MembershipTab c={c} />}
      {tab === 'tessere' && (
        <Suspense fallback={<Loading rows={2} />}>
          <CardsTab userId={c.id} />
        </Suspense>
      )}
      {tab === 'schede' && <PlansTab c={c} />}
      {tab === 'diario' && <DiaryTab c={c} />}
      {tab === 'progressi' && <MeasuresTab c={c} />}
      {tab === 'presenze' && <AttendanceTab c={c} />}
    </div>
  )
}

/* ---------- STORICO CONSENSI ---------- */
const consentLabel: Record<string, string> = { privacy: 'Informativa privacy', rules: 'Regolamento', health: 'Dati sanitari', marketing: 'Promozioni', photos: 'Foto', guardian: 'Modulo genitore' }
function ConsentHistory({ userId }: { userId: string }) {
  const { data } = useAsync(async () => {
    const { data } = await supabase.from('consent_log').select('id, kind, granted, version, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(50)
    return (data as { id: number; kind: string; granted: boolean; version: number | null; created_at: string }[]) ?? []
  }, [userId])
  if (!data?.length) return null
  return (
    <details className="rounded-2xl bg-surface/60 p-3 text-xs">
      <summary className="cursor-pointer font-semibold text-cream/85">Storico consensi ({data.length})</summary>
      <ul className="mt-2 space-y-1 text-cream/80">
        {data.map((l) => (
          <li key={l.id} className="flex justify-between gap-2">
            <span>
              {l.granted ? '✓' : '✗'} {consentLabel[l.kind] ?? l.kind}
              {l.version ? ` v${l.version}` : ''}
            </span>
            <span className="text-muted">{fmtDate(l.created_at, 'd/M/yy HH:mm')}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}

/* ---------- INFO ---------- */
function InfoTab({ c, onChanged, isAdmin, isFront }: { c: Profile; onChanged: () => void; isAdmin: boolean; isFront: boolean }) {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ first_name: c.first_name, last_name: c.last_name, phone: c.phone ?? '', birth_date: c.birth_date ?? '', guardian_name: c.guardian_name ?? '', guardian_phone: c.guardian_phone ?? '', guardian_email: c.guardian_email ?? '', email: c.email ?? '', trainer_id: c.trainer_id ?? '', role: c.role, is_active: c.is_active })
  const [busy, setBusy] = useState(false)
  const { data: trainers } = useAsync(async () => {
    const { data } = await supabase.rpc('get_staff')
    return ((data as StaffMember[]) ?? []).filter((s) => s.role === 'trainer' || s.role === 'admin')
  })
  const { data: notes, reload: reloadNotes } = useAsync(async () => {
    const { data } = await supabase.from('client_notes').select('*, author:profiles!client_notes_author_id_fkey(first_name)').eq('client_id', c.id).order('created_at', { ascending: false })
    return (data as { id: string; body: string; created_at: string; author_id: string; author: { first_name: string } | null }[]) ?? []
  }, [c.id])
  const [note, setNote] = useState('')

  async function save() {
    setBusy(true)
    const patch: Record<string, unknown> = { first_name: f.first_name, last_name: f.last_name, phone: f.phone || null, birth_date: f.birth_date || null, guardian_name: f.guardian_name.trim() || null, guardian_phone: f.guardian_phone.trim() || null, guardian_email: f.guardian_email.trim() || null }
    if (isFront) patch.trainer_id = f.trainer_id || null
    if (isFront && c.offline) {
      const em = f.email.trim().toLowerCase()
      if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) {
        setBusy(false)
        return toast.error('Email non valida')
      }
      patch.email = em || null
    }
    if (isAdmin) {
      patch.role = f.role
      patch.is_active = f.is_active
    }
    const { error } = await supabase.from('profiles').update(patch).eq('id', c.id)
    setBusy(false)
    if (error) return toast.error(error.code === '23505' ? "C'è già un cliente senza app con questa email" : errMsg(error))
    toast.success('Salvato')
    onChanged()
  }
  async function addNote(e: React.FormEvent) {
    e.preventDefault()
    if (!note.trim()) return
    const { error } = await supabase.from('client_notes').insert({ client_id: c.id, author_id: profile!.id, body: note.trim() })
    if (error) return toast.error(errMsg(error))
    setNote('')
    reloadNotes()
  }

  return (
    <div className="space-y-4">
      <Card className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Nome">
            <Input value={f.first_name} disabled={!isFront} onChange={(e) => setF({ ...f, first_name: e.target.value })} />
          </Field>
          <Field label="Cognome">
            <Input value={f.last_name} disabled={!isFront} onChange={(e) => setF({ ...f, last_name: e.target.value })} />
          </Field>
          <Field label="Telefono">
            <Input value={f.phone} disabled={!isFront} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Nascita">
            <Input type="date" value={f.birth_date} disabled={!isFront} onChange={(e) => setF({ ...f, birth_date: e.target.value })} />
          </Field>
        </div>
        <Field label="Email" hint={c.offline ? "Serve per invitarlo all'app: quando entra ritrova tutto" : undefined}>
          <Input type="email" value={c.offline ? f.email : (c.email ?? '')} disabled={!(c.offline && isFront)} maxLength={254} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        {c.role === 'client' && (isFront || c.guardian_name) && (
          <div className="grid grid-cols-3 gap-3">
            <Field label="Genitore (se minorenne)">
              <Input value={f.guardian_name} disabled={!isFront} maxLength={120} onChange={(e) => setF({ ...f, guardian_name: e.target.value })} />
            </Field>
            <Field label="Tel. genitore">
              <Input value={f.guardian_phone} disabled={!isFront} maxLength={40} onChange={(e) => setF({ ...f, guardian_phone: e.target.value })} />
            </Field>
            <Field label="Email genitore">
              <Input value={f.guardian_email} disabled={!isFront} maxLength={200} onChange={(e) => setF({ ...f, guardian_email: e.target.value })} />
            </Field>
          </div>
        )}
        {c.role === 'client' && (
          <Field label="Personal trainer assegnato">
            <Select value={f.trainer_id} disabled={!isFront} onChange={(e) => setF({ ...f, trainer_id: e.target.value })}>
              <option value="">Nessuno</option>
              {(trainers ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {fullName(t)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {isAdmin && (
          <>
            <Field label="Ruolo">
              <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Profile['role'] })}>
                <option value="client">Cliente</option>
                <option value="trainer">Personal trainer</option>
                <option value="reception">Reception</option>
                <option value="admin">Amministratore</option>
              </Select>
            </Field>
            <Toggle label="Account attivo" desc="Se disattivato non può entrare né usare l'app" checked={f.is_active} onChange={(v) => setF({ ...f, is_active: v })} />
          </>
        )}
        {isFront && (
          <Button block loading={busy} onClick={save}>
            Salva modifiche
          </Button>
        )}
      </Card>

      {!c.offline && <div className="flex flex-wrap gap-2 text-xs">
        <Badge tone={c.consent_privacy ? 'green' : 'red'}>Privacy {c.consent_privacy ? `✓${c.privacy_version ? ` v${c.privacy_version}` : ''}` : '✗'}</Badge>
        <Badge tone={c.consent_marketing ? 'green' : 'gray'}>Marketing {c.consent_marketing ? '✓' : '✗'}</Badge>
        <Badge tone={c.consent_photos ? 'green' : 'gray'}>Foto {c.consent_photos ? '✓' : '✗'}</Badge>
        {c.role === 'client' && <Badge tone={c.consent_health ? 'green' : 'red'}>Dati sanitari {c.consent_health ? '✓' : '✗'}</Badge>}
        {c.role === 'client' && (
          <Badge tone={c.rules_version ? 'green' : 'red'}>
            Regolamento {c.rules_version ? `v${c.rules_version} ${c.rules_accepted_at ? fmtDate(c.rules_accepted_at, 'd/M/yy') : ''}` : '✗'}
          </Badge>
        )}
        {c.guardian_verified_at && <Badge tone="gold">Modulo genitore ✓ {fmtDate(c.guardian_verified_at, 'd/M/yy')}</Badge>}
        {c.referral_code && <Badge>Codice amico {c.referral_code}</Badge>}
      </div>}

      {isFront && c.role === 'client' && !c.offline && <ConsentHistory userId={c.id} />}

      {isFront && c.role === 'client' && <CertificatesBlock c={c} />}

      {isAdmin && c.id !== profile?.id && <DeleteAccountBox c={c} onDeleted={() => nav('/staff/clienti', { replace: true })} />}

      <SectionTitle>
        <span className="flex items-center gap-2">
          <StickyNote className="size-5 text-gold" /> Note interne
        </span>
      </SectionTitle>
      <form onSubmit={addNote} className="flex gap-2">
        <Input placeholder="Es. infortunio spalla destra, evitare military press" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" aria-label="Aggiungi nota" className="shrink-0">
          <Plus className="size-5" />
        </Button>
      </form>
      <div className="space-y-2">
        {(notes ?? []).map((n) => (
          <div key={n.id} className="rounded-2xl bg-surface/60 p-3 text-sm">
            <div className="whitespace-pre-wrap">{n.body}</div>
            <div className="mt-1 flex justify-between text-[11px] text-muted">
              <span>
                {n.author?.first_name ?? 'Staff'} · {fmtRelative(n.created_at)}
              </span>
              {(n.author_id === profile?.id || isAdmin) && (
                <button
                  onClick={async () => {
                    await supabase.from('client_notes').delete().eq('id', n.id)
                    reloadNotes()
                  }}
                  className="hover:text-danger"
                >
                  Elimina
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <p className="pt-4 text-center text-xs text-muted">
        <button onClick={() => nav(`/staff/messaggi?con=${c.id}`)} className="text-gold">
          Apri chat con {c.first_name}
        </button>
      </p>
    </div>
  )
}

function CertificatesBlock({ c }: { c: Profile }) {
  const [exp, setExp] = useState('')
  const { data: certs, reload } = useAsync(async () => {
    const { data } = await supabase.from('medical_certificates').select('*').eq('user_id', c.id).order('expires_on', { ascending: false })
    return (data as Certificate[]) ?? []
  }, [c.id])
  async function addManual() {
    if (!exp) return toast.error('Inserisci la scadenza')
    const { error } = await supabase.from('medical_certificates').insert({ user_id: c.id, expires_on: exp, verified: true })
    if (error) return toast.error(errMsg(error))
    setExp('')
    toast.success('Certificato registrato')
    reload()
  }
  async function remove(ct: Certificate) {
    if (!confirm(`Eliminare il certificato con scadenza ${fmtDate(ct.expires_on)}${ct.file_path ? ' e il file caricato' : ''}?`)) return
    const { error } = await supabase.from('medical_certificates').delete().eq('id', ct.id)
    if (error) return toast.error(errMsg(error))
    if (ct.file_path) await supabase.storage.from('certificates').remove([ct.file_path])
    reload()
  }
  return (
    <>
      <SectionTitle>
        <span className="flex items-center gap-2">
          <FileHeart className="size-5 text-gold" /> Certificato medico
        </span>
      </SectionTitle>
      <div className="space-y-2">
        {(certs ?? []).map((ct) => {
          const expired = ct.expires_on < isoDate()
          return (
            <div key={ct.id} className="card flex items-center gap-3 p-3">
              <div className="flex-1">
                <div className="text-sm font-semibold">Scadenza {fmtDate(ct.expires_on)}</div>
                <div className="text-xs text-muted">{ct.kind}</div>
              </div>
              {expired ? <Badge tone="red">Scaduto</Badge> : ct.verified ? <Badge tone="green">Verificato</Badge> : <Badge tone="gold">Da verificare</Badge>}
              {ct.file_path && (
                <Button size="sm" variant="ghost" onClick={async () => { const u = await signedUrl('certificates', ct.file_path, 120); if (u) window.open(u, '_blank', 'noopener') }}>
                  Apri
                </Button>
              )}
              {!ct.verified && (
                <Button size="sm" variant="ghost" aria-label="Verifica" onClick={async () => { await supabase.from('medical_certificates').update({ verified: true }).eq('id', ct.id); reload() }}>
                  <CheckCircle2 className="size-4 text-success" />
                </Button>
              )}
              <IconBtnDanger label="Elimina certificato" onClick={() => remove(ct)} />
            </div>
          )
        })}
        <div className="flex gap-2">
          <Input type="date" value={exp} onChange={(e) => setExp(e.target.value)} aria-label="Scadenza certificato cartaceo" />
          <Button variant="outline" className="shrink-0" onClick={addManual}>
            Registra cartaceo
          </Button>
        </div>
      </div>
    </>
  )
}

/* ---------- ABBONAMENTO & PAGAMENTI ---------- */
function MembershipTab({ c }: { c: Profile }) {
  const [addM, setAddM] = useState(false)
  const [addP, setAddP] = useState<Membership | null | 'free'>(null)
  const [suspend, setSuspend] = useState<Membership | null>(null)
  const [editing, setEditing] = useState<Payment | null>(null)
  // abbonamento sbagliato: si elimina; gli incassi già registrati restano nello storico pagamenti (contabilità),
  // i pagamenti ancora da incassare di quell'abbonamento invece spariscono con lui
  async function delMembership(m: Membership) {
    const paid = data?.ps.filter((p) => p.membership_id === m.id && p.status === 'paid' && !p.voided_at) ?? []
    const kept = paid.length === 1 ? 'Il pagamento già incassato resta' : `I ${paid.length} pagamenti già incassati restano`
    if (!confirm(`Eliminare l'abbonamento "${m.plan_name}"?${paid.length ? `\n\n${kept} nello storico: se erano un errore, annullali qui sotto.` : ''}\n\nNon si può tornare indietro.`)) return
    const d1 = await supabase.from('payments').delete().eq('membership_id', m.id).eq('status', 'pending')
    if (d1.error) return toast.error(errMsg(d1.error))
    const { error } = await supabase.from('memberships').delete().eq('id', m.id)
    if (error) return toast.error(errMsg(error))
    toast.success('Abbonamento eliminato')
    reload()
  }
  const { data, loading, reload } = useAsync(async () => {
    const [m, p] = await Promise.all([
      supabase.from('memberships').select('*').eq('user_id', c.id).order('start_date', { ascending: false }),
      supabase.from('payments').select('*').eq('user_id', c.id).order('created_at', { ascending: false }),
    ])
    return { ms: (m.data as Membership[]) ?? [], ps: (p.data as Payment[]) ?? [] }
  }, [c.id])
  if (loading || !data) return <Loading />
  return (
    <div>
      <div className="flex gap-2">
        <Button block icon={<Plus className="size-4" />} onClick={() => setAddM(true)}>
          Nuovo abbonamento
        </Button>
        <Button variant="outline" icon={<Receipt className="size-4" />} onClick={() => setAddP('free')}>
          Incasso
        </Button>
      </div>
      <SectionTitle>Abbonamenti</SectionTitle>
      {data.ms.length === 0 && <p className="text-sm text-muted">Nessun abbonamento.</p>}
      <div className="space-y-2">
        {data.ms.map((m) => (
          <div key={m.id} className="card p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-semibold">{m.plan_name}</div>
                <div className="text-xs text-muted">
                  {fmtDate(m.start_date)} → {m.end_date ? fmtDate(m.end_date) : 'senza scadenza'}
                  {m.entries_left != null && ` · ${m.entries_left} ingressi`}
                </div>
                <div className="mt-1 text-xs text-muted">{euro(m.price_cents)} {m.discount_code && `· codice ${m.discount_code}`}</div>
              </div>
              {statusBadge(m)}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" icon={<Receipt className="size-3.5" />} onClick={() => setAddP(m)}>
                Registra pagamento
              </Button>
              {m.status === 'active' && (
                <Button size="sm" variant="ghost" icon={<PauseCircle className="size-3.5" />} onClick={() => setSuspend(m)}>
                  Sospendi
                </Button>
              )}
              {m.status === 'suspended' && (
                <Button size="sm" variant="ghost" onClick={async () => { await supabase.from('memberships').update({ status: 'active' }).eq('id', m.id); reload() }}>
                  Riattiva
                </Button>
              )}
              {m.status !== 'cancelled' && (
                <Button size="sm" variant="ghost" onClick={async () => { if (confirm('Annullare questo abbonamento? Resta nello storico come annullato.')) { const { error } = await supabase.from('memberships').update({ status: 'cancelled' }).eq('id', m.id); if (error) return toast.error(errMsg(error)); reload() } }}>
                  Annulla
                </Button>
              )}
              <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => delMembership(m)}>
                Elimina
              </Button>
            </div>
          </div>
        ))}
      </div>
      <SectionTitle>Pagamenti</SectionTitle>
      <div className="space-y-2">
        {data.ps.length === 0 && <p className="text-sm text-muted">Nessun pagamento.</p>}
        {data.ps.map((p) => (
          <div key={p.id} className="card flex items-center gap-3 p-3">
            <div className="flex-1">
              <div className="text-sm font-semibold">{p.description}</div>
              <div className="text-xs text-muted">
                {p.status === 'paid' ? `${fmtDate(p.paid_at)} · ${methodLabel[p.method]} · n. ${p.receipt_number}` : `Da pagare${p.due_date ? ` entro ${fmtDate(p.due_date)}` : ''}`}
                {p.voided_at && ` · annullato il ${fmtDate(p.voided_at)}${p.void_reason ? `: ${p.void_reason}` : ''}`}
              </div>
            </div>
            <div className={`font-display text-xl ${p.voided_at ? 'text-muted line-through' : ''}`}>{euro(p.amount_cents)}</div>
            {p.voided_at ? (
              <>
                <Badge tone="red">Annullato</Badge>
                <IconBtnEdit label={`Dettagli ${p.description}`} onClick={() => setEditing(p)} />
              </>
            ) : p.status === 'pending' ? (
              <>
                <Button size="sm" onClick={async () => { const { error } = await supabase.from('payments').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('id', p.id); if (error) return toast.error(errMsg(error)); toast.success('Segnato come pagato'); reload() }}>
                  Incassa
                </Button>
                <IconBtnEdit label={`Modifica o elimina ${p.description}`} onClick={() => setEditing(p)} />
              </>
            ) : (
              <>
                <Badge tone="green">Pagato</Badge>
                <IconBtnEdit label={`Modifica, annulla o elimina ${p.description}`} onClick={() => setEditing(p)} />
              </>
            )}
          </div>
        ))}
      </div>
      <NewMembershipSheet open={addM} onClose={() => setAddM(false)} c={c} onSaved={reload} />
      <PaymentSheet target={addP} onClose={() => setAddP(null)} c={c} onSaved={reload} />
      <SuspendSheet m={suspend} onClose={() => setSuspend(null)} onSaved={reload} />
      {editing && <EditPaymentSheet p={editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </div>
  )
}

function IconBtnEdit({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-cream">
      <Pencil className="size-4" />
    </button>
  )
}

function IconBtnDanger({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-danger">
      <Trash2 className="size-4" />
    </button>
  )
}

// Un pagamento registrato: si corregge (descrizione, importo, metodo, data).
// Se i soldi sono stati restituiti si ANNULLA (resta barrato nello storico).
// Se è stato inserito per sbaglio: da incassare lo elimina chiunque in reception, già incassato solo il gestore
// (una copia resta comunque nel registro attività).
function EditPaymentSheet({ p, onClose, onSaved }: { p: Payment; onClose: () => void; onSaved: () => void }) {
  const { isAdmin } = useAuth()
  const paid = p.status === 'paid'
  const [desc, setDesc] = useState(p.description)
  const [amount, setAmount] = useState(String(p.amount_cents / 100).replace('.', ','))
  const [method, setMethod] = useState<PaymentMethod>(p.method)
  const [day, setDay] = useState((paid ? p.paid_at?.slice(0, 10) : p.due_date) ?? '')
  const [reason, setReason] = useState('')
  const [mode, setMode] = useState<'edit' | 'void'>('edit')
  const [busy, setBusy] = useState(false)
  const voided = !!p.voided_at
  const done = (msg: string) => {
    toast.success(msg)
    onSaved()
    onClose()
  }
  async function save() {
    const cents = Math.round(Number(amount.replace(',', '.')) * 100)
    if (!desc.trim()) return toast.error('Scrivi una descrizione')
    if (!Number.isFinite(cents) || cents <= 0) return toast.error('Importo non valido')
    if (paid && !day) return toast.error('Scegli la data di incasso')
    setBusy(true)
    // la data di incasso tiene l'ora di mezzogiorno: così resta nello stesso giorno in Italia
    const patch = paid ? { description: desc.trim(), amount_cents: cents, method, paid_at: day === p.paid_at?.slice(0, 10) ? p.paid_at : `${day}T12:00:00` } : { description: desc.trim(), amount_cents: cents, method, due_date: day || null }
    const { error } = await supabase.from('payments').update(patch).eq('id', p.id)
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    done('Pagamento corretto')
  }
  async function voidIt() {
    setBusy(true)
    const { error } = await supabase.from('payments').update({ voided_at: new Date().toISOString(), void_reason: reason.trim() || null }).eq('id', p.id)
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    done('Incasso annullato: resta nello storico ma non conta più')
  }
  async function del() {
    const msg = paid
      ? `Eliminare del tutto "${p.description}" di ${euro(p.amount_cents)}? Usalo solo se è stato inserito per sbaglio: sparisce da incassi e storico (resta una copia nel registro attività). Se invece hai restituito i soldi, usa "Annulla incasso".`
      : `Eliminare "${p.description}" di ${euro(p.amount_cents)} da incassare? Il cliente non riceverà più solleciti.`
    if (!confirm(msg)) return
    setBusy(true)
    const { error, count } = await supabase.from('payments').delete({ count: 'exact' }).eq('id', p.id)
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    if (!count) return toast.error('Non autorizzato: un incasso già registrato lo elimina solo il gestore')
    done('Pagamento eliminato')
  }
  const canDelete = !paid || isAdmin
  return (
    <Sheet
      open
      onClose={onClose}
      title={voided ? 'Incasso annullato' : mode === 'void' ? 'Annulla incasso' : paid ? 'Modifica incasso' : 'Modifica pagamento da incassare'}
      footer={
        voided ? (
          isAdmin ? (
            <Button block size="lg" variant="danger" loading={busy} icon={<Trash2 className="size-4" />} onClick={del}>
              Elimina del tutto
            </Button>
          ) : undefined
        ) : mode === 'void' ? (
          <Button block size="lg" variant="danger" loading={busy} onClick={voidIt}>
            Annulla incasso di {euro(p.amount_cents)}
          </Button>
        ) : (
          <SaveDelete onSave={save} onDelete={canDelete ? del : undefined} label="Elimina pagamento" busy={busy} />
        )
      }
    >
      {voided ? (
        <p className="text-sm text-cream/80">
          "{p.description}" di {euro(p.amount_cents)}, annullato il {fmtDate(p.voided_at)}
          {p.void_reason ? `: ${p.void_reason}` : ''}. Non conta negli incassi e non si modifica.
        </p>
      ) : mode === 'void' ? (
        <>
          <p className="text-sm text-cream/80">
            Per quando hai restituito i soldi: l'incasso resta nello storico barrato (ricevuta n. {p.receipt_number}) e non conta più negli incassi. Non si può ripristinare.
          </p>
          <Field label="Motivo (facoltativo)">
            <Input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Es. rimborsato, abbonamento disdetto" />
          </Field>
          <Button variant="ghost" block onClick={() => setMode('edit')}>
            Torna alla modifica
          </Button>
        </>
      ) : (
        <div className="space-y-3">
          <Field label="Descrizione">
            <Input maxLength={120} value={desc} onChange={(e) => setDesc(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Importo €">
              <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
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
          <Field label={paid ? 'Data di incasso' : 'Scadenza'}>
            <Input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </Field>
          {paid && (
            <Button variant="ghost" block onClick={() => setMode('void')}>
              Ho restituito i soldi: annulla incasso
            </Button>
          )}
          {paid && !isAdmin && <p className="text-xs text-muted">Un incasso registrato per errore lo elimina solo il gestore.</p>}
        </div>
      )}
    </Sheet>
  )
}

// Registrazione di più voci in una volta: uno o più abbonamenti + quota iscrizione, prodotti e voci libere.
// Ogni voce resta un incasso separato (contabilità e storno come prima), il totale si somma qui.
const toCents = (s: string) => Math.round(Number((s || '0').replace(',', '.')) * 100)
const toEuro = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const ENROLL_FEE = 3000 // quota iscrizione una tantum

function NewMembershipSheet({ open, onClose, c, onSaved }: { open: boolean; onClose: () => void; c: Profile; onSaved: () => void }) {
  const { isFront, profile } = useAuth()
  const { data: plans } = useAsync(async () => {
    const { data } = await supabase.from('plans').select('*').eq('is_active', true).order('sort')
    return (data as Plan[]) ?? []
  })
  const { data: products } = useAsync(async () => {
    if (!isFront) return []
    const { data } = await supabase.from('products').select('*').eq('is_active', true).order('category').order('name')
    return (data as Product[]) ?? []
  }, [isFront])
  const [planPrice, setPlanPrice] = useState<Record<string, string>>({}) // piani scelti → prezzo
  const [fee, setFee] = useState<string | null>(null) // quota iscrizione scelta → prezzo
  const [qty, setQty] = useState<Record<string, number>>({}) // prodotti → quantità
  const [extras, setExtras] = useState<{ desc: string; price: string }[]>([])
  const [start, setStart] = useState(isoDate())
  const [code, setCode] = useState('')
  const [paid, setPaid] = useState(true)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [busy, setBusy] = useState(false)
  const chosen = (plans ?? []).filter((p) => p.id in planPrice)
  const chosenProducts = (products ?? []).filter((p) => (qty[p.id] ?? 0) > 0)
  const total =
    chosen.reduce((s, p) => s + toCents(planPrice[p.id]), 0) +
    (fee !== null ? toCents(fee) : 0) +
    chosenProducts.reduce((s, p) => s + p.price_cents * qty[p.id], 0) +
    extras.reduce((s, x) => s + toCents(x.price), 0)

  function reset() {
    setPlanPrice({})
    setFee(null)
    setQty({})
    setExtras([])
    setCode('')
    setStart(isoDate())
  }
  function togglePlan(p: Plan) {
    setPlanPrice((x) => {
      const n = { ...x }
      if (p.id in n) delete n[p.id]
      else n[p.id] = toEuro(p.price_cents)
      return n
    })
  }
  const setQ = (id: string, v: number) => setQty((x) => ({ ...x, [id]: Math.max(0, Math.min(99, v)) }))

  async function applyCode() {
    if (!code || !chosen.length) return toast.error('Scegli prima un abbonamento')
    const { data } = await supabase.from('discount_codes').select('*').eq('code', code.trim().toUpperCase()).eq('is_active', true).maybeSingle()
    if (!data || (data.valid_until && data.valid_until < isoDate())) return toast.error('Codice non valido o scaduto')
    setPlanPrice((x) => {
      const n = { ...x }
      for (const p of chosen) n[p.id] = toEuro(data.percent ? Math.round(p.price_cents * (1 - data.percent / 100)) : Math.max(0, p.price_cents - (data.amount_cents ?? 0)))
      return n
    })
    toast.success(`Sconto applicato: ${data.percent ? `${data.percent}%` : euro(data.amount_cents)}`)
  }

  async function save() {
    const lines = chosen.length + (fee !== null ? 1 : 0) + chosenProducts.length + extras.length
    if (!lines) return toast.error('Scegli almeno una voce')
    const bad = [...chosen.map((p) => planPrice[p.id]), ...(fee !== null ? [fee] : []), ...extras.map((x) => x.price)].some((v) => !Number.isFinite(toCents(v)) || toCents(v) < 0)
    if (bad || extras.some((x) => !x.desc.trim() || !toCents(x.price))) return toast.error('Controlla descrizioni e importi')
    setBusy(true)
    const now = new Date().toISOString()
    const pay = (description: string, cents: number, membership_id: string | null = null) =>
      supabase.from('payments').insert({ user_id: c.id, membership_id, description, amount_cents: cents, method, status: paid ? 'paid' : 'pending', paid_at: paid ? now : null, due_date: paid ? null : start })
    let done = 0
    const fail = (e: unknown) => {
      setBusy(false)
      toast.error(`${errMsg(e)}${done ? ` (${done} voci già registrate: controlla qui sotto prima di riprovare)` : ''}`)
      if (done) onSaved()
    }
    for (const p of chosen) {
      const cents = toCents(planPrice[p.id])
      const { data: m, error } = await supabase.from('memberships').insert({ user_id: c.id, plan_id: p.id, plan_name: p.name, start_date: start, price_cents: cents, discount_code: code || null }).select().single()
      if (error) return fail(error)
      const r = await pay(p.name, cents, m.id)
      if (r.error) return fail(r.error)
      done++
      await supabase.from('notifications').insert({ user_id: c.id, title: 'Abbonamento attivato', body: `${p.name} dal ${fmtDate(start)}${m.end_date ? `, valido fino al ${fmtDate(m.end_date)}` : ''}. Buon allenamento!`, kind: 'membership', link: '/app/abbonamento' })
    }
    if (fee !== null) {
      const r = await pay('Quota iscrizione', toCents(fee))
      if (r.error) return fail(r.error)
      done++
    }
    for (const x of extras) {
      const r = await pay(x.desc.trim().slice(0, 120), toCents(x.price))
      if (r.error) return fail(r.error)
      done++
    }
    for (const p of chosenProducts) {
      const q = qty[p.id]
      // pagato: è una vendita (magazzino e incassi come dalla pagina Prodotti); da pagare: resta un pagamento in sospeso
      const r = paid
        ? await supabase.from('sales').insert({ product_id: p.id, product_name: p.name, quantity: q, total_cents: p.price_cents * q, user_id: c.id, method, created_by: profile!.id })
        : await pay(`${p.name}${q > 1 ? ` ×${q}` : ''}`, p.price_cents * q)
      if (r.error) return fail(r.error)
      await supabase.from('products').update({ stock: Math.max(0, p.stock - q) }).eq('id', p.id)
      done++
    }
    setBusy(false)
    toast.success(`${done === 1 ? 'Registrata 1 voce' : `Registrate ${done} voci`} · ${euro(total)}`)
    reset()
    onSaved()
    onClose()
  }

  const chip = (on: boolean) => `flex items-center justify-between rounded-2xl border p-3 text-left transition ${on ? 'border-gold bg-gold/10' : 'border-line'}`
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Nuovo abbonamento"
      footer={
        <Button block size="lg" loading={busy} onClick={save}>
          Registra{total > 0 ? ` · ${euro(total)}` : ''}
        </Button>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-muted">Puoi scegliere più voci insieme: il totale si somma in fondo.</p>
        <div className="grid gap-2">
          {(plans ?? []).map((p) => (
            <button key={p.id} type="button" aria-pressed={p.id in planPrice} onClick={() => togglePlan(p)} className={chip(p.id in planPrice)}>
              <div>
                <div className="font-semibold">{p.name}</div>
                <div className="text-xs text-muted">
                  {p.kind === 'entries' ? `${p.entries} ingressi` : `${p.duration_days} giorni`}
                  {p.kind === 'entries' && p.duration_days ? ` · valido ${p.duration_days % 7 ? `${p.duration_days} giorni` : `${p.duration_days / 7} settimane`}` : ''}
                </div>
              </div>
              <div className="font-display text-2xl">{euro(p.price_cents)}</div>
            </button>
          ))}
          <button type="button" aria-pressed={fee !== null} onClick={() => setFee(fee === null ? toEuro(ENROLL_FEE) : null)} className={chip(fee !== null)}>
            <div>
              <div className="font-semibold">Quota iscrizione</div>
              <div className="text-xs text-muted">Una tantum</div>
            </div>
            <div className="font-display text-2xl">{euro(ENROLL_FEE)}</div>
          </button>
        </div>

        {!!products?.length && (
          <div>
            <div className="mb-1 text-sm font-semibold">Prodotti</div>
            <div className="space-y-1">
              {products.map((p) => (
                <div key={p.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {p.name} <span className="text-muted">· {euro(p.price_cents)}</span>
                  </span>
                  <Button size="sm" variant="ghost" aria-label={`Togli ${p.name}`} onClick={() => setQ(p.id, (qty[p.id] ?? 0) - 1)} disabled={!qty[p.id]}>
                    −
                  </Button>
                  <span className="w-5 text-center tabular-nums">{qty[p.id] ?? 0}</span>
                  <Button size="sm" variant="ghost" aria-label={`Aggiungi ${p.name}`} onClick={() => setQ(p.id, (qty[p.id] ?? 0) + 1)}>
                    +
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}

        {extras.map((x, i) => (
          <div key={i} className="flex items-end gap-2">
            <div className="flex-1">
              <Field label="Voce">
              <Input value={x.desc} maxLength={120} placeholder="Es. Personal x5, Guantoni" onChange={(e) => setExtras(extras.map((y, j) => (j === i ? { ...y, desc: e.target.value } : y)))} />
              </Field>
            </div>
            <div className="w-24">
              <Field label="€">
                <Input aria-label={`Importo voce ${i + 1} in euro`} inputMode="decimal" value={x.price} onChange={(e) => setExtras(extras.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)))} />
              </Field>
            </div>
            <button type="button" aria-label="Togli voce" onClick={() => setExtras(extras.filter((_, j) => j !== i))} className="mb-3 text-muted hover:text-danger">
              <Trash2 className="size-4" />
            </button>
          </div>
        ))}
        <Button size="sm" variant="outline" icon={<Plus className="size-3.5" />} onClick={() => setExtras([...extras, { desc: '', price: '' }])}>
          Altra voce
        </Button>

        {(chosen.length > 0 || fee !== null) && (
          <div className="space-y-2 rounded-2xl bg-white/5 p-3">
            <div className="text-xs text-muted">Prezzi (modificabili)</div>
            {chosen.map((p) => (
              <div key={p.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <div className="w-28 shrink-0">
                  <Input aria-label={`Prezzo ${p.name} in euro`} inputMode="decimal" value={planPrice[p.id]} onChange={(e) => setPlanPrice({ ...planPrice, [p.id]: e.target.value })} />
                </div>
              </div>
            ))}
            {fee !== null && (
              <div className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1">Quota iscrizione</span>
                <div className="w-28 shrink-0">
                  <Input aria-label="Prezzo quota iscrizione in euro" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between border-t border-line pt-3">
          <span className="font-semibold">Totale</span>
          <span className="font-display text-3xl text-gold">{euro(total)}</span>
        </div>

        {chosen.length > 0 && (
          <>
            <Field label="Inizio abbonamento" hint="La scadenza si calcola da qui, più i giorni di chiusura della palestra">
              <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="Codice sconto">
              <div className="flex gap-2">
                <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
                <Button variant="outline" className="shrink-0" onClick={applyCode}>
                  Applica
                </Button>
              </div>
            </Field>
          </>
        )}
        <Toggle label="Già pagato" desc="Altrimenti ogni voce resta come pagamento in sospeso" checked={paid} onChange={setPaid} />
        {paid && (
          <Field label="Metodo">
            <Select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
              {Object.entries(methodLabel).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
    </Sheet>
  )
}

function PaymentSheet({ target, onClose, c, onSaved }: { target: Membership | null | 'free'; onClose: () => void; c: Profile; onSaved: () => void }) {
  const m = target && target !== 'free' ? target : null
  const [desc, setDesc] = useState('')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [paid, setPaid] = useState(true)
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    const cents = Math.round(Number(amount.replace(',', '.')) * 100)
    if (!cents) return toast.error('Importo non valido')
    setBusy(true)
    const { error } = await supabase.from('payments').insert({ user_id: c.id, membership_id: m?.id ?? null, description: desc || m?.plan_name || 'Pagamento', amount_cents: cents, method, status: paid ? 'paid' : 'pending', paid_at: paid ? new Date().toISOString() : null, due_date: paid ? null : due || null })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    toast.success(paid ? 'Incasso registrato' : 'Rata registrata')
    setAmount('')
    setDesc('')
    onSaved()
    onClose()
  }
  return (
    <Sheet open={!!target} onClose={onClose} title="Registra pagamento" footer={<Button block size="lg" loading={busy} onClick={save}>Salva</Button>}>
      <div className="space-y-3">
        <Field label="Descrizione">
          <Input value={desc} placeholder={m?.plan_name ?? 'Es. Rata 2/3, Personal x5, Iscrizione'} onChange={(e) => setDesc(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Importo €">
            <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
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
        <Toggle label="Incassato ora" desc="Disattiva per registrare una rata futura con scadenza" checked={paid} onChange={setPaid} />
        {!paid && (
          <Field label="Scadenza rata">
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
        )}
      </div>
    </Sheet>
  )
}

function SuspendSheet({ m, onClose, onSaved }: { m: Membership | null; onClose: () => void; onSaved: () => void }) {
  const [from, setFrom] = useState(isoDate())
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('Infortunio')
  async function save() {
    if (!m || !to) return toast.error('Scegli le date')
    const { error } = await supabase.from('memberships').update({ status: 'suspended', suspended_from: from, suspended_to: to, notes: reason }).eq('id', m.id)
    if (error) return toast.error(errMsg(error))
    toast.success('Abbonamento sospeso: la scadenza è stata allungata')
    onSaved()
    onClose()
  }
  return (
    <Sheet open={!!m} onClose={onClose} title="Sospendi" footer={<Button block size="lg" onClick={save}>Sospendi abbonamento</Button>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Dal">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label="Al">
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <Field label="Motivo">
          <Select value={reason} onChange={(e) => setReason(e.target.value)}>
            <option>Infortunio</option>
            <option>Vacanza</option>
            <option>Motivi di lavoro</option>
            <option>Altro</option>
          </Select>
        </Field>
        <p className="text-xs text-muted">I giorni di sospensione vengono aggiunti automaticamente alla scadenza.</p>
      </div>
    </Sheet>
  )
}

/* ---------- SCHEDE ---------- */
function PlansTab({ c }: { c: Profile }) {
  const { profile } = useAuth()
  const [editing, setEditing] = useState<WorkoutPlan | 'new' | null>(null)
  const [fromTpl, setFromTpl] = useState(false)
  const { data, reload } = useAsync(async () => {
    const { data } = await supabase.from('workout_plans').select('*, workout_plan_items(*)').eq('user_id', c.id).order('created_at', { ascending: false })
    return (data as WorkoutPlan[]) ?? []
  }, [c.id])
  const { data: tpls } = useAsync(async () => {
    const { data } = await supabase.from('workout_plans').select('*, workout_plan_items(*)').eq('is_template', true).order('title')
    return (data as WorkoutPlan[]) ?? []
  })

  async function assign(t: WorkoutPlan) {
    const start = isoDate()
    const { data: p, error } = await supabase
      .from('workout_plans')
      .insert({ user_id: c.id, title: t.title, goal: t.goal, notes: t.notes, days: t.days ?? [], period: t.period, sheet: t.sheet ?? null, starts_on: start, ends_on: periodEnd(t.period, start), created_by: profile!.id })
      .select()
      .single()
    if (error) return toast.error(errMsg(error))
    const items = (t.workout_plan_items ?? []).map(({ id: _id, plan_id: _p, ...rest }) => ({ ...rest, plan_id: p.id }))
    if (items.length) await supabase.from('workout_plan_items').insert(items)
    toast.success('Scheda assegnata: il cliente riceve una notifica')
    setFromTpl(false)
    reload()
  }

  if (editing) return <PlanEditor plan={editing === 'new' ? null : editing} userId={c.id} onDone={() => { setEditing(null); reload() }} />

  return (
    <div>
      <div className="flex gap-2">
        <Button block icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
          Nuova scheda
        </Button>
        <Button variant="outline" icon={<ClipboardList className="size-4" />} onClick={() => setFromTpl(true)}>
          Da modello
        </Button>
      </div>
      <div className="mt-4 space-y-2">
        {(data ?? []).length === 0 && <Empty icon={<ClipboardList className="size-7" />} title="Nessuna scheda" text="Crea una scheda o parti da un modello." />}
        {(data ?? []).map((p) => (
          <button key={p.id} onClick={() => setEditing(p)} className="card flex w-full items-center gap-3 p-4 text-left">
            <div className="flex-1">
              <div className="font-semibold">{p.title}</div>
              <div className="text-xs text-muted">
                {p.workout_plan_items?.length ?? 0} esercizi · dal {fmtDate(p.starts_on)}
              </div>
            </div>
            <Badge tone={p.is_active ? 'green' : 'gray'}>{p.is_active ? 'Attiva' : 'Archiviata'}</Badge>
          </button>
        ))}
      </div>
      <Sheet open={fromTpl} onClose={() => setFromTpl(false)} title="Scegli un modello">
        <div className="space-y-2">
          {(tpls ?? []).length === 0 && <p className="text-sm text-muted">Nessun modello. Creane uno in "Schede ed esercizi".</p>}
          {(tpls ?? []).map((t) => (
            <button key={t.id} onClick={() => assign(t)} className="card flex w-full items-center justify-between p-4 text-left">
              <div>
                <div className="font-semibold">{t.title}</div>
                <div className="text-xs text-muted">
                  {t.goal} · {t.workout_plan_items?.length ?? 0} esercizi
                </div>
              </div>
              <Plus className="size-5 text-gold" />
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  )
}

/* ---------- MISURE ---------- */
function MeasuresTab({ c }: { c: Profile }) {
  const [open, setOpen] = useState(false)
  const [k, setK] = useState(0)
  return (
    <div>
      <Button block icon={<Plus className="size-4" />} onClick={() => setOpen(true)}>
        Nuova misurazione
      </Button>
      <div className="mt-2" key={k}>
        <ProgressTab userId={c.id} readOnly />
        <div className="mt-4">
          <BadgesGrid userId={c.id} />
        </div>
      </div>
      <MeasureSheet open={open} onClose={() => setOpen(false)} userId={c.id} onSaved={() => setK(k + 1)} />
    </div>
  )
}

/* ---------- DIARIO ---------- */
function DiaryTab({ c }: { c: Profile }) {
  const { data, loading } = useAsync(async () => {
    const [lg, pr] = await Promise.all([
      supabase.from('workout_logs').select('*').eq('user_id', c.id).order('performed_on', { ascending: false }).order('exercise_name').order('set_number').limit(600),
      supabase.from('personal_records').select('exercise_key, achieved_on').eq('user_id', c.id),
    ])
    return { logs: (lg.data as WorkoutLog[]) ?? [], records: new Set(((pr.data as { exercise_key: string; achieved_on: string }[]) ?? []).map((r) => `${r.exercise_key}|${r.achieved_on}`)) }
  }, [c.id])
  if (loading || !data) return <Loading />
  if (!data.logs.length) return <Empty icon={<ClipboardList className="size-7" />} title="Diario vuoto" text="Quando il cliente segna pesi e ripetizioni sulla scheda li vedi qui, giorno per giorno." />
  const days = new Map<string, Map<string, WorkoutLog[]>>()
  data.logs.forEach((l) => {
    const d = days.get(l.performed_on) ?? new Map<string, WorkoutLog[]>()
    d.set(l.exercise_name, [...(d.get(l.exercise_name) ?? []), l])
    days.set(l.performed_on, d)
  })
  const week = [...days.keys()].filter((d) => new Date(d) > new Date(Date.now() - 7 * 86400000)).length
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <div className="label">Allenamenti segnati</div>
          <div className="font-display text-4xl">{days.size}</div>
        </div>
        <div className="card p-4">
          <div className="label">Ultimi 7 giorni</div>
          <div className="font-display text-4xl">{week}</div>
        </div>
      </div>
      {[...days.entries()].map(([d, exs]) => (
        <Card key={d} className="p-0">
          <div className="border-b border-line/50 px-3 py-2 text-sm font-semibold capitalize">{fmtDate(d, 'EEEE d MMMM')}</div>
          <div className="divide-y divide-line/30">
            {[...exs.entries()].map(([name, ls]) => {
              const pr = data.records.has(`${name.trim().toLowerCase()}|${d}`)
              const note = ls.find((l) => l.note)?.note
              return (
                <div key={name} className="px-3 py-2">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="flex-1 font-medium">{name}</span>
                    {pr && <Badge tone="gold">Record</Badge>}
                  </div>
                  <div className="mt-0.5 text-sm tabular-nums text-cream/80">{ls.map((l) => `${l.weight_kg ?? '–'} kg × ${l.reps ?? '–'}`).join('   ')}</div>
                  {note && <div className="mt-1 text-xs text-gold/90">“{note}”</div>}
                </div>
              )
            })}
          </div>
        </Card>
      ))}
    </div>
  )
}

/* ---------- PRESENZE ---------- */
const visitLabel: Record<string, string> = { booked: 'Prenotato', attended: 'Venuto', cancelled: 'Annullato' }
function AttendanceTab({ c }: { c: Profile }) {
  const { data, loading, reload } = useAsync(async () => {
    const [ci, bk, vb] = await Promise.all([
      supabase.from('checkins').select('*').eq('user_id', c.id).order('checked_at', { ascending: false }).limit(60),
      supabase.from('bookings').select('status, created_at, sessions(title, starts_at)').eq('user_id', c.id).order('created_at', { ascending: false }).limit(40),
      supabase.from('visit_bookings').select('id, day, start_time, note, status').eq('user_id', c.id).gte('day', isoDate(new Date(Date.now() - 30 * 86400000))).order('day', { ascending: false }).limit(20),
    ])
    return {
      checkins: (ci.data as CheckinRow[]) ?? [],
      bookings: (bk.data as unknown as { status: string; sessions: { title: string; starts_at: string } | null }[]) ?? [],
      visits: (vb.data as { id: string; day: string; start_time: string; note: string | null; status: string }[]) ?? [],
    }
  }, [c.id])
  if (!data) return <Loading />
  const month = data.checkins.filter((x) => x.allowed && !x.cancelled_at && new Date(x.checked_at) > new Date(Date.now() - 30 * 86400000)).length
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <div className="label">Ingressi 30 gg</div>
          <div className="font-display text-4xl">{month}</div>
        </div>
        <div className="card p-4">
          <div className="label">Ultimo ingresso</div>
          <div className="mt-1 font-semibold">{data.checkins.find((x) => x.allowed) ? fmtRelative(data.checkins.find((x) => x.allowed)!.checked_at) : 'Mai'}</div>
        </div>
      </div>
      <SectionTitle>
        <span className="flex items-center gap-2">
          <CalendarCheck className="size-5 text-gold" /> Prenotazioni
        </span>
      </SectionTitle>
      <div className="space-y-1.5">
        {data.bookings.map((b, i) => (
          <div key={i} className="flex items-center justify-between rounded-xl bg-surface/50 px-3 py-2 text-sm">
            <span>
              {b.sessions?.title} <span className="text-muted">· {fmtDate(b.sessions?.starts_at, 'd MMM HH:mm')}</span>
            </span>
            <Badge tone={b.status === 'attended' ? 'green' : b.status === 'no_show' ? 'red' : 'gray'}>{bookingLabel[b.status]}</Badge>
          </div>
        ))}
      </div>
      {data.visits.length > 0 && (
        <>
          <SectionTitle>Fasce prenotate</SectionTitle>
          <div className="space-y-1.5">
            {data.visits.map((v) => (
              <div key={v.id} className="flex items-center justify-between rounded-xl bg-surface/50 px-3 py-2 text-sm">
                <span>
                  {fmtDate(v.day, 'EEE d MMM')} · {v.start_time.slice(0, 5)}
                  {v.note && <span className="text-muted"> · {v.note}</span>}
                </span>
                <Badge tone={v.status === 'attended' ? 'green' : v.status === 'cancelled' ? 'gray' : 'gold'}>{visitLabel[v.status] ?? v.status}</Badge>
              </div>
            ))}
          </div>
        </>
      )}
      <SectionTitle>Ingressi</SectionTitle>
      <div className="mb-3">
        <StaffEntryButton userId={c.id} onDone={reload} />
      </div>
      {loading && <p className="mb-2 text-xs text-muted">Aggiorno…</p>}
      <CheckinList rows={data.checkins} onChanged={reload} />
    </div>
  )
}

/* ---------- CLIENTE SENZA APP ---------- */
// Solo il gestore: elimina l'account (cliente, staff o cliente senza app). Il controllo vero è nel server.
function DeleteAccountBox({ c, onDeleted }: { c: Profile; onDeleted: () => void }) {
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  async function del() {
    setBusy(true)
    const { data } = await supabase.auth.getSession()
    const res = await fetch(`${SUPABASE_URL}/functions/v1/delete-account`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session?.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: c.id }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(j.error ?? "Impossibile eliminare l'account")
    toast.success(`Account di ${fullName(c)} eliminato`)
    setOpen(false)
    onDeleted()
  }
  return (
    <>
      <Button variant="danger" block icon={<Trash2 className="size-4" />} onClick={() => { setConfirm(''); setOpen(true) }}>
        Elimina account
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={`Elimina ${fullName(c)}`}
        footer={
          <Button variant="danger" block size="lg" loading={busy} disabled={confirm !== 'ELIMINA'} onClick={del}>
            Elimina definitivamente
          </Button>
        }
      >
        <p className="text-sm text-cream/80">
          {c.offline ? 'Verrà cancellata per sempre la sua scheda' : 'Verranno cancellati per sempre il suo accesso all\'app, il profilo'}
          , schede, tessere, ingressi, progressi, foto, prenotazioni e messaggi. Non si può annullare.
        </p>
        <p className="mt-2 text-sm text-cream/80">I pagamenti già incassati restano nella contabilità con il suo nome, come richiesto dalla legge.</p>
        {c.role !== 'client' && <p className="mt-2 text-sm text-cream/80">Se vuoi solo togliergli l'accesso per un po', usa "Account attivo" qui sopra.</p>}
        <Field label='Scrivi "ELIMINA" per confermare'>
          <Input value={confirm} onChange={(e) => setConfirm(e.target.value.toUpperCase())} />
        </Field>
      </Sheet>
    </>
  )
}

// Segnato dallo staff, senza accesso all'app. "Invita all'app" crea l'account (in attesa) e manda l'email:
// approvandolo dalle iscrizioni, l'account si unisce a questa scheda e la persona ritrova tutto.
function OfflineBox({ c, canInvite, canMerge }: { c: Profile; canInvite: boolean; canMerge: boolean }) {
  const [busy, setBusy] = useState(false)
  const [merging, setMerging] = useState(false)
  async function invite() {
    if (!c.email) return toast.error("Scrivi prima la sua email nella scheda e salva")
    setBusy(true)
    const { data } = await supabase.auth.getSession()
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-create-user`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${data.session?.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: c.email, first_name: c.first_name, last_name: c.last_name, phone: c.phone ?? '', role: 'client', redirect_to: `${window.location.origin}/nuova-password` }),
    })
    const j = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok) return toast.error(/già un account/.test(j.error ?? '') ? 'Si è già iscritto: approvalo dalle iscrizioni da approvare in dashboard' : (j.error ?? "Errore nell'invio"))
    toast.success("Invito inviato. Quando ha scelto la password, approvalo dalla dashboard: ritroverà tutti i suoi dati")
  }
  return (
    <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-sm">
      {c.offline && <Badge tone="gray">Senza app</Badge>}
      {canInvite && (
        <Button size="sm" variant="ghost" loading={busy} icon={<Send className="size-4" />} onClick={invite}>
          Invita all'app
        </Button>
      )}
      {canMerge && (
        <Button size="sm" variant="ghost" icon={<Users className="size-4" />} onClick={() => setMerging(true)}>
          Unisci con un doppione
        </Button>
      )}
      {merging && <MergeSheet c={c} onClose={() => setMerging(false)} />}
    </div>
  )
}

// Solo il gestore: unisce due schede della stessa persona (doppioni). Tutto passa alla scheda che resta.
// Resta sempre l'account dell'app; tra due schede senza app resta questa. Due account dell'app non si uniscono.
function MergeSheet({ c, onClose }: { c: Profile; onClose: () => void }) {
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const { data: others } = useAsync(async () => {
    const { data } = await supabase.from('profiles').select('id, first_name, last_name, email, phone, birth_date, approval_status, offline').eq('role', 'client').neq('approval_status', 'rejected').neq('id', c.id).order('first_name')
    return (data as Pick<Profile, 'id' | 'first_name' | 'last_name' | 'email' | 'phone' | 'birth_date' | 'approval_status' | 'offline'>[]) ?? []
  })
  const hints = findMatches(c, others ?? [])
  const s = q.trim().toLowerCase()
  const list = s ? (others ?? []).filter((x) => `${fullName(x)} ${x.email ?? ''} ${x.phone ?? ''}`.toLowerCase().includes(s)).slice(0, 10).map((x) => ({ x, why: [] as string[] })) : hints
  async function merge(x: Pick<Profile, 'id' | 'first_name' | 'last_name' | 'offline'>) {
    const keep = !x.offline ? x : c
    const drop = keep.id === c.id ? x : c
    if (!confirm(`Unire ${fullName(drop)} dentro ${fullName(keep)}${keep.offline ? '' : " (l'account dell'app)"}?\n\nTessere, abbonamenti, pagamenti, ingressi, schede, misure e note passano a ${fullName(keep)} e l'altra scheda sparisce. Non si può annullare.`)) return
    setBusy(true)
    const { data, error } = await supabase.rpc('merge_clients', { p_keep: keep.id, p_drop: drop.id })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    toast.success(`Fatto: tutto è su ${fullName(keep)}`)
    onClose()
    nav(`/staff/clienti/${data ?? keep.id}`, { replace: true })
  }
  return (
    <Sheet open onClose={onClose} title={`Unisci ${fullName(c)}`}>
      <p className="text-sm text-muted">Scegli l'altra scheda della stessa persona. Tutti i dati finiscono su una sola scheda: resta quella con l'app, altrimenti questa.</p>
      <Field label="Cerca per nome, email o telefono">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Es. Rossi" />
      </Field>
      {!s && <p className="mb-2 text-xs font-semibold text-muted">{hints.length ? 'Possibili doppioni' : 'Nessun doppione evidente: cerca per nome'}</p>}
      <div className="space-y-2">
        {list.map(({ x, why }) => {
          const bothApp = !x.offline && !c.offline
          return (
            <button key={x.id} type="button" disabled={busy || bothApp} onClick={() => merge(x)} className="card flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-white/5 disabled:opacity-50">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{fullName(x)}</span>
                <span className="block truncate text-xs text-muted">
                  {[x.offline ? 'senza app' : 'con app', x.email, x.phone, why.join(', '), x.approval_status === 'pending' && 'iscrizione da approvare', bothApp && 'due account dell\'app: elimina quello che non usa'].filter(Boolean).join(' · ')}
                </span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted" />
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}
