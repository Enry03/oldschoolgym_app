import { Copy, MonitorSmartphone, Plus, Printer, RefreshCw, ShieldOff, Tablet } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Badge, Button, Card, Empty, Field, Input, Loading, PageHeader, SectionTitle, Sheet } from '../../components/ui'
import { fmtDate, fmtRelative } from '../../lib/format'
import { useAsync } from '../../lib/hooks'
import { errMsg, supabase } from '../../lib/supabase'

interface Device {
  id: string
  name: string
  created_at: string
  last_seen_at: string | null
  last_user_agent: string | null
  revoked_at: string | null
  checkins_today: number
}

export default function Tablets() {
  const [name, setName] = useState('Tablet ingresso')
  const [creating, setCreating] = useState(false)
  const [link, setLink] = useState<string | null>(null)
  const { data, loading, reload } = useAsync(async () => {
    const { data, error } = await supabase.rpc('admin_kiosk_list')
    if (error) throw error
    return (data as Device[]) ?? []
  })

  async function create() {
    setCreating(true)
    const { data: secret, error } = await supabase.rpc('admin_kiosk_create', { p_name: name })
    setCreating(false)
    if (error) return toast.error(errMsg(error))
    setLink(`${window.location.origin}/kiosk#${secret as string}`)
    reload()
  }

  async function revoke(d: Device) {
    if (!window.confirm(`Scollegare "${d.name}"? Il tablet smetterà subito di mostrare il QR.`)) return
    const { error } = await supabase.rpc('admin_kiosk_revoke', { p_id: d.id })
    if (error) return toast.error(errMsg(error))
    toast.success('Tablet scollegato')
    reload()
  }

  const online = (d: Device) => d.last_seen_at && Date.now() - new Date(d.last_seen_at).getTime() < 3 * 60_000

  return (
    <div>
      <PageHeader title="QR ingresso" kicker="Check-in con QR" back="/staff/altro" />
      <FixedQr />

      <SectionTitle>Tablet (facoltativo)</SectionTitle>
      <Card className="p-4">
        <p className="text-sm text-muted">
          Il tablet all'ingresso mostra un QR che cambia ogni 30 secondi ed è valido una sola volta. Il cliente lo inquadra dall'app con il pulsante <b>Entra</b>. Il tablet non ha accesso ai dati dei clienti: vede solo nome e foto di chi entra in quel momento.
        </p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label="Nome del tablet">
              <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <Button icon={<Plus className="size-4" />} loading={creating} onClick={create}>
            Collega un tablet
          </Button>
        </div>
      </Card>

      <SectionTitle>Tablet collegati</SectionTitle>
      {loading && !data ? (
        <Loading rows={2} />
      ) : !data?.length ? (
        <Empty icon={<Tablet className="size-8" />} title="Nessun tablet" text="Collega il tablet Samsung dell'ingresso per attivare il check-in con QR." />
      ) : (
        <div className="space-y-2">
          {data.map((d) => (
            <Card key={d.id} className="flex items-center gap-3 p-4">
              <span className="grid size-11 place-items-center rounded-xl bg-gold/15 text-gold">
                <MonitorSmartphone className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-semibold">
                  {d.name}
                  {d.revoked_at ? <Badge tone="red">Scollegato</Badge> : online(d) ? <Badge tone="green">Online</Badge> : <Badge>Offline</Badge>}
                </div>
                <div className="truncate text-xs text-muted">
                  {d.last_seen_at ? `Ultimo contatto ${fmtRelative(d.last_seen_at)}` : 'Mai collegato'} · {d.checkins_today} ingressi oggi
                </div>
              </div>
              {!d.revoked_at && (
                <Button size="sm" variant="danger" icon={<ShieldOff className="size-4" />} onClick={() => revoke(d)}>
                  Scollega
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}

      <Sheet open={!!link} onClose={() => setLink(null)} title="Apri questo link sul tablet">
        {link && (
          <div className="space-y-4 text-center">
            <p className="text-sm text-muted">Inquadra il QR con la fotocamera del tablet (o copia il link e aprilo in Chrome sul tablet). Per sicurezza il link viene mostrato una sola volta: non mandarlo a nessuno.</p>
            <div className="mx-auto w-fit rounded-2xl bg-white p-4">
              <QRCodeSVG value={link} size={220} level="M" />
            </div>
            <Button
              variant="ghost"
              icon={<Copy className="size-4" />}
              onClick={() => navigator.clipboard.writeText(link).then(() => toast.success('Link copiato'))}
            >
              Copia link
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  )
}

/* ---------- QR fisso da appendere al muro ---------- */
// Il QR è un link alla pagina "Entra" dell'app: il cliente lo inquadra con la fotocamera (o dal pulsante Entra)
// e l'ingresso si segna sulla sua tessera. Vale solo in orario di apertura e una volta al giorno.
function FixedQr() {
  const svgBox = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const { data, error, reload } = useAsync(async () => {
    const { data, error } = await supabase.rpc('admin_gym_qr')
    if (error) throw error
    return data as { code: string; created_at: string }
  })
  // sempre il dominio della palestra (anche se la pagina è aperta da un altro indirizzo): è quello che il cliente controlla sul foglio
  const site = import.meta.env.PROD ? 'https://oldschoolgympineto.it' : window.location.origin
  const url = data ? `${site}/app/entra?q=${data.code}` : ''
  const host = new URL(site).host

  function print() {
    const svg = svgBox.current?.innerHTML
    const w = window.open('', '_blank')
    if (!svg || !w) return toast.error('Il browser ha bloccato la finestra di stampa')
    w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8"><title>QR ingresso</title>
<style>body{font-family:system-ui,sans-serif;text-align:center;margin:0;padding:12mm;color:#0B2A55}h1{font-size:30pt;margin:0 0 4mm}p{font-size:15pt;margin:2mm 0}svg{width:120mm;height:120mm;margin:8mm auto}small{font-size:11pt;color:#555}</style>
</head><body><h1>OldSchool Gym</h1><p><b>Segna il tuo ingresso</b></p><p>Inquadra il QR con la fotocamera o con il pulsante <b>Entra</b> dell'app</p>${svg}
<p>Il link deve essere <b>${host}</b>. Non inserire mai la password se il link è diverso.</p><small>Valido solo negli orari di apertura, un ingresso al giorno.</small></body></html>`)
    w.document.close()
    w.focus()
    w.print()
  }

  async function rotate() {
    if (!confirm('Cambiare il QR? Quello appeso smetterà subito di funzionare e dovrai stampare e appendere quello nuovo.')) return
    setBusy(true)
    const { error } = await supabase.rpc('admin_gym_qr', { p_rotate: true })
    setBusy(false)
    if (error) return toast.error(errMsg(error))
    toast.success('QR cambiato: stampa quello nuovo')
    reload()
  }

  if (error) return <Card className="p-4 text-sm text-muted">Solo l'admin vede e stampa il QR dell'ingresso.</Card>
  if (!data) return <Loading rows={1} />
  return (
    <Card className="p-4">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div ref={svgBox} className="rounded-2xl bg-white p-3">
          <QRCodeSVG value={url} size={180} level="M" fgColor="#0B2A55" bgColor="#ffffff" />
        </div>
        <div className="min-w-0 flex-1 space-y-2 text-sm text-muted">
          <p>
            <b className="text-cream">QR fisso da appendere all'ingresso.</b> Il cliente lo inquadra con la fotocamera del telefono o dal pulsante <b>Entra</b> dell'app: l'ingresso si segna da solo, con data e ora, sulla sua tessera.
          </p>
          <p>Vale solo negli orari di apertura e una volta al giorno. Gli ingressi li vedi in Check-in e li puoi annullare.</p>
          <p className="text-xs">Creato il {fmtDate(data.created_at, 'd MMM yyyy')}. Se vedi ingressi strani (per esempio qualcuno lo ha fotografato e lo usa da casa), cambialo: il vecchio smette di funzionare.</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" icon={<Printer className="size-4" />} onClick={print}>
              Stampa
            </Button>
            <Button size="sm" variant="ghost" icon={<RefreshCw className="size-4" />} loading={busy} onClick={rotate}>
              Cambia QR
            </Button>
          </div>
        </div>
      </div>
    </Card>
  )
}
