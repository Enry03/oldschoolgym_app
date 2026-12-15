import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Minus, Plus, Table2, Trash2, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { exerciseImg, safeLink } from '../../components/ExerciseMedia'
import { PAGE_PX, PaperHeader } from '../../components/PlanPaper'
import { Button, Field, Input, Sheet, Toggle } from '../../components/ui'
import { DEFAULT_HEADER, GRID_MAX, GRID_SIZE, cleanName, emptyGrid, gridSize, nameCol } from '../../lib/plans'
import type { SheetGrid } from '../../lib/types'

/** Primo nome libero tra Giorno A, Giorno B... (poi Giorno 27, 28...). */
function nextDayName(titles: string[]) {
  for (let i = 0; ; i++) {
    const n = `Giorno ${i < 26 ? String.fromCharCode(65 + i) : i + 1}`
    if (!titles.some((t) => t.toLowerCase() === n.toLowerCase())) return n
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v) || min))

/** Esercizio della libreria, per mostrare nel foglio foto e QR del video come nella stampa. */
export type PaperExercise = { name: string; images: string[] | null; video_url: string | null }

/**
 * Il foglio della scheda, già impaginato come verrà stampato (A4): il trainer scrive direttamente
 * nelle celle e vede subito quanto spazio occupa e dove finisce ogni pagina.
 * Le griglie si aggiungono con righe × colonne a scelta; righe e colonne si cambiano anche dopo.
 */
export function SheetGrids({
  grids,
  onChange,
  exercises,
  photos,
  title,
  athlete,
  notes,
}: {
  grids: SheetGrid[]
  onChange: (g: SheetGrid[]) => void
  exercises: PaperExercise[]
  photos: boolean
  title: string
  athlete?: string | null
  notes?: string | null
}) {
  const [adding, setAdding] = useState(false)
  const [sel, setSel] = useState<Sel | null>(null)
  const [fit, setFit] = useState(1)
  const [pages, setPages] = useState(1)
  const wrapRef = useRef<HTMLDivElement>(null)
  const paperRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const titles = grids.map((g) => g.title)
  const set = (id: string, patch: Partial<SheetGrid>) => onChange(grids.map((g) => (g.id === id ? { ...g, ...patch } : g)))

  const byName = useMemo(() => new Map(exercises.map((e) => [e.name.toLowerCase(), e])), [exercises])
  const lib = (name: string) => byName.get(cleanName(name).toLowerCase())
  // stesse regole della stampa: colonna foto/video solo se almeno un esercizio ce l'ha
  const named = grids.flatMap((g) => g.cells.slice(1).map((r) => lib(r[nameCol(g.cells[0] ?? [])] ?? '')))
  const withPhoto = photos && named.some((e) => e?.images?.length)
  const withVideo = named.some((e) => safeLink(e?.video_url))

  // il foglio è largo come un A4: sugli schermi stretti si rimpicciolisce per starci tutto
  useEffect(() => {
    const wrap = wrapRef.current
    const paper = paperRef.current
    if (!wrap || !paper) return
    const ro = new ResizeObserver(() => {
      setFit(Math.max(0.5, Math.min(1, (wrap.clientWidth - 24) / ((210 * 96) / 25.4))))
      setPages(Math.max(1, Math.ceil((paper.offsetHeight - 2 * PAD_PX) / PAGE_PX)))
    })
    ro.observe(wrap)
    ro.observe(paper)
    return () => ro.disconnect()
  }, [])

  // spazio in fondo alla pagina per la barra righe/colonne (fissa in basso): senza, copre "Salva scheda".
  // Resta finché l'editor è aperto: toglierlo quando la barra si chiude sposterebbe il tasto mentre lo tocchi.
  useEffect(() => {
    const b = document.body
    const prev = b.style.paddingBottom
    b.style.paddingBottom = '10rem'
    return () => {
      b.style.paddingBottom = prev
    }
  }, [])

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
    setSel(null)
  }

  const cellId = (gid: string, r: number, c: number) => `cell-${gid}-${r}-${c}`
  const focus = (gid: string, r: number, c: number) => setTimeout(() => document.getElementById(cellId(gid, r, c))?.focus(), 0)
  const selGrid = sel && grids.find((g) => g.id === sel.g)
  function addRow(g: SheetGrid, at: number, c = 0) {
    if (g.cells.length >= GRID_MAX.rows) return toast.error(`Al massimo ${GRID_MAX.rows} righe per griglia`)
    set(g.id, { cells: [...g.cells.slice(0, at), Array(g.cells[0]?.length ?? 1).fill(''), ...g.cells.slice(at)] })
    setSel({ g: g.id, r: at, c })
    focus(g.id, at, c)
  }
  function removeRow(g: SheetGrid, r: number) {
    if (g.cells.length <= 1) return toast.error('La griglia deve avere almeno una riga')
    if (g.cells[r].some((x) => x.trim()) && !confirm('Eliminare questa riga con quello che c\'è scritto?')) return
    set(g.id, { cells: g.cells.filter((_, i) => i !== r) })
    setSel(null)
  }
  function addCol(g: SheetGrid, at: number) {
    if ((g.cells[0]?.length ?? 0) >= GRID_MAX.cols) return toast.error(`Al massimo ${GRID_MAX.cols} colonne per griglia`)
    set(g.id, { cells: g.cells.map((row) => [...row.slice(0, at), '', ...row.slice(at)]) })
    setSel({ g: g.id, r: 0, c: at })
    focus(g.id, 0, at)
  }
  function removeCol(g: SheetGrid, c: number) {
    if ((g.cells[0]?.length ?? 0) <= 1) return toast.error('La griglia deve avere almeno una colonna')
    if (g.cells.some((row) => row[c]?.trim()) && !confirm('Eliminare questa colonna con quello che c\'è scritto?')) return
    set(g.id, { cells: g.cells.map((row) => row.filter((_, j) => j !== c)) })
    setSel(null)
  }

  return (
    <div className="mt-6">
      <datalist id="exercise-names">
        {exercises.map((e) => (
          <option key={e.name} value={e.name} />
        ))}
      </datalist>
      <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
        <p className="text-sm text-muted">Il foglio è come verrà stampato. Tocca una cella, anche i titoli delle colonne, per scriverci.</p>
        <span className="shrink-0 text-xs font-semibold text-muted">
          {pages} {pages === 1 ? 'pagina' : 'pagine'}
        </span>
      </div>
      <div ref={wrapRef} className="overflow-x-auto rounded-2xl bg-black/30 p-3">
        <div style={fit < 1 ? { zoom: fit } : undefined}>
          <div
            ref={paperRef}
            className="relative mx-auto w-[210mm] bg-white px-[12mm] py-[12mm] text-[#0b1730] shadow-2xl"
            onBlur={(e) => {
              const to = e.relatedTarget as Node | null
              if (!e.currentTarget.contains(to) && !barRef.current?.contains(to)) setSel(null)
            }}
          >
            <PaperHeader title={title} athlete={athlete} notes={notes} />
            {grids.length === 0 && (
              <div className="mt-4 border-2 border-dashed border-[#cbd5e0] px-4 py-10 text-center text-[#4a5568]">
                <Table2 className="mx-auto size-8" />
                <p className="mt-2 font-semibold">Foglio bianco</p>
                <p className="mx-auto mt-1 max-w-sm text-sm">Aggiungi una griglia per ogni allenamento (per esempio Giorno A, Giorno B, Giorno C) e scrivici dentro quello che vuoi.</p>
              </div>
            )}
            {grids.map((g, i) => (
              <section key={g.id} className="mt-4" aria-label={g.title}>
                <div className="flex items-center gap-0.5 bg-[#032143] py-1.5 pl-1 pr-1.5 text-white">
                  <GridTitle name={g.title} others={titles.filter((t) => t !== g.title)} onRename={(t) => set(g.id, { title: t })} />
                  <PaperBtn label={`Aggiungi una riga a ${g.title}`} onClick={() => addRow(g, g.cells.length)}>
                    <Plus className="size-3.5" /> Riga
                  </PaperBtn>
                  <PaperBtn label={`Aggiungi una colonna a ${g.title}`} onClick={() => addCol(g, g.cells[0]?.length ?? 0)}>
                    <Plus className="size-3.5" /> Colonna
                  </PaperBtn>
                  <SizeControl grid={g} onSize={(size) => set(g.id, { size })} />
                  <PaperBtn label={`Sposta ${g.title} su`} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp className="size-4" />
                  </PaperBtn>
                  <PaperBtn label={`Sposta ${g.title} giù`} disabled={i === grids.length - 1} onClick={() => move(i, 1)}>
                    <ArrowDown className="size-4" />
                  </PaperBtn>
                  <PaperBtn label={`Duplica ${g.title}`} onClick={() => duplicate(i)}>
                    <Copy className="size-4" />
                  </PaperBtn>
                  <PaperBtn label={`Elimina ${g.title}`} onClick={() => remove(g)}>
                    <Trash2 className="size-4" />
                  </PaperBtn>
                </div>
                <PaperTable
                  grid={g}
                  sel={sel?.g === g.id ? sel : null}
                  onSel={(r, c) => setSel({ g: g.id, r, c })}
                  onCells={(cells) => set(g.id, { cells })}
                  cellId={(r, c) => cellId(g.id, r, c)}
                  lib={lib}
                  withPhoto={withPhoto}
                  withVideo={withVideo}
                />
              </section>
            ))}
            {/* dove finisce ogni pagina A4 (indicativo: in stampa una riga non viene mai spezzata) */}
            {Array.from({ length: pages - 1 }, (_, k) => (
              <div key={k} aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-[#e53e3e]/60" style={{ top: PAD_PX + (k + 1) * PAGE_PX }}>
                <span className="absolute right-1 -top-5 rounded bg-[#e53e3e]/80 px-1.5 text-[10px] font-semibold text-white">fine pagina {k + 1}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <button
        type="button"
        onClick={() => (grids.length >= GRID_MAX.grids ? toast.error(`Al massimo ${GRID_MAX.grids} griglie per scheda`) : setAdding(true))}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line px-4 py-4 text-sm font-semibold text-muted hover:border-gold/60 hover:text-cream"
      >
        <Plus className="size-4" /> Aggiungi griglia
      </button>
      <AddGridSheet open={adding} onClose={() => setAdding(false)} titles={titles} onAdd={(g) => onChange([...grids, g])} />

      {sel && selGrid && (
        <div ref={barRef} role="toolbar" aria-label="Righe e colonne" className="fixed inset-x-3 bottom-24 z-40 mx-auto flex max-w-2xl flex-wrap items-center gap-x-2 gap-y-1.5 rounded-2xl border border-line bg-surface px-3 py-2 text-xs shadow-2xl lg:bottom-6">
          <span className="text-muted">Riga {sel.r === 0 ? 'titoli' : sel.r}:</span>
          <ToolBtn label="Inserisci riga sopra" onClick={() => addRow(selGrid, sel.r, sel.c)}>
            <ArrowUp className="size-3.5" /> sopra
          </ToolBtn>
          <ToolBtn label="Inserisci riga sotto" onClick={() => addRow(selGrid, sel.r + 1, sel.c)}>
            <ArrowDown className="size-3.5" /> sotto
          </ToolBtn>
          <ToolBtn label="Elimina riga" danger onClick={() => removeRow(selGrid, sel.r)}>
            <Trash2 className="size-3.5" />
          </ToolBtn>
          <span className="ml-1 text-muted">Colonna:</span>
          <ToolBtn label="Inserisci colonna a sinistra" onClick={() => addCol(selGrid, sel.c)}>
            <ArrowLeft className="size-3.5" /> sinistra
          </ToolBtn>
          <ToolBtn label="Inserisci colonna a destra" onClick={() => addCol(selGrid, sel.c + 1)}>
            <ArrowRight className="size-3.5" /> destra
          </ToolBtn>
          <ToolBtn label="Elimina colonna" danger onClick={() => removeCol(selGrid, sel.c)}>
            <Trash2 className="size-3.5" />
          </ToolBtn>
          <button type="button" aria-label="Chiudi" onClick={() => setSel(null)} className="ml-auto grid size-8 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-cream">
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  )
}

type Sel = { g: string; r: number; c: number }
/** Margine del foglio (12mm) in pixel CSS. */
const PAD_PX = (12 * 96) / 25.4

/** Grandezza della griglia nel foglio e nella stampa: più piccola per farla stare, più grande per leggerla meglio. */
function SizeControl({ grid, onSize }: { grid: SheetGrid; onSize: (n: number) => void }) {
  const size = gridSize(grid)
  return (
    <div className="mx-1 inline-flex items-center rounded-md bg-white/10" title="Grandezza della griglia">
      <PaperBtn label={`Rimpicciolisci ${grid.title}`} disabled={size <= GRID_SIZE.min} onClick={() => onSize(size - GRID_SIZE.step)}>
        <Minus className="size-3.5" />
      </PaperBtn>
      <output aria-live="polite" className="w-10 text-center text-xs font-bold tabular-nums">
        {size}%
      </output>
      <PaperBtn label={`Ingrandisci ${grid.title}`} disabled={size >= GRID_SIZE.max} onClick={() => onSize(size + GRID_SIZE.step)}>
        <Plus className="size-3.5" />
      </PaperBtn>
    </div>
  )
}

/**
 * Le celle, con gli stessi caratteri, bordi e spaziature della stampa. Il testo invisibile sotto
 * ogni campo dà alla tabella le stesse larghezze e altezze che avrà sul foglio stampato.
 */
function PaperTable({
  grid,
  sel,
  onSel,
  onCells,
  cellId,
  lib,
  withPhoto,
  withVideo,
}: {
  grid: SheetGrid
  sel: Sel | null
  onSel: (r: number, c: number) => void
  onCells: (c: string[][]) => void
  cellId: (r: number, c: number) => string
  lib: (name: string) => PaperExercise | undefined
  withPhoto: boolean
  withVideo: boolean
}) {
  const cells = grid.cells
  const [header = [], ...rows] = cells
  const nc = nameCol(header)
  const size = gridSize(grid)
  const write = (r: number, c: number, v: string) => onCells(cells.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v.slice(0, GRID_MAX.cell) : x)) : row)))
  const next = (r: number, c: number) => setTimeout(() => document.getElementById(cellId(r + 1, c))?.focus(), 0)
  const field = (r: number, c: number, v: string, head: boolean) => {
    const on = sel?.r === r && sel.c === c
    const common = {
      id: cellId(r, c),
      'aria-label': head ? `Titolo colonna ${c + 1}` : `${header[c]?.trim() || `Colonna ${c + 1}`}, riga ${r}`,
      value: v,
      maxLength: GRID_MAX.cell,
      placeholder: head ? 'Titolo' : '',
      onFocus: () => onSel(r, c),
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => write(r, c, e.target.value),
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey && r + 1 < cells.length) {
          e.preventDefault()
          next(r, c)
        }
      },
      className: `absolute inset-0 block size-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-[#a0aec0] focus:bg-[#fffbea] focus:ring-2 focus:ring-inset focus:ring-[#F5C518] ${
        head ? 'px-2 py-1 !text-[10px] uppercase tracking-wide' : 'px-2 py-1.5 !text-sm'
      } ${on ? 'bg-[#fffbea]' : ''}`,
    }
    // la colonna degli esercizi suggerisce quelli della libreria
    return !head && c === nc ? <input {...common} list="exercise-names" /> : <textarea {...common} rows={1} />
  }
  const td = 'relative border border-[#cbd5e0] p-0'
  return (
    <div style={size !== 100 ? { zoom: size / 100 } : undefined}>
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="bg-[#FCF8ED] text-[10px] uppercase tracking-wide text-[#4a5568]">
            {withPhoto && <th className="w-[24mm] border border-[#cbd5e0] px-1 py-1 font-bold">Foto</th>}
            {header.map((h, c) => (
              <th key={c} className={`${td} font-bold ${sel && sel.c === c ? 'bg-[#fff3c4]' : ''}`}>
                <span aria-hidden className="invisible block whitespace-pre-line px-2 py-1">{h || 'Titolo'}</span>
                {field(0, c, h, true)}
              </th>
            ))}
            {withVideo && <th className="w-[17mm] border border-[#cbd5e0] px-1 py-1 text-center font-bold">Video</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const r = i + 1
            const ex = lib(row[nc] ?? '')
            const img = withPhoto ? ex?.images?.[0] : undefined
            const video = safeLink(ex?.video_url)
            return (
              <tr key={r} className="align-middle">
                {withPhoto && <td className="border border-[#cbd5e0] p-1">{img && <img src={exerciseImg(img) ?? ''} alt="" className="aspect-square w-[22mm] rounded object-cover" />}</td>}
                {row.map((v, c) => (
                  <td key={c} className={`${td} h-8 ${c === nc ? 'font-bold' : ''} ${sel && (sel.r === r || sel.c === c) ? 'bg-[#fffdf3]' : ''}`}>
                    <span aria-hidden className={`invisible block px-2 py-1.5 ${c === nc ? 'whitespace-nowrap' : 'whitespace-pre-line'}`}>{v || ' '}</span>
                    {field(r, c, v, false)}
                  </td>
                ))}
                {withVideo && <td className="border border-[#cbd5e0] p-1 text-center">{video && <QRCodeSVG value={video} size={52} fgColor="#032143" className="mx-auto" />}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function PaperBtn({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center gap-0.5 rounded-md px-1 text-xs font-semibold text-white/80 hover:bg-white/15 hover:text-white disabled:opacity-30"
    >
      {children}
    </button>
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
      className="min-w-0 flex-1 rounded bg-transparent px-2 font-display text-xl uppercase leading-7 tracking-wide text-white outline-none focus:bg-white/10 focus:ring-2 focus:ring-[#F5C518]/60"
    />
  )
}
