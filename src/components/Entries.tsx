import { CalendarPlus, Check, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { fmtDate } from '../lib/format'
import { errMsg, supabase } from '../lib/supabase'
import { Avatar, Badge, Button, Input } from './ui'

// Ingressi (checkins) visti dallo staff: segnare a mano, anche un altro giorno, e annullare.
// Tutto passa dal database (staff_checkin / staff_cancel_checkin), che scrive anche la tessera.

export interface CheckinRow {
  id: string
  checked_at: string
  allowed: boolean
  reason: string | null
  method: 'staff' | 'kiosk' | 'qr'
  card_mark: { v: string[] } | null
  cancelled_at: string | null
  profiles?: { first_name: string; last_name: string; avatar_url?: string | null } | null
}

export interface CheckinResult {
  allowed: boolean
  duplicate?: boolean
  reason: string | null
  plan?: string | null
  entries_left?: number | null
  card_mark?: string[] | null
}

const methodText = { qr: 'QR', kiosk: 'Tablet', staff: 'Staff' } as const

/** Messaggio per lo staff dopo un ingresso segnato */
export function toastCheckin(r: CheckinResult) {
  if (!r.allowed) return toast.error(r.reason ?? 'Ingresso non registrato')
  if (r.duplicate) return toast('Ingresso già registrato in quell\'orario')
  const where = r.card_mark?.length ? ` · segnato "${r.card_mark.join(' ')}" su ${r.plan ?? 'tessera'}` : r.plan ? ` · ${r.plan}` : ''
  toast.success('Ingresso registrato' + where, { description: r.reason ?? undefined })
}

/** "Segna ingresso" adesso, oppure con data e ora (per chi non usa l'app o se ne è dimenticato) */
export function StaffEntryButton({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [other, setOther] = useState(false)
  const [at, setAt] = useState('')

  async function mark(when?: string) {
    setBusy(true)
    const { data, error } = await supabase.rpc('staff_checkin', { p_user: userId, p_at: when ? new Date(when).toISOString() : null })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    toastCheckin(data as CheckinResult)
    setOther(false)
    onDone()
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" icon={<Check className="size-4" />} loading={busy && !other} onClick={() => mark()}>
        Segna ingresso ora
      </Button>
      {other ? (
        <>
          <Input type="datetime-local" aria-label="Data e ora dell'ingresso" className="h-9 w-auto" value={at} max={fmtDate(new Date(), "yyyy-MM-dd'T'HH:mm")} onChange={(e) => setAt(e.target.value)} />
          <Button size="sm" variant="ghost" loading={busy} disabled={!at} onClick={() => mark(at)}>
            Segna
          </Button>
        </>
      ) : (
        <Button size="sm" variant="ghost" icon={<CalendarPlus className="size-4" />} onClick={() => setOther(true)}>
          Altro giorno
        </Button>
      )}
    </div>
  )
}

/** Elenco ingressi con "Annulla" (la casella della tessera torna vuota, l'ingresso torna sull'abbonamento) */
export function CheckinList({ rows, onChanged, showName }: { rows: CheckinRow[]; onChanged: () => void; showName?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null)

  async function cancel(x: CheckinRow) {
    if (!confirm(`Annullare l'ingresso del ${fmtDate(x.checked_at, 'd MMM HH:mm')}? Se era segnato sulla tessera, la casella torna vuota.`)) return
    setBusy(x.id)
    const { error } = await supabase.rpc('staff_cancel_checkin', { p_id: x.id })
    setBusy(null)
    if (error) return toast.error(errMsg(error))
    toast.success('Ingresso annullato')
    onChanged()
  }

  if (!rows.length) return <p className="text-sm text-muted">Nessun ingresso.</p>
  return (
    <div className="space-y-1.5">
      {rows.map((x) => (
        <div key={x.id} className="flex items-center gap-2 rounded-xl bg-surface/50 px-3 py-2 text-sm">
          {/* con la foto lo staff riconosce chi è entrato davvero (account prestati) */}
          {showName && <Avatar p={x.profiles} size={36} />}
          <div className="min-w-0 flex-1">
            <div className={x.cancelled_at ? 'text-muted line-through' : ''}>
              {showName && x.profiles && <b className="mr-1">{x.profiles.first_name} {x.profiles.last_name} ·</b>}
              {fmtDate(x.checked_at, showName ? 'HH:mm' : 'EEE d MMM · HH:mm')}
            </div>
            <div className="truncate text-xs text-muted">
              {methodText[x.method] ?? x.method}
              {x.card_mark?.v?.length ? ` · tessera "${x.card_mark.v.join(' ')}"` : ''}
              {x.reason && !x.cancelled_at ? ` · ${x.reason}` : ''}
            </div>
          </div>
          {x.cancelled_at ? (
            <Badge>Annullato</Badge>
          ) : x.allowed ? (
            <>
              <Badge tone="green">OK</Badge>
              <button type="button" aria-label="Annulla ingresso" title="Annulla ingresso" disabled={busy === x.id} onClick={() => cancel(x)} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-white/5 hover:text-danger disabled:opacity-50">
                <Undo2 className="size-4" />
              </button>
            </>
          ) : (
            <Badge tone="red">Rifiutato</Badge>
          )}
        </div>
      ))}
    </div>
  )
}
