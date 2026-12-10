import type { PlanPeriod, PlanSheet, SheetGrid, WorkoutItem, WorkoutPlan } from './types'

/** Durate proposte per una scheda, in settimane. */
export const PLAN_PERIODS: { value: PlanPeriod; label: string; weeks: number }[] = [
  { value: 'settimanale', label: 'Settimanale', weeks: 1 },
  { value: 'bisettimanale', label: '2 settimane', weeks: 2 },
  { value: 'mensile', label: 'Mensile', weeks: 4 },
  { value: 'bimestrale', label: '2 mesi', weeks: 8 },
  { value: 'trimestrale', label: '3 mesi', weeks: 12 },
]

export const periodLabel = (p: PlanPeriod | null | undefined) => PLAN_PERIODS.find((x) => x.value === p)?.label ?? null

/** Data di fine (yyyy-mm-dd) partendo da start per la durata scelta. */
export function periodEnd(p: PlanPeriod | null | undefined, start: string): string | null {
  const w = PLAN_PERIODS.find((x) => x.value === p)?.weeks
  if (!w) return null
  const d = new Date(`${start}T12:00:00`)
  d.setDate(d.getDate() + w * 7 - 1)
  return d.toISOString().slice(0, 10)
}

/** Giorni della scheda nell'ordine scelto dal trainer, ognuno con i suoi esercizi (anche i giorni vuoti). */
export function planDays(plan: Pick<WorkoutPlan, 'days' | 'workout_plan_items'> | null | undefined): [string, WorkoutItem[]][] {
  const items = [...(plan?.workout_plan_items ?? [])].sort((a, b) => a.sort - b.sort)
  const names = [...(plan?.days ?? [])]
  items.forEach((i) => !names.includes(i.day_label) && names.push(i.day_label))
  return names.map((d) => [d, items.filter((i) => i.day_label === d)])
}

/** Recupero leggibile: 90 → 1'30", 45 → 45". */
export function fmtRest(sec: number | null | undefined) {
  if (!sec) return ''
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return m ? `${m}'${s ? `${String(s).padStart(2, '0')}"` : ''}` : `${s}"`
}

/** Legge il recupero scritto a mano: "90", "1:30", "1'30", "2'" → secondi. */
export function parseRest(v: string): number | null {
  const t = v.trim()
  if (!t) return null
  const m = t.match(/^(\d{1,2})\s*[:'’]\s*(\d{0,2})\s*"?$/)
  if (m) return Number(m[1]) * 60 + Number(m[2] || 0)
  const n = Number(t.replace(/["”]/g, ''))
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n), 3600) : null
}

/* ================= Foglio a griglie libere ================= */
export const GRID_MAX = { grids: 31, rows: 60, cols: 12, cell: 200 }
/** Grandezza di una griglia in stampa: dal 60% al 130%, a passi del 10%. */
export const GRID_SIZE = { min: 60, max: 130, step: 10 }
export const gridSize = (g: Pick<SheetGrid, 'size'>) =>
  typeof g.size === 'number' && Number.isFinite(g.size) ? Math.min(GRID_SIZE.max, Math.max(GRID_SIZE.min, Math.round(g.size / 10) * 10)) : 100
export const DEFAULT_HEADER = ['Esercizio', 'Serie', 'Ripetizioni', 'Recupero', 'Carico', 'Note']

type ColRole = 'name' | 'sets' | 'reps' | 'rest' | 'load' | 'notes'
/** Capisce dall'intestazione cosa c'è in una colonna (serve per la vista cliente e il diario). */
export function colRole(h: string | undefined): ColRole | null {
  const t = (h ?? '').trim().toLowerCase()
  if (!t) return null
  if (/eserciz/.test(t)) return 'name'
  if (/^(serie|set)/.test(t)) return 'sets'
  if (/^(rip|reps?\b)/.test(t)) return 'reps'
  if (/^(recup|rec\b|pausa)/.test(t)) return 'rest'
  if (/^(caric|peso|kg\b)/.test(t)) return 'load'
  if (t.startsWith('not')) return 'notes'
  return null
}

/** Colonna con il nome dell'esercizio: quella intitolata "Esercizio", altrimenti la prima. */
export const nameCol = (header: string[]) => Math.max(0, header.findIndex((h) => colRole(h) === 'name'))

/** Testo che vale come nome di esercizio (non vuoto, non solo numeri o simboli). */
export const isExerciseName = (s: string) => s.trim().length >= 2 && /\p{L}/u.test(s)
export const cleanName = (s: string) => s.trim().replace(/\s+/g, ' ').slice(0, 80)

/** Griglia vuota; header = nomi delle colonne da scrivere nella prima riga (null = prima riga vuota). */
export const emptyGrid = (title: string, rows: number, cols: number, header: string[] | null): SheetGrid => ({
  id: crypto.randomUUID(),
  title,
  cells: Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => (r === 0 && header ? (header[c] ?? '').trim().slice(0, GRID_MAX.cell) : ''))),
})

/** Le schede fatte prima del foglio diventano griglie, una per giorno. */
export function sheetOf(plan: Pick<WorkoutPlan, 'sheet' | 'days' | 'workout_plan_items'> | null | undefined): PlanSheet {
  if (plan?.sheet?.grids?.length) return plan.sheet
  const grids = planDays(plan).map(([day, items]) => ({
    id: crypto.randomUUID(),
    title: day,
    cells: [
      [...DEFAULT_HEADER],
      ...items.map((i) => [i.exercise_name, i.sets ? String(i.sets) : '', i.reps ?? '', fmtRest(i.rest_sec), i.load_note ?? '', i.notes ?? '']),
      ...Array.from({ length: Math.max(0, 4 - items.length) }, () => DEFAULT_HEADER.map(() => '')),
    ],
  }))
  const items = plan?.workout_plan_items ?? []
  return { grids, photos: !items.length || items.some((i) => i.show_photo) }
}

export type SheetRow = Pick<WorkoutItem, 'day_label' | 'exercise_name' | 'sets' | 'reps' | 'rest_sec' | 'load_note' | 'notes'>
/**
 * Dalle griglie ricava gli esercizi (una riga con un nome = un esercizio), così il cliente
 * continua ad avere diario, record e timer di recupero. Le colonne inventate dal trainer finiscono nelle note.
 */
export function sheetRows(sheet: PlanSheet): SheetRow[] {
  const out: SheetRow[] = []
  for (const g of sheet.grids) {
    const [header = [], ...rows] = g.cells
    const nc = nameCol(header)
    for (const r of rows) {
      const name = cleanName(r[nc] ?? '')
      if (!isExerciseName(name)) continue
      const row: SheetRow = { day_label: g.title, exercise_name: name, sets: 0, reps: '', rest_sec: null, load_note: null, notes: null }
      const extra: string[] = []
      r.forEach((raw, j) => {
        const v = raw.trim()
        if (j === nc || !v) return
        const role = colRole(header[j])
        if (role === 'sets' && /^\d{1,2}$/.test(v)) row.sets = Number(v)
        else if (role === 'reps' && v.length <= 20) row.reps = v
        else if (role === 'rest' && parseRest(v) !== null) row.rest_sec = parseRest(v)
        else if (role === 'load' && v.length <= 40) row.load_note = v
        else extra.push(role === 'notes' || !header[j]?.trim() ? v : `${header[j].trim()}: ${v}`)
      })
      row.notes = extra.join(' · ').slice(0, 300) || null
      out.push(row)
    }
  }
  return out
}
