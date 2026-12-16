import { Minus, Plus, Trash2 } from 'lucide-react'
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
  const { isFront } = useAuth()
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
            <CardEditor key={`${k.id}:${k.updated_at}`} card={k} canDelete={isFront} onDeleted={reload} />
          ))}
        </div>
      )}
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

/* ================= TESSERA ================= */

type Draft = Pick<ManualCard, 'title' | 'cells' | 'completed' | 'paid' | 'paid_on' | 'amount_cents' | 'notes' | 'starts_on' | 'valid_days'>

function CardEditor({ card, canDelete, onDeleted }: { card: ManualCard; canDelete: boolean; onDeleted: () => void }) {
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
      const { data: row, error } = await supabase.from('manual_cards').update(diff).eq('id', card.id).select('expires_on').single()
      if (!error) {
        saved.current = d
        setExpires(row.expires_on)
      }
      if (error) toast.error(errMsg(error))
      setState(error ? 'error' : 'saved')
    }, 700)
    return () => clearTimeout(t)
  }, [d, card.id])
  useEffect(
    () => () => {
      if (pending.current && Object.keys(pending.current).length) void supabase.from('manual_cards').update(pending.current).eq('id', card.id).then(({ error }) => error && toast.error(errMsg(error)))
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

