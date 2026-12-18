import { History, Minus, Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Empty, Field, Input, Loading, SectionTitle, Segmented, Select, Sheet, Textarea, Toggle } from '../../components/ui'
import { StaffEntryButton } from '../../components/Entries'
import { ExpiryBadge } from '../../components/ExpiryBadge'
import { useAuth } from '../../context/AuthContext'
import { cardCount, euro, fmtDate, isoDate } from '../../lib/format'
import { useAsync } from '../../lib/hooks'
import { errMsg, supabase } from '../../lib/supabase'
import type { ManualCard } from '../../lib/types'

// Tessere ingressi scritte dallo staff: una griglia libera per cliente (con o senza app), pagata o no
// a prescindere da quando finisce. Si vedono nella scheda del cliente, scheda "Tessere".

const MAX = { rows: 100, cols: 12, cell: 60 }
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v) || min))
const numOrNull = (s: string) => {
  const n = Number(s.replace(',', '.'))
  return s.trim() === '' || !Number.isFinite(n) ? null : n
}

/* ================= VALIDITÀ ================= */

// Carnet 12 ingressi = 5 settimane, 24 = 9 settimane dalla data di inizio; il server allunga la scadenza
// di un giorno per ogni chiusura della palestra nel periodo (domeniche escluse, sono già chiuse).
const VALIDITY: { days: number | null; label: string }[] = [
  { days: null, label: 'Nessuna scadenza' },
  { days: 35, label: '5 settimane (carnet 12)' },
  { days: 63, label: '9 settimane (carnet 24)' },
]
const daysFor = (entries: number) => (entries === 12 ? 35 : entries === 24 ? 63 : null)

function ValiditySelect({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const opts = VALIDITY.some((o) => o.days === value) ? VALIDITY : [...VALIDITY, { days: value, label: `${value} giorni` }]
  return (
    <Select value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      {opts.map((o) => (
        <option key={o.days ?? 0} value={o.days ?? ''}>
          {o.label}
        </option>
      ))}
    </Select>
  )
}

/* ================= TESSERE DEL CLIENTE ================= */

export default function CardsTab({ userId }: { userId: string }) {
  const { isFront, isAdmin } = useAuth()
  const [newCard, setNewCard] = useState(false)
  const { data, loading, reload } = useAsync(async () => {
    const { data, error } = await supabase.from('manual_cards').select('*').eq('user_id', userId).order('created_at', { ascending: false })
    if (error) throw error
    return (data as ManualCard[]) ?? []
  }, [userId])
  // gli ingressi col QR scrivono sulla tessera dal server: rileggo quando si torna su questa pagina
  useEffect(() => {
    const onShow = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [reload])

  return (
    <div>
      <SectionTitle
        action={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setNewCard(true)}>
            Nuova tessera
          </Button>
        }
      >
        Tessere ingressi
      </SectionTitle>
      {loading && !data ? (
        <Loading rows={2} />
      ) : !data?.length ? (
        <Empty title="Nessuna tessera" text="Crea una tessera e scegli righe e colonne come preferisci." />
      ) : (
        <div className="space-y-4">
          <div className="card p-4">
            <p className="mb-3 text-sm text-muted">
              L'ingresso si segna da solo quando il cliente inquadra il QR all'ingresso. Per chi non usa l'app segnalo qui: data e ora vanno nella prima casella libera della tessera aperta più recente.
            </p>
            <StaffEntryButton userId={userId} onDone={reload} />
          </div>
          {data.map((k) => (
            <CardEditor key={`${k.id}:${k.updated_at}`} card={k} canDelete={isFront} canRestore={isAdmin} onDeleted={reload} onRestored={reload} />
          ))}
        </div>
      )}
      {isAdmin && data && <DeletedCards userId={userId} current={data} onRestored={reload} />}
      <NewCardSheet open={newCard} onClose={() => setNewCard(false)} userId={userId} onSaved={reload} />
    </div>
  )
}

/* ================= NUOVA TESSERA ================= */

const ROW_HEADER = ['Data', 'Tipo', 'Note']

function NewCardSheet({ open, onClose, userId, onSaved }: { open: boolean; onClose: () => void; userId: string; onSaved: () => void }) {
  const [layout, setLayout] = useState<ManualCard['layout']>('rows')
  const [title, setTitle] = useState('Tessera ingressi')
  const [rows, setRows] = useState(12)
  const [cols, setCols] = useState(3)
  const [busy, setBusy] = useState(false)
  const [start, setStart] = useState(isoDate())
  const [valid, setValid] = useState<number | null>(35)
  const total = layout === 'rows' ? rows : rows * cols
  // la validità segue il numero di ingressi (12 → 5 settimane, 24 → 9), finché non la si sceglie a mano
  const [validTouched, setValidTouched] = useState(false)
  useEffect(() => {
    if (!validTouched) setValid(daysFor(total))
  }, [total, validTouched])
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
    const { error } = await supabase.from('manual_cards').insert({ user_id: userId, title: title.trim() || 'Tessera ingressi', layout, cells, starts_on: start || isoDate(), valid_days: valid })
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
        <div className="grid grid-cols-2 gap-3">
          <Field label="Inizio">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Validità">
            <ValiditySelect value={valid} onChange={(v) => { setValidTouched(true); setValid(v) }} />
          </Field>
        </div>
        {valid && <p className="text-xs text-muted">La scadenza si allunga da sola per i giorni di chiusura della palestra.</p>}
      </div>
    </Sheet>
  )
}

/* ================= SALVATAGGIO SENZA PERDERE NULLA ================= */

// Mentre il gestore scrive, un ingresso col QR può segnare una casella sulla stessa tessera.
// Ogni salvataggio controlla la versione (updated_at): se nel frattempo la tessera è cambiata,
// rilegge quella nuova e ci rimette sopra solo le caselle cambiate dal gestore, così non si perde niente.
type Saved = { row: ManualCard; merged: boolean }

function mergeCells(fresh: string[][], base: string[][], mine: string[][]): string[][] {
  const out = fresh.map((r) => [...r])
  const ncols = mine[0]?.length ?? 1
  for (let r = 0; r < Math.min(mine.length, out.length); r++)
    for (let c = 0; c < mine[r].length; c++) if (mine[r][c] !== (base[r]?.[c] ?? '')) out[r][c] = mine[r][c]
  if (mine.length > base.length) out.push(...mine.slice(base.length).map((r) => [...r]))
  // righe tolte dal gestore: le tolgo solo se nessun altro ci ha scritto nel frattempo
  while (mine.length < base.length && out.length > mine.length && JSON.stringify(out[out.length - 1]) === JSON.stringify(base[out.length - 1] ?? null)) out.pop()
  // colonne aggiunte o tolte dal gestore: tutte le righe come le sue
  return out.map((r) => (r.length < ncols ? [...r, ...Array(ncols - r.length).fill('')] : r.slice(0, ncols)))
}

async function saveCard(id: string, version: string, base: Draft, diff: Partial<Draft>): Promise<Saved> {
  let ver = version
  let body = diff
  let merged = false
  for (let i = 0; i < 3; i++) {
    const { data, error } = await supabase.from('manual_cards').update(body).eq('id', id).eq('updated_at', ver).select('*')
    if (error) throw error
    if (data?.length) return { row: data[0] as ManualCard, merged }
    const { data: fresh, error: e2 } = await supabase.from('manual_cards').select('*').eq('id', id).maybeSingle()
    if (e2) throw e2
    if (!fresh) throw new Error('La tessera è stata eliminata da un altro dispositivo')
    const f = fresh as ManualCard
    body = { ...diff, ...(diff.cells ? { cells: mergeCells(f.cells, base.cells, diff.cells) } : {}) }
    ver = f.updated_at
    merged = true
  }
  throw new Error('La tessera continua a cambiare: riprova tra un attimo')
}

/* ================= TESSERA ================= */

type Draft = Pick<ManualCard, 'title' | 'cells' | 'completed' | 'paid' | 'paid_on' | 'amount_cents' | 'notes' | 'starts_on' | 'valid_days'>

function CardEditor({ card, canDelete, canRestore, onDeleted, onRestored }: { card: ManualCard; canDelete: boolean; canRestore: boolean; onDeleted: () => void; onRestored: () => void }) {
  const [history, setHistory] = useState(false)
  const [d, setD] = useState<Draft>({ title: card.title, cells: card.cells, completed: card.completed, paid: card.paid, paid_on: card.paid_on, amount_cents: card.amount_cents, notes: card.notes, starts_on: card.starts_on, valid_days: card.valid_days })
  const [expires, setExpires] = useState(card.expires_on)
  const [amount, setAmount] = useState(card.amount_cents != null ? String(card.amount_cents / 100).replace('.', ',') : '')
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved')
  const first = useRef(true)
  const boxes = card.layout === 'boxes'
  const n = cardCount({ layout: card.layout, cells: d.cells })
  const ncols = d.cells[0]?.length ?? 1

  // salvataggio automatico poco dopo l'ultima modifica; se si esce dalla pagina prima, salva subito
  const pending = useRef<Partial<Draft> | null>(null)
  const saved = useRef<Draft>(d)
  const version = useRef(card.updated_at)
  const changes = (x: Draft) => Object.fromEntries(Object.entries(x).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(saved.current[k as keyof Draft]))) as Partial<Draft>
  useEffect(() => {
    if (first.current) return void (first.current = false)
    setState('dirty')
    pending.current = changes(d)
    const t = setTimeout(async () => {
      const diff = changes(d)
      pending.current = null
      if (!Object.keys(diff).length) return setState('saved')
      setState('saving')
      try {
        const { row, merged } = await saveCard(card.id, version.current, saved.current, diff)
        version.current = row.updated_at
        setExpires(row.expires_on)
        if (merged) {
          // nel frattempo è arrivato un ingresso: mostro la tessera unita
          const next: Draft = { ...d, cells: row.cells }
          saved.current = next
          setD(next)
          toast.info('Nel frattempo è stato segnato un ingresso: ho unito le tue modifiche, non si è perso niente')
        } else saved.current = d
        setState('saved')
      } catch (e) {
        toast.error(errMsg(e))
        setState('error')
      }
    }, 700)
    return () => clearTimeout(t)
  }, [d, card.id])
  useEffect(
    () => () => {
      if (pending.current && Object.keys(pending.current).length)
        saveCard(card.id, version.current, saved.current, pending.current).catch((e) => toast.error(errMsg(e)))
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
        {expires && !d.completed && <ExpiryBadge date={expires} />}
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
        <div className="grid grid-cols-2 gap-3 pb-2">
          <Field label="Inizio">
            <Input type="date" value={d.starts_on ?? ''} onChange={(e) => e.target.value && patch({ starts_on: e.target.value })} />
          </Field>
          <Field label="Validità" hint={expires ? `Scade il ${fmtDate(expires)}` : undefined}>
            <ValiditySelect value={d.valid_days} onChange={(v) => patch({ valid_days: v })} />
          </Field>
        </div>
        <Toggle checked={d.completed} onChange={(v) => patch({ completed: v })} label="Conclusa" desc="Tutti gli ingressi usati o tessera chiusa" />
        <Field label="Note">
          <Textarea rows={2} maxLength={1000} value={d.notes ?? ''} onChange={(e) => patch({ notes: e.target.value || null })} />
        </Field>
      </div>

      <div className="mt-3 flex items-center justify-between text-xs text-muted">
        <span aria-live="polite">
          {state === 'saving' ? 'Salvataggio…' : state === 'dirty' ? 'Modifiche in corso…' : state === 'error' ? 'Non salvato, riprova' : `Salvata${d.paid && d.amount_cents ? ` · ${euro(d.amount_cents)}` : ''}`}
        </span>
        <span className="flex items-center gap-4">
          {canRestore && (
            <button type="button" onClick={() => setHistory(true)} className="flex items-center gap-1 hover:text-gold">
              <History className="size-3.5" /> Cronologia
            </button>
          )}
          {canDelete && (
            <button type="button" onClick={remove} className="flex items-center gap-1 text-danger">
              <Trash2 className="size-3.5" /> Elimina tessera
            </button>
          )}
        </span>
      </div>
      {history && <CardHistorySheet card={card} onClose={() => setHistory(false)} onRestored={onRestored} />}
    </div>
  )
}

/* ================= CRONOLOGIA E RECUPERO (solo gestore) ================= */

type AuditRow = { id: number; created_at: string; actor_id: string | null; action: string; details: { before?: ManualCard; after?: ManualCard } & Partial<ManualCard> }

// Cosa è cambiato tra due versioni della tessera, in parole semplici
function describe(b: ManualCard, a: ManualCard) {
  const out: string[] = []
  const nb = cardCount(b)
  const na = cardCount(a)
  if (nb.used !== na.used) out.push(na.used > nb.used ? `ingresso segnato (${nb.used} → ${na.used})` : `ingressi ${nb.used} → ${na.used}`)
  else if (JSON.stringify(b.cells) !== JSON.stringify(a.cells)) out.push('caselle modificate')
  if (b.starts_on !== a.starts_on) out.push(`inizio ${fmtDate(b.starts_on)} → ${fmtDate(a.starts_on)}`)
  if (b.valid_days !== a.valid_days) out.push('validità cambiata')
  if (b.expires_on !== a.expires_on && b.starts_on === a.starts_on && b.valid_days === a.valid_days) out.push(`scadenza ${fmtDate(b.expires_on)} → ${fmtDate(a.expires_on)}`)
  if (b.title !== a.title) out.push(`nome "${b.title}" → "${a.title}"`)
  if (b.paid !== a.paid || b.amount_cents !== a.amount_cents || b.paid_on !== a.paid_on) out.push('pagamento')
  if (b.completed !== a.completed) out.push(a.completed ? 'conclusa' : 'riaperta')
  if (b.notes !== a.notes) out.push('note')
  return out.join(' · ') || 'nessun cambiamento visibile'
}

const restorable = (k: ManualCard): Draft => ({ title: k.title, cells: k.cells, completed: k.completed, paid: k.paid, paid_on: k.paid_on, amount_cents: k.amount_cents, notes: k.notes, starts_on: k.starts_on, valid_days: k.valid_days })

function useNames(ids: (string | null)[]) {
  const key = [...new Set(ids.filter(Boolean))].sort().join(',')
  const { data } = useAsync(async () => {
    if (!key) return {} as Record<string, string>
    const { data } = await supabase.from('profiles').select('id, first_name, last_name').in('id', key.split(','))
    return Object.fromEntries((data ?? []).map((p) => [p.id, `${p.first_name} ${p.last_name}`.trim()])) as Record<string, string>
  }, [key])
  return (id: string | null) => (id ? (data?.[id] ?? 'staff') : 'ingresso col QR o sistema')
}

function CardHistorySheet({ card, onClose, onRestored }: { card: ManualCard; onClose: () => void; onRestored: () => void }) {
  const { data, loading } = useAsync(async () => {
    const { data, error } = await supabase.from('audit_log').select('id, created_at, actor_id, action, details').eq('table_name', 'manual_cards').eq('row_id', card.id).order('created_at', { ascending: false }).limit(100)
    if (error) throw error
    return ((data as AuditRow[]) ?? []).filter((x) => x.details?.before && x.details?.after)
  }, [card.id])
  const who = useNames((data ?? []).map((x) => x.actor_id))
  const [busy, setBusy] = useState<number | null>(null)

  async function restore(x: AuditRow) {
    const b = x.details.before!
    if (!confirm(`Riportare la tessera com'era il ${fmtDate(x.created_at, "d MMM yyyy 'alle' HH:mm")}, prima di questa modifica?\n\nInizio ${fmtDate(b.starts_on)}, ingressi ${cardCount(b).used}.\nAnche il ripristino resta in cronologia: si può sempre tornare indietro.`)) return
    setBusy(x.id)
    try {
      const { data: cur, error } = await supabase.from('manual_cards').select('*').eq('id', card.id).single()
      if (error) throw error
      await saveCard(card.id, (cur as ManualCard).updated_at, restorable(cur as ManualCard), restorable(b))
      toast.success('Tessera ripristinata')
      onRestored()
      onClose()
    } catch (e) {
      toast.error(errMsg(e))
    }
    setBusy(null)
  }

  return (
    <Sheet open onClose={onClose} title={`Cronologia: ${card.title}`}>
      <p className="mb-3 text-sm text-muted">Ogni modifica della tessera, anche gli ingressi col QR, resta qui. "Ripristina" la riporta com'era prima di quella modifica.</p>
      {loading ? (
        <Loading rows={3} />
      ) : !data?.length ? (
        <p className="text-sm text-muted">Nessuna modifica registrata finora.</p>
      ) : (
        <ul className="space-y-2">
          {data.map((x) => (
            <li key={x.id} className="rounded-2xl bg-white/5 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{fmtDate(x.created_at, "d MMM yyyy 'alle' HH:mm")}</div>
                  <div className="text-xs text-muted">{who(x.actor_id)}</div>
                </div>
                <Button size="sm" variant="ghost" loading={busy === x.id} onClick={() => restore(x)}>
                  Ripristina
                </Button>
              </div>
              <div className="mt-1">{describe(x.details.before!, x.details.after!)}</div>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

function DeletedCards({ userId, current, onRestored }: { userId: string; current: ManualCard[]; onRestored: () => void }) {
  const { data, reload } = useAsync(async () => {
    const since = new Date(Date.now() - 180 * 86400000).toISOString()
    const { data, error } = await supabase.from('audit_log').select('id, created_at, actor_id, action, details').eq('table_name', 'manual_cards').eq('action', 'delete').eq('details->>user_id', userId).gte('created_at', since).order('created_at', { ascending: false }).limit(20)
    if (error) throw error
    return (data as AuditRow[]) ?? []
  }, [userId, current.map((k) => k.id).join()])  // rileggo quando una tessera viene eliminata o recuperata
  // già recuperata = c'è una tessera con le stesse caselle
  const list = (data ?? []).filter((x) => !current.some((k) => JSON.stringify(k.cells) === JSON.stringify(x.details.cells)))
  const [open, setOpen] = useState(false)
  if (!list.length) return null

  async function recover(x: AuditRow) {
    const k = x.details as ManualCard
    if (!confirm(`Recuperare la tessera "${k.title}" eliminata il ${fmtDate(x.created_at)}?`)) return
    const { error } = await supabase.from('manual_cards').insert({ user_id: userId, layout: k.layout, ...restorable(k) })
    if (error) return toast.error(errMsg(error))
    toast.success('Tessera recuperata')
    reload()
    onRestored()
  }

  return (
    <div className="mt-4 text-sm">
      <button type="button" onClick={() => setOpen(!open)} className="flex items-center gap-1 text-muted hover:text-gold" aria-expanded={open}>
        <History className="size-3.5" /> Tessere eliminate ({list.length})
      </button>
      {open && (
        <ul className="mt-2 space-y-2">
          {list.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-2 rounded-2xl bg-white/5 p-3">
              <span>
                <span className="font-semibold">{x.details.title}</span>
                <span className="block text-xs text-muted">
                  Eliminata il {fmtDate(x.created_at)} · inizio {fmtDate(x.details.starts_on)} · {cardCount(x.details as ManualCard).used} ingressi
                </span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => recover(x)}>
                Recupera
              </Button>
            </li>
          ))}
        </ul>
      )}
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

