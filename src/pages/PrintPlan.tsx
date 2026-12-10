import { ArrowLeft, Printer } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { exerciseImg, safeLink } from '../components/ExerciseMedia'
import { PaperHeader } from '../components/PlanPaper'
import { Empty, Spinner } from '../components/ui'
import { fullName } from '../lib/format'
import { useAsync } from '../lib/hooks'
import { supabase } from '../lib/supabase'
import { cleanName, fmtRest, gridSize, nameCol, planDays } from '../lib/plans'
import type { WorkoutItem, WorkoutPlan } from '../lib/types'

type PrintablePlan = WorkoutPlan & { client: { first_name: string | null; last_name: string | null } | null }

/**
 * Scheda impaginata su foglio A4: si stampa o si salva in PDF dal browser ("Salva come PDF").
 * L'accesso lo decidono le regole del database: lo staff vede le sue schede, il cliente solo le proprie.
 */
export default function PrintPlan() {
  const { id } = useParams()
  const nav = useNavigate()
  const { data: plan, loading } = useAsync(async () => {
    const { data } = await supabase
      .from('workout_plans')
      .select('*, workout_plan_items(*, exercises(images, video_url, description, equipment)), client:profiles!workout_plans_user_id_fkey(first_name, last_name)')
      .eq('id', id!)
      .maybeSingle()
    return data as PrintablePlan | null
  }, [id])
  const days = useMemo(() => planDays(plan), [plan])

  if (loading) return <Spinner />
  if (!plan)
    return (
      <div className="p-6">
        <Empty title="Scheda non trovata" text="Non esiste più oppure non hai il permesso di vederla." />
      </div>
    )

  // stesse colonne in tutti i giorni, così le griglie restano allineate sul foglio
  const all = days.flatMap(([, items]) => items)
  const withPhoto = all.some((it) => it.show_photo !== false && it.exercises?.images?.length)
  const withVideo = all.some((it) => safeLink(it.exercises?.video_url))

  return (
    <div className="print-page min-h-dvh bg-night py-4 print:bg-white print:py-0">
      <div className="no-print mx-auto mb-4 flex max-w-[210mm] items-center gap-2 px-4">
        <button onClick={() => nav(-1)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/5 px-3 text-sm font-semibold text-cream hover:bg-white/10">
          <ArrowLeft className="size-4" /> Indietro
        </button>
        <span className="hidden flex-1 text-xs text-muted sm:block">Per inviarla su WhatsApp o email scegli "Salva come PDF" nella finestra di stampa.</span>
        <button onClick={() => window.print()} className="ml-auto inline-flex h-10 items-center gap-2 rounded-xl bg-gold px-4 text-sm font-semibold text-ink hover:bg-gold-soft">
          <Printer className="size-4" /> Stampa o salva PDF
        </button>
      </div>

      <article className="sheet mx-auto max-w-[210mm] bg-white px-[12mm] py-[12mm] text-[#0b1730] shadow-2xl print:max-w-none print:px-1 print:py-0 print:shadow-none">
        <PaperHeader title={plan.title} athlete={plan.client ? fullName(plan.client) : null} notes={plan.notes} />

        {plan.sheet?.grids?.length ? (
          <SheetPrint plan={plan} withPhoto={withPhoto} withVideo={withVideo} />
        ) : days.map(([day, items]) => {
          return (
            <section key={day} className="day mt-4">
              <h2 className="day-title mb-0 bg-[#032143] px-3 py-1.5 font-display text-xl uppercase tracking-wide text-white">{day}</h2>
              {items.length === 0 ? (
                <p className="border border-t-0 border-[#cbd5e0] px-3 py-3 text-sm text-[#718096]">Nessun esercizio</p>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="plan-grid w-full min-w-[150mm] border-collapse text-left text-sm">
                    <thead>
                      <tr className="bg-[#FCF8ED] text-[10px] uppercase tracking-wide text-[#4a5568]">
                        <th className="w-7 border border-[#cbd5e0] px-1 py-1 text-center">#</th>
                        {withPhoto && <th className="w-[24mm] border border-[#cbd5e0] px-1 py-1">Foto</th>}
                        <th className="border border-[#cbd5e0] px-2 py-1">Esercizio</th>
                        <th className="w-12 border border-[#cbd5e0] px-1 py-1 text-center">Serie</th>
                        <th className="w-16 border border-[#cbd5e0] px-1 py-1 text-center">Ripetiz.</th>
                        <th className="w-16 border border-[#cbd5e0] px-1 py-1 text-center">Recupero</th>
                        <th className="w-16 border border-[#cbd5e0] px-1 py-1 text-center">Carico</th>
                        <th className="w-[38mm] border border-[#cbd5e0] px-2 py-1">Note</th>
                        {withVideo && <th className="w-[17mm] border border-[#cbd5e0] px-1 py-1 text-center">Video</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it, i) => {
                        const ex = it.exercises
                        const video = safeLink(ex?.video_url)
                        const img = it.show_photo !== false ? ex?.images?.[0] : undefined
                        return (
                          <tr key={it.id} className="exercise align-middle">
                            <td className="border border-[#cbd5e0] px-1 py-1.5 text-center font-display text-lg text-[#032143]">{i + 1}</td>
                            {withPhoto && <td className="border border-[#cbd5e0] p-1">{img && <img src={exerciseImg(img) ?? ''} alt="" className="aspect-square w-[22mm] rounded object-cover" />}</td>}
                            <td className="border border-[#cbd5e0] px-2 py-1.5">
                              <div className="font-bold leading-tight">{it.exercise_name}</div>
                              {ex?.equipment && <div className="text-[11px] text-[#4a5568]">{ex.equipment}</div>}
                            </td>
                            <td className="border border-[#cbd5e0] px-1 py-1.5 text-center text-base font-bold">{it.sets}</td>
                            <td className="border border-[#cbd5e0] px-1 py-1.5 text-center text-base font-bold">{it.reps}</td>
                            <td className="border border-[#cbd5e0] px-1 py-1.5 text-center">{fmtRest(it.rest_sec)}</td>
                            <td className="border border-[#cbd5e0] px-1 py-1.5 text-center">{it.load_note}</td>
                            <td className="border border-[#cbd5e0] px-2 py-1.5 text-xs font-semibold text-[#032143]">{it.notes}</td>
                            {withVideo && <td className="border border-[#cbd5e0] p-1 text-center">{video && <QRCodeSVG value={video} size={52} fgColor="#032143" className="mx-auto" />}</td>}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )
        })}

        {withVideo && <footer className="mt-4 text-right text-[10px] text-[#718096]">Inquadra i QR per vedere i video</footer>}
      </article>
    </div>
  )
}

/** Le griglie stampate così come le ha scritte il trainer, con foto e QR del video accanto agli esercizi della libreria. */
function SheetPrint({ plan, withPhoto, withVideo }: { plan: PrintablePlan; withPhoto: boolean; withVideo: boolean }) {
  const byName = new Map<string, WorkoutItem>()
  for (const it of plan.workout_plan_items ?? []) byName.set(`${it.day_label}|${it.exercise_name.toLowerCase()}`, it)
  const cell = 'border border-[#cbd5e0] px-2 py-1.5'
  return (
    <>
      {plan.sheet!.grids.map((g) => {
        const [header = [], ...rows] = g.cells
        const nc = nameCol(header)
        const size = gridSize(g)
        return (
          <section key={g.id} className="day mt-4">
            <h2 className="day-title mb-0 bg-[#032143] px-3 py-1.5 font-display text-xl uppercase tracking-wide text-white">{g.title}</h2>
            <div className="overflow-x-auto print:overflow-visible" style={size !== 100 ? { zoom: size / 100 } : undefined}>
              <table className="plan-grid w-full border-collapse text-left text-sm">
                {header.some((h) => h.trim()) && (
                  <thead>
                    <tr className="bg-[#FCF8ED] text-[10px] uppercase tracking-wide text-[#4a5568]">
                      {withPhoto && <th className="w-[24mm] border border-[#cbd5e0] px-1 py-1">Foto</th>}
                      {header.map((h, j) => (
                        <th key={j} className="border border-[#cbd5e0] px-2 py-1">
                          {h}
                        </th>
                      ))}
                      {withVideo && <th className="w-[17mm] border border-[#cbd5e0] px-1 py-1 text-center">Video</th>}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {rows.map((r, i) => {
                    const it = byName.get(`${g.title}|${cleanName(r[nc] ?? '').toLowerCase()}`)
                    const img = it?.show_photo !== false ? it?.exercises?.images?.[0] : undefined
                    const video = safeLink(it?.exercises?.video_url)
                    return (
                      <tr key={i} className="exercise align-middle">
                        {withPhoto && <td className="border border-[#cbd5e0] p-1">{img && <img src={exerciseImg(img) ?? ''} alt="" className="aspect-square w-[22mm] rounded object-cover" />}</td>}
                        {r.map((v, j) => (
                          <td key={j} className={`${cell} ${j === nc ? 'whitespace-nowrap font-bold' : 'whitespace-pre-line'} h-8`}>
                            {v}
                          </td>
                        ))}
                        {withVideo && <td className="border border-[#cbd5e0] p-1 text-center">{video && <QRCodeSVG value={video} size={52} fgColor="#032143" className="mx-auto" />}</td>}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}
    </>
  )
}
