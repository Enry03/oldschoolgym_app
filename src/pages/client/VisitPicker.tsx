import { format } from 'date-fns'
import { CalendarClock, X } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button, Card } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { useAsync } from '../../lib/hooks'
import { errMsg, supabase } from '../../lib/supabase'

// Prenotazione facoltativa di una fascia di un'ora in sala (niente corsi: si entra anche senza prenotare).
// Serve al trainer per sapere chi arriva e al cliente per evitare le ore piene.

interface Slot {
  start_time: string
  booked: number
  mine: boolean
}

export default function VisitPicker({ day }: { day: Date }) {
  const { settings } = useAuth()
  const iso = format(day, 'yyyy-MM-dd')
  const cap = settings?.max_capacity ?? 8
  const [busy, setBusy] = useState<string | null>(null)
  const { data, reload } = useAsync(async () => {
    const [sl, mine] = await Promise.all([
      supabase.rpc('visit_slots', { p_day: iso }),
      supabase.from('visit_bookings').select('id, start_time, status').eq('day', iso).neq('status', 'cancelled').maybeSingle(),
    ])
    if (sl.error) throw sl.error
    return { slots: (sl.data as Slot[]) ?? [], mine: mine.data as { id: string; start_time: string; status: string } | null }
  }, [iso])

  const now = new Date()
  const slots = (data?.slots ?? []).filter((s) => new Date(`${iso}T${s.start_time}`) > new Date(now.getTime() - 30 * 60_000))
  if (!data || (!slots.length && !data.mine)) return null

  async function book(s: Slot) {
    setBusy(s.start_time)
    const { error } = await supabase.rpc('book_visit', { p_day: iso, p_start: s.start_time })
    setBusy(null)
    if (error) return toast.error(errMsg(error))
    toast.success(`Prenotato alle ${s.start_time.slice(0, 5)}. Se non vieni, annulla qui.`)
    reload()
  }
  async function cancel() {
    if (!data?.mine) return
    setBusy('x')
    const { error } = await supabase.rpc('cancel_visit', { p_id: data.mine.id })
    setBusy(null)
    if (error) return toast.error(errMsg(error))
    toast.success('Prenotazione annullata')
    reload()
  }

  return (
    <Card className="mt-4 p-4">
      <div className="flex items-center gap-2 font-semibold">
        <CalendarClock className="size-4 text-gold" /> Quando vieni in sala?
      </div>
      {data.mine ? (
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-sm">
            {data.mine.status === 'attended' ? 'Sei entrato. Buon allenamento' : <>Hai prenotato alle <b className="text-gold">{data.mine.start_time.slice(0, 5)}</b>, per un'ora.</>}
          </p>
          {data.mine.status === 'booked' && (
            <Button size="sm" variant="ghost" icon={<X className="size-4" />} loading={busy === 'x'} onClick={cancel}>
              Annulla
            </Button>
          )}
        </div>
      ) : (
        <>
          <p className="mt-1 text-xs text-muted">Facoltativo: entri anche senza prenotare. Se l'appuntamento l'hai già preso col trainer, non serve.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {slots.map((s) => {
              const full = s.booked >= cap
              return (
                <button
                  key={s.start_time}
                  type="button"
                  disabled={full || busy !== null}
                  onClick={() => book(s)}
                  aria-label={`Prenota alle ${s.start_time.slice(0, 5)}, ${full ? 'pieno' : `${s.booked} persone su ${cap}`}`}
                  className="flex flex-col items-center rounded-xl bg-white/5 px-3 py-1.5 text-sm tabular-nums transition hover:bg-gold/15 disabled:opacity-40"
                >
                  <span className="font-semibold">{s.start_time.slice(0, 5)}</span>
                  <span className={`text-[10px] ${full ? 'text-danger' : s.booked >= cap - 2 ? 'text-gold' : 'text-muted'}`}>{full ? 'pieno' : `${s.booked}/${cap}`}</span>
                </button>
              )
            })}
          </div>
        </>
      )}
    </Card>
  )
}
