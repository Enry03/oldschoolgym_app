import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Minus, Plus, Table2, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button, Field, Input, Sheet, Toggle } from '../../components/ui'
import { DEFAULT_HEADER, GRID_MAX, GRID_SIZE, emptyGrid, gridSize, nameCol } from '../../lib/plans'
import type { SheetGrid } from '../../lib/types'

/** Primo nome libero tra Giorno A, Giorno B... (poi Giorno 27, 28...). */
function nextDayName(titles: string[]) {
  for (let i = 0; ; i++) {
    const n = `Giorno ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`
    if (!titles.some((t) => t.toLowerCase() === n.toLowerCase())) return n
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v) || min))

/**
 * Il foglio bianco della scheda: il trainer aggiunge le griglie che vuole (righe × colonne a scelta)
 * e scrive liberamente nelle celle. Righe e colonne si aggiungono e si tolgono anche dopo.
 */
export function SheetGrids({ grids, onChange, exerciseNames }: { grids: SheetGrid[]; onChange: (g: SheetGrid[]) => void; exerciseNames: string[] }) {
  const [adding, setAdding] = useState(false)
  const titles = grids.map((g) => g.title)
  const set = (id: string, patch: Partial<SheetGrid>) => onChange(grids.map((g) => (g.id === id ? { ...g, ...patch } : g)))

  function move(i: number, dir: -1 | 1) {
    const j = i + dir
    if (j < 0 || j >= grids.length) return
    const next = [...grids]
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  function duplicate(i: number) {
    if (grids.length >= GRID_MAX.grids) return toast.error(`Al massimo ${GRID_MAX.grids} griglie per scheda`)
    const g = grids[i]
    onChange([...grids.slice(0, i + 1), { id: crypto.randomUUID(), title: nextDayName(titles), cells: g.cells.map((r) => [...r]), size: g.size }, ...grids.slice(i + 1)])
  }
  function remove(g: SheetGrid) {
    const filled = g.cells.slice(1).some((r) => r.some((c) => c.trim()))
    if (filled && !confirm(`Eliminare la griglia "${g.title}" con tutto quello che c'è scritto?`)) return
    onChange(grids.filter((x) => x.id !== g.id))
  }

  return (
    <div className="mt-6 space-y-4">
      <datalist id="exercise-names">
        {exerciseNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {grids.length === 0 && (
        <div className="rounded-2xl border border-dashed border-line px-4 py-10 text-center">
          <Table2 className="mx-auto size-8 text-muted" />
          <p className="mt-2 font-semibold">Foglio bianco</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">Aggiungi una griglia per ogni allenamento (per esempio Giorno A, Giorno B, Giorno C) e scrivici dentro quello che vuoi.</p>
        </div>
      )}
      {grids.map((g, i) => (
        <section key={g.id} className="card overflow-hidden p-0" aria-label={g.title}>
          <div className="flex items-center gap-1 border-b border-line/60 bg-surface-2/60 px-3 py-2">
            <GridTitle name={g.title} others={titles.filter((t) => t !== g.title)} onRename={(title) => set(g.id, { title })} />
            <IconBtn label={`Sposta ${g.title} su`} disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp className="size-4" />
            </IconBtn>
            <IconBtn label={`Sposta ${g.title} giù`} disabled={i === grids.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown className="size-4" />
            </IconBtn>
            <IconBtn label={`Duplica ${g.title}`} onClick={() => duplicate(i)}>
              <Copy className="size-4" />
            </IconBtn>
            <IconBtn label={`Elimina ${g.title}`} danger onClick={() => remove(g)}>
              <Trash2 className="size-4" />
            </IconBtn>
          </div>
          <GridTable grid={g} onCells={(cells) => set(g.id, { cells })} />
          <GridSizeBar grid={g} onSize={(size) => set(g.id, { size })} />
        </section>
      ))}
      <button
        type="button"
        onClick={() => (grids.length >= GRID_MAX.grids ? toast.error(`Al massimo ${GRID_MAX.grids} griglie per scheda`) : setAdding(true))}
        className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line px-4 py-4 text-sm font-semibold text-muted hover:border-gold/60 hover:text-cream"
      >
        <Plus className="size-4" /> Aggiungi griglia
      </button>
      <AddGridSheet open={adding} onClose={() => setAdding(false)} titles={titles} onAdd={(g) => onChange([...grids, g])} />
    </div>
  )
}

/** Grandezza della griglia nella stampa e nel PDF: più piccola per farla stare nel foglio, più grande per leggerla meglio. */
function GridSizeBar({ grid, onSize }: { grid: SheetGrid; onSize: (n: number) => void }) {
  const size = gridSize(grid)
  return (
    <div className="flex items-center gap-2 border-t border-line/40 px-3 py-1.5 text-xs">
      <span className="text-muted">Grandezza in stampa</span>
      <div className="ml-auto inline-flex items-center rounded-lg bg-white/5">
        <button
          type="button"
          aria-label={`Rimpicciolisci ${grid.title} in stampa`}
          disabled={size <= GRID_SIZE.min}
          onClick={() => onSize(size - GRID_SIZE.step)}
          className="grid size-9 place-items-center rounded-lg text-cream hover:bg-white/10 disabled:opacity-40"
        >
          <Minus className="size-4" />
        </button>
        <output aria-live="polite" className="w-11 text-center text-sm font-bold tabular-nums text-cream">
          {size}%
        </output>
        <button
          type="button"
          aria-label={`Ingrandisci ${grid.title} in stampa`}
          disabled={size >= GRID_SIZE.max}
          onClick={() => onSize(size + GRID_SIZE.step)}
          className="grid size-9 place-items-center rounded-lg text-cream hover:bg-white/10 disabled:opacity-40"
        >
          <Plus className="size-4" />
        </button>
      </div>
    </div>
  )
}

/** Le celle: la prima riga è l'intestazione. Toccando una cella compaiono i comandi per righe e colonne. */
function GridTable({ grid, onCells }: { grid: SheetGrid; onCells: (c: string[][]) => void }) {
  const [sel, setSel] = useState<{ r: number; c: number } | null>(null)
  const cells = grid.cells
  const rows = cells.length
  const cols = cells[0]?.length ?? 0
  const nc = nameCol(cells[0] ?? [])
  const cellId = (r: number, c: number) => `cell-${grid.id}-${r}-${c}`
  const focus = (r: number, c: number) => setTimeout(() => document.getElementById(cellId(r, c))?.focus(), 0)

  const write = (r: number, c: number, v: string) => onCells(cells.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v.slice(0, GRID_MAX.cell) : x)) : row)))
  function addRow(at: number) {
    if (rows >= GRID_MAX.rows) return toast.error(`Al massimo ${GRID_MAX.rows} righe per griglia`)
    onCells([...cells.slice(0, at), Array(cols).fill(''), ...cells.slice(at)])
    setSel({ r: at, c: sel?.c ?? 0 })
    focus(at, sel?.c ?? 0)
  }
  function removeRow(r: number) {
    if (rows <= 1) return toast.error('La griglia deve avere almeno una riga')
    if (cells[r].some((x) => x.trim()) && !confirm('Eliminare questa riga con quello che c\'è scritto?')) return
    onCells(cells.filter((_, i) => i !== r))
    setSel(null)
  }
  function addCol(at: number) {
    if (cols >= GRID_MAX.cols) return toast.error(`Al massimo ${GRID_MAX.cols} colonne per griglia`)
    onCells(cells.map((row) => [...row.slice(0, at), '', ...row.slice(at)]))
    setSel({ r: 0, c: at })
    focus(0, at)
  }
  function removeCol(c: number) {
    if (cols <= 1) return toast.error('La griglia deve avere almeno una colonna')
    if (cells.some((row) => row[c]?.trim()) && !confirm('Eliminare questa colonna con quello che c\'è scritto?')) return
    onCells(cells.map((row) => row.filter((_, j) => j !== c)))
    setSel(null)
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <tbody>
            {cells.map((row, r) => (
              <tr key={r} className={r === 0 ? 'bg-surface-2/70' : ''}>
                {row.map((v, c) => {
                  const on = sel?.r === r && sel.c === c
                  return (
                    <td key={c} className={`border border-line/50 p-0 ${sel && (sel.r === r || sel.c === c) ? 'bg-gold/5' : ''}`}>
                      <input
                        id={cellId(r, c)}
                        aria-label={r === 0 ? `Intestazione colonna ${c + 1}` : `${cells[0][c]?.trim() || `Colonna ${c + 1}`}, riga ${r}`}
                        value={v}
                        maxLength={GRID_MAX.cell}
                        list={r > 0 && c === nc ? 'exercise-names' : undefined}
                        placeholder={r === 0 ? 'Nome colonna' : ''}
                        title={r === 0 ? 'Tocca per cambiare il nome della colonna' : undefined}
                        onFocus={() => setSel({ r, c })}
                        onChange={(e) => write(r, c, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && r + 1 < rows) {
                            e.preventDefault()
                            focus(r + 1, c)
                          }
                        }}
                        className={`block w-full bg-transparent px-2 py-2.5 outline-none placeholder:text-muted/40 focus:bg-night focus:ring-2 focus:ring-inset focus:ring-gold/40 ${
                          c === nc ? 'min-w-[10rem]' : 'min-w-[5.5rem]'
                        } ${r === 0 ? 'cursor-text text-xs font-semibold uppercase text-gold underline decoration-gold/30 decoration-dashed underline-offset-4 focus:normal-case focus:no-underline' : 'text-cream'} ${on ? 'bg-night' : ''}`}
                      />
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/40 px-3 py-2 text-xs">
        {sel ? (
          <>
            <span className="text-muted">Riga {sel.r === 0 ? 'intestazione' : sel.r}:</span>
            <ToolBtn label="Inserisci riga sopra" onClick={() => addRow(sel.r)}>
              <ArrowUp className="size-3.5" /> sopra
            </ToolBtn>
            <ToolBtn label="Inserisci riga sotto" onClick={() => addRow(sel.r + 1)}>
              <ArrowDown className="size-3.5" /> sotto
            </ToolBtn>
            <ToolBtn label="Elimina riga" danger onClick={() => removeRow(sel.r)}>
              <Trash2 className="size-3.5" />
            </ToolBtn>
            <span className="ml-2 text-muted">Colonna:</span>
            <ToolBtn label="Inserisci colonna a sinistra" onClick={() => addCol(sel.c)}>
              <ArrowLeft className="size-3.5" /> sinistra
            </ToolBtn>
            <ToolBtn label="Inserisci colonna a destra" onClick={() => addCol(sel.c + 1)}>
              <ArrowRight className="size-3.5" /> destra
            </ToolBtn>
            <ToolBtn label="Elimina colonna" danger onClick={() => removeCol(sel.c)}>
              <Trash2 className="size-3.5" />
            </ToolBtn>
          </>
        ) : (
          <span className="text-muted">
            {rows} × {cols} · tocca una cella (anche i titoli delle colonne) per scriverci o per aggiungere e togliere righe e colonne
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 border-t border-line/40">
        <button type="button" onClick={() => addRow(rows)} className="flex items-center justify-center gap-1.5 px-3 py-3 text-sm font-semibold text-gold hover:bg-white/5">
          <Plus className="size-4" /> Riga
        </button>
        <button type="button" onClick={() => addCol(cols)} className="flex items-center justify-center gap-1.5 border-l border-line/40 px-3 py-3 text-sm font-semibold text-gold hover:bg-white/5">
          <Plus className="size-4" /> Colonna
        </button>
      </div>
    </div>
  )
}

function AddGridSheet({ open, onClose, titles, onAdd }: { open: boolean; onClose: () => void; titles: string[]; onAdd: (g: SheetGrid) => void }) {
  const [title, setTitle] = useState('')
  const [rows, setRows] = useState('8')
  const [cols, setCols] = useState('6')
  const [header, setHeader] = useState(true)
  const [names, setNames] = useState<string[]>(DEFAULT_HEADER)
  const nCols = clamp(Number(cols), 1, GRID_MAX.cols)
  const colNames = Array.from({ length: nCols }, (_, c) => names[c] ?? DEFAULT_HEADER[c] ?? '')
  useEffect(() => {
    if (open) setTitle(nextDayName(titles))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function add() {
    const t = title.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!t) return toast.error('Dai un titolo alla griglia')
    if (titles.some((x) => x.toLowerCase() === t.toLowerCase())) return toast.error(`C'è già una griglia chiamata "${t}"`)
    onAdd(emptyGrid(t, clamp(Number(rows), 1, GRID_MAX.rows), nCols, header ? colNames : null))
    onClose()
  }

  return (
    <Sheet open={open} onClose={onClose} title="Nuova griglia" footer={<Button block size="lg" onClick={add}>Aggiungi griglia</Button>}>
      <div className="space-y-3">
        <Field label="Titolo" hint="Es. Giorno A, Lunedì, Riscaldamento">
          <Input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
          <Field label="Righe">
            <Input type="number" inputMode="numeric" min={1} max={GRID_MAX.rows} value={rows} onChange={(e) => setRows(e.target.value)} />
          </Field>
          <span className="pb-3 text-muted">×</span>
          <Field label="Colonne">
            <Input type="number" inputMode="numeric" min={1} max={GRID_MAX.cols} value={cols} onChange={(e) => setCols(e.target.value)} />
          </Field>
        </div>
        <Toggle label="Intestazione nella prima riga" desc="I nomi delle colonne: scrivili come vuoi, e puoi cambiarli anche dopo toccandoli nella griglia." checked={header} onChange={setHeader} />
        {header && (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {colNames.map((n, c) => (
              <Input
                key={c}
                aria-label={`Nome colonna ${c + 1}`}
                value={n}
                maxLength={40}
                placeholder={`Colonna ${c + 1}`}
                onChange={(e) => setNames(colNames.map((x, j) => (j === c ? e.target.value : x)))}
                className="!py-2 text-sm"
              />
            ))}
          </div>
        )}
        <p className="text-xs text-muted">Righe e colonne si possono aggiungere o togliere anche dopo.</p>
      </div>
    </Sheet>
  )
}

function IconBtn({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={`grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-white/5 disabled:opacity-30 ${danger ? 'hover:text-danger' : 'hover:text-cream'}`}>
      {children}
    </button>
  )
}

function ToolBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // non togliere il fuoco alla cella: così la selezione resta dov'è
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1 rounded-lg bg-white/5 px-2.5 font-semibold ${danger ? 'text-muted hover:text-danger' : 'text-cream hover:bg-white/10'}`}
    >
      {children}
    </button>
  )
}

/** Titolo della griglia modificabile: si conferma uscendo dal campo o con Invio, e non può essere vuoto o uguale a un altro. */
function GridTitle({ name, others, onRename }: { name: string; others: string[]; onRename: (n: string) => void }) {
  const [v, setV] = useState(name)
  useEffect(() => setV(name), [name])
  function commit() {
    const n = v.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!n || n === name) return setV(name)
    if (others.some((o) => o.toLowerCase() === n.toLowerCase())) {
      toast.error(`C'è già una griglia chiamata "${n}"`)
      return setV(name)
    }
    onRename(n)
  }
  return (
    <input
      aria-label="Titolo della griglia"
      value={v}
      maxLength={40}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      className="min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1 font-display text-lg uppercase tracking-wide text-gold outline-none focus:bg-night focus:ring-2 focus:ring-gold/30"
    />
  )
}
