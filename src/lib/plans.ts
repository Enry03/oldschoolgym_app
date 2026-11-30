import type { PlanPeriod, WorkoutItem, WorkoutPlan } from './types'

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
