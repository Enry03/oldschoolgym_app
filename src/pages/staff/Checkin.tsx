import { AnimatePresence, m } from 'motion/react'
import { Camera, CameraOff, CheckCircle2, Search, XCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CheckinList, toastCheckin, type CheckinResult, type CheckinRow } from '../../components/Entries'
import { Avatar, Badge, Button, Input, PageHeader, SectionTitle } from '../../components/ui'
import { fmtDate, fullName, isoDate } from '../../lib/format'
import { useAsync } from '../../lib/hooks'
import { errMsg, supabase } from '../../lib/supabase'
import type { Profile } from '../../lib/types'

interface Result {
  found: boolean
  allowed: boolean
  duplicate?: boolean
  reason: string | null
  name?: string
  avatar_url?: string | null
  plan?: string | null
  end_date?: string | null
  entries_left?: number | null
  certificate_ok?: boolean
}

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = ok ? 880 : 220
    o.connect(g)
    g.connect(ctx.destination)
    g.gain.setValueAtTime(0.15, ctx.currentTime)
    o.start()
    o.stop(ctx.currentTime + (ok ? 0.15 : 0.4))
    navigator.vibrate?.(ok ? 80 : [100, 60, 100])
  } catch {
    /* audio non disponibile */
  }
}

export default function Checkin() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const controls = useRef<{ stop: () => void } | null>(null)
  const busy = useRef(false)
  const [on, setOn] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Profile[]>([])
  const today = useAsync(async () => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    const [ci, vb] = await Promise.all([
      supabase.from('checkins').select('*, profiles!checkins_user_id_fkey(first_name, last_name, avatar_url)').gte('checked_at', start.toISOString()).order('checked_at', { ascending: false }).limit(100),
      supabase.from('visit_bookings').select('id, start_time, note, status, profiles!visit_bookings_user_id_fkey(first_name, last_name)').eq('day', isoDate(new Date())).neq('status', 'cancelled').order('start_time'),
    ])
    return {
      checkins: (ci.data as CheckinRow[]) ?? [],
      visits: (vb.data as unknown as { id: string; start_time: string; note: string | null; status: string; profiles: { first_name: string; last_name: string } | null }[]) ?? [],
    }
  })
  const reloadToday = today.reload

  // ingresso dalla ricerca (anche clienti senza app): segna anche la tessera
  async function manual(p: Profile) {
    const { data, error } = await supabase.rpc('staff_checkin', { p_user: p.id })
    if (error) return toast.error(errMsg(error))
    toastCheckin(data as CheckinResult)
    beep((data as CheckinResult).allowed)
    reloadToday()
  }

  const doCheckin = useCallback(async (token: string) => {
    if (busy.current) return
    busy.current = true
    const { data, error } = await supabase.rpc('checkin', { p_token: token })
    if (error) {
      toast.error(errMsg(error))
    } else {
      const r = data as Result
      setResult(r)
      beep(r.allowed)
      setTimeout(() => setResult(null), 4000)
      reloadToday()
    }
    setTimeout(() => (busy.current = false), 2500)
  }, [reloadToday])

  async function start() {
    try {
      const { BrowserQRCodeReader } = await import('@zxing/browser')
      const reader = new BrowserQRCodeReader()
      setOn(true)
      controls.current = await reader.decodeFromVideoDevice(undefined, videoRef.current!, (res) => {
        const text = res?.getText()
        if (!text) return
        const m = text.match(/^OSG:([0-9a-f-]{36})$/i)
        if (m) doCheckin(m[1])
      })
    } catch (e) {
      setOn(false)
      toast.error('Impossibile accedere alla fotocamera: ' + errMsg(e))
    }
  }
  function stop() {
    controls.current?.stop()
    controls.current = null
    setOn(false)
  }
  useEffect(() => () => controls.current?.stop(), [])

  useEffect(() => {
    const s = q.trim()
    if (s.length < 2) return setFound([])
    const t = setTimeout(async () => {
      // ogni parola deve comparire in nome, cognome o telefono: così "Mario Rossi" trova Mario Rossi
      const words = s.replace(/[%_,()\\*."]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4)
      if (!words.length) return setFound([])
      let query = supabase.from('profiles').select('*')
      for (const w of words) {
        const like = `%${w}%`
        query = query.or(`first_name.ilike.${like},last_name.ilike.${like},phone.ilike.${like}`)
      }
      const { data } = await query.limit(8)
      setFound((data as Profile[]) ?? [])
    }, 250)
    return () => clearTimeout(t)
  }, [q])

  return (
    <div>
      <PageHeader title="Check-in" kicker="Ingressi di oggi, pass personale o ricerca" />
      <div className="relative mx-auto aspect-square max-w-sm overflow-hidden rounded-3xl bg-night">
        <video ref={videoRef} className={`size-full object-cover ${on ? '' : 'hidden'}`} muted playsInline />
        {!on && (
          <div className="grid size-full place-items-center">
            <div className="text-center">
              <Camera className="mx-auto size-12 text-gold" />
              <p className="mt-3 text-sm text-muted">Attiva la fotocamera per leggere i QR</p>
            </div>
          </div>
        )}
        {on && (
          <>
            <div className="pointer-events-none absolute inset-10 rounded-3xl border-2 border-gold/80" />
            <m.div className="pointer-events-none absolute inset-x-10 h-0.5 bg-gold" animate={{ top: ['12%', '86%', '12%'] }} transition={{ repeat: Infinity, duration: 2.4, ease: 'easeInOut' }} />
          </>
        )}
        <AnimatePresence>
          {result && (
            <m.div initial={{ opacity: 0, scale: 1.1 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className={`absolute inset-0 grid place-items-center p-6 text-center ${result.allowed ? 'bg-success/95 text-ink' : 'bg-danger/95 text-white'}`}>
              <div>
                <m.div initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}>
                  {result.allowed ? <CheckCircle2 className="mx-auto size-20" /> : <XCircle className="mx-auto size-20" />}
                </m.div>
                {result.found && (
                  <div className="mt-3 flex flex-col items-center">
                    <Avatar p={{ first_name: result.name?.split(' ')[0], last_name: result.name?.split(' ')[1], avatar_url: result.avatar_url }} size={56} />
                    <div className="mt-2 text-2xl font-semibold leading-none">{result.name}</div>
                  </div>
                )}
                <div className="mt-2 text-lg font-bold">{result.allowed ? (result.duplicate ? 'Già entrato' : 'Benvenuto!') : result.reason}</div>
                {result.plan && (
                  <div className="mt-1 text-sm opacity-80">
                    {result.plan}
                    {result.end_date && ` · fino al ${fmtDate(result.end_date)}`}
                    {result.entries_left != null && ` · ${result.entries_left} ingressi`}
                  </div>
                )}
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>
      <div className="mx-auto mt-4 max-w-sm">
        {on ? (
          <Button block variant="ghost" icon={<CameraOff className="size-4" />} onClick={stop}>
            Ferma fotocamera
          </Button>
        ) : (
          <Button block size="lg" icon={<Camera className="size-5" />} onClick={start}>
            Avvia scanner
          </Button>
        )}
      </div>

      <SectionTitle>Check-in manuale</SectionTitle>
      <div className="relative">
        <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input className="pl-10" placeholder="Cerca cliente per nome o telefono" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="mt-3 space-y-2">
        {found.map((p) => (
          <div key={p.id} className="card flex items-center gap-3 p-3">
            <Avatar p={p} size={40} />
            <div className="flex-1 font-semibold">{fullName(p)}</div>
            <Button size="sm" onClick={() => manual(p)}>
              Registra ingresso
            </Button>
          </div>
        ))}
      </div>

      <SectionTitle>Prenotati oggi</SectionTitle>
      {today.data?.visits.length ? (
        <div className="space-y-1.5">
          {today.data.visits.map((v) => (
            <div key={v.id} className="flex items-center gap-2 rounded-xl bg-surface/50 px-3 py-2 text-sm">
              <b className="w-12 tabular-nums">{v.start_time.slice(0, 5)}</b>
              <span className="min-w-0 flex-1 truncate">
                {v.profiles ? `${v.profiles.first_name} ${v.profiles.last_name}` : '—'}
                {v.note && <span className="text-muted"> · {v.note}</span>}
              </span>
              <Badge tone={v.status === 'attended' ? 'green' : 'gold'}>{v.status === 'attended' ? 'Entrato' : 'Atteso'}</Badge>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted">Nessuna fascia prenotata per oggi. La prenotazione è facoltativa: chi viene senza prenotare entra lo stesso.</p>
      )}

      <SectionTitle>Ingressi di oggi</SectionTitle>
      <CheckinList rows={today.data?.checkins ?? []} onChanged={reloadToday} showName />
    </div>
  )
}
