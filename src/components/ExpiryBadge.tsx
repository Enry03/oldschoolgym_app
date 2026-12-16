import { fmtDate, isoDate } from '../lib/format'
import { Badge } from './ui'

/** "Scade il 12/01" (giallo nell'ultima settimana, rosso se scaduta). */
export function ExpiryBadge({ date }: { date: string }) {
  const days = Math.round((new Date(`${date}T12:00:00`).getTime() - new Date(`${isoDate()}T12:00:00`).getTime()) / 86400000)
  return <Badge tone={days < 0 ? 'red' : days <= 7 ? 'gold' : 'gray'}>{days < 0 ? `Scaduta il ${fmtDate(date)}` : `Scade il ${fmtDate(date)}`}</Badge>
}
