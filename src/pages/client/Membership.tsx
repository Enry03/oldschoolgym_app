import { m } from 'motion/react'
import { CreditCard, Printer, Receipt } from 'lucide-react'
import { useState } from 'react'
import { Badge, Card, Empty, Loading, PageHeader, SectionTitle, Sheet, Button, Logo } from '../../components/ui'
import { useAuth } from '../../context/AuthContext'
import { cardCount, daysUntil, euro, fmtDate, fullName, methodLabel } from '../../lib/format'
import { useAsync } from '../../lib/hooks'
import { supabase } from '../../lib/supabase'
import { ExpiryBadge } from '../../components/ExpiryBadge'
import type { ManualCard, Membership, Payment, Plan } from '../../lib/types'

export const statusBadge = (m: Membership) => {
  const left = daysUntil(m.end_date)
  if (m.status === 'suspended') return <Badge tone="blue">Sospeso</Badge>
  if (m.status === 'cancelled') return <Badge>Annullato</Badge>
  if (m.status === 'expired' || (left !== null && left < 0)) return <Badge tone="red">Scaduto</Badge>
  if (left !== null && left <= 7) return <Badge tone="gold">Scade tra {left} gg</Badge>
  return <Badge tone="green">Attivo</Badge>
}

export default function MembershipPage() {
  const { profile } = useAuth()
  const [receipt, setReceipt] = useState<Payment | null>(null)
  const { data, loading } = useAsync(async () => {
    const [m, p, pl, k] = await Promise.all([
      supabase.from('memberships').select('*').eq('user_id', profile!.id).order('start_date', { ascending: false }),
      supabase.from('payments').select('*').eq('user_id', profile!.id).order('created_at', { ascending: false }),
      supabase.from('plans').select('*').eq('is_active', true).order('sort'),
      supabase.rpc('my_manual_cards'),
    ])
    return { memberships: (m.data as Membership[]) ?? [], payments: (p.data as Payment[]) ?? [], plans: (pl.data as Plan[]) ?? [], cards: (k.data as ManualCard[]) ?? [] }
  }, [profile?.id])

  if (loading || !data) return <Loading rows={4} />
  const current = data.memberships[0]

  return (
    <div>
      <PageHeader title="Abbonamento" back kicker="Stato e pagamenti" />
      {current ? (
        <m.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }} className="relative overflow-hidden rounded-2xl border border-line/50 bg-surface-2 p-5">
                    <div className="relative flex items-start justify-between">
            <div>
              <div className="text-xs font-medium text-gold">Tessera</div>
              <div className="mt-1 text-2xl font-semibold leading-none">{current.plan_name}</div>
            </div>
            <Logo size={56} />
          </div>
          <div className="relative mt-6 grid grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-[11px] text-muted">Inizio</div>
              <div className="font-semibold">{fmtDate(current.start_date, 'd MMM yy')}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Scadenza</div>
              <div className="font-semibold">{current.end_date ? fmtDate(current.end_date, 'd MMM yy') : '—'}</div>
            </div>
            <div>
              <div className="text-[11px] text-muted">Ingressi</div>
              <div className="font-semibold">{current.entries_left ?? '∞'}</div>
            </div>
          </div>
          <div className="relative mt-5 flex items-center justify-between">
            <span className="text-sm text-cream/80">{fullName(profile)}</span>
            {statusBadge(current)}
          </div>
          {current.valid_days != null && current.status === 'active' && (
            <p className="relative mt-3 text-xs text-muted">La scadenza tiene già conto dei giorni di chiusura della palestra (li vedi nel calendario).</p>
          )}
          {current.status === 'suspended' && current.suspended_from && (
            <p className="relative mt-3 text-xs text-white/70">
              Sospeso dal {fmtDate(current.suspended_from)} al {fmtDate(current.suspended_to)}: la scadenza è stata posticipata.
            </p>
          )}
        </m.div>
      ) : (
        <Empty icon={<CreditCard className="size-7" />} title="Nessun abbonamento" text="Passa in reception per scegliere il piano più adatto a te." />
      )}

      {data.payments.some((p) => p.status === 'pending') && (
        <Card className="mt-4 border-gold/50 bg-gold/10">
          <div className="font-semibold text-gold">Pagamento in sospeso</div>
          {data.payments
            .filter((p) => p.status === 'pending')
            .map((p) => (
              <div key={p.id} className="mt-1 flex justify-between text-sm">
                <span>
                  {p.description} {p.due_date && `· entro il ${fmtDate(p.due_date)}`}
                </span>
                <span className="font-bold">{euro(p.amount_cents)}</span>
              </div>
            ))}
        </Card>
      )}

      {data.cards.length > 0 && (
        <>
          <SectionTitle>Tessere ingressi</SectionTitle>
          <div className="space-y-3">
            {data.cards.map((k) => (
              <CardView key={k.id} card={k} />
            ))}
          </div>
        </>
      )}

      <SectionTitle>Pagamenti e ricevute</SectionTitle>
      {data.payments.filter((p) => p.status === 'paid' && !p.voided_at).length === 0 ? (
        <p className="text-sm text-muted">Nessun pagamento registrato.</p>
      ) : (
        <div className="space-y-2">
          {data.payments
            .filter((p) => p.status === 'paid' && !p.voided_at)
            .map((p) => (
              <button key={p.id} onClick={() => setReceipt(p)} className="card flex w-full items-center gap-3 p-3 text-left">
                <div className="grid size-10 place-items-center rounded-xl bg-success/15 text-success">
                  <Receipt className="size-5" />
                </div>
                <div className="flex-1">
                  <div className="text-sm font-semibold">{p.description}</div>
                  <div className="text-xs text-muted">
                    {fmtDate(p.paid_at ?? p.created_at)} · {methodLabel[p.method]}
                  </div>
                </div>
                <div className="font-display text-xl">{euro(p.amount_cents)}</div>
              </button>
            ))}
        </div>
      )}

      {data.memberships.length > 1 && (
        <>
          <SectionTitle>Storico abbonamenti</SectionTitle>
          <div className="space-y-2">
            {data.memberships.slice(1).map((m) => (
              <div key={m.id} className="flex items-center justify-between rounded-2xl bg-surface/50 px-4 py-3 text-sm">
                <span>{m.plan_name}</span>
                <span className="text-muted">
                  {fmtDate(m.start_date, 'MMM yy')} → {fmtDate(m.end_date, 'MMM yy')}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      <SectionTitle>Listino</SectionTitle>
      <div className="card divide-y divide-line/50 p-0">
        {data.plans.map((p) => (
          <div key={p.id} className="flex items-baseline gap-3 p-4">
            <div className="min-w-0 flex-1">
              <div className="font-medium">{p.name}</div>
              {p.description && <p className="mt-0.5 text-xs text-muted">{p.description}</p>}
            </div>
            <div className="font-semibold tabular-nums text-gold">{euro(p.price_cents)}</div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted">Rinnovi e nuovi carnet si fanno in reception</p>

      <Sheet open={!!receipt} onClose={() => setReceipt(null)} title="Ricevuta" footer={<Button block icon={<Printer className="size-4" />} onClick={() => window.print()}>Stampa / salva PDF</Button>}>
        {receipt && (
          <div id="print-area" className="rounded-2xl bg-cream p-5 text-ink">
            <div className="flex items-center justify-between">
              <Logo size={54} />
              <div className="text-right text-xs">
                <div className="font-bold">Ricevuta n. {receipt.receipt_number}</div>
                <div>{fmtDate(receipt.paid_at ?? receipt.created_at)}</div>
              </div>
            </div>
            <div className="mt-4 text-sm">
              Ricevuto da <b>{fullName(profile)}</b>
            </div>
            <div className="mt-3 flex justify-between border-y border-ink/15 py-3 text-sm">
              <span>{receipt.description}</span>
              <b>{euro(receipt.amount_cents)}</b>
            </div>
            <div className="mt-2 text-xs text-ink/60">Metodo: {methodLabel[receipt.method]}. Documento non fiscale.</div>
          </div>
        )}
      </Sheet>
    </div>
  )
}

/** Tessera ingressi segnata dallo staff (cliente a mano collegato all'account): solo lettura. */
function CardView({ card }: { card: ManualCard }) {
  const n = cardCount(card)
  const boxes = card.layout === 'boxes'
  const ncols = card.cells[0]?.length ?? 1
  return (
    <div className="card p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-semibold">{card.title}</span>
        <Badge tone={card.paid ? 'green' : 'red'}>{card.paid ? 'Pagata' : 'Da pagare'}</Badge>
        {card.completed && <Badge tone="blue">Conclusa</Badge>}
        {card.expires_on && !card.completed && <ExpiryBadge date={card.expires_on} />}
      </div>
      <div className="mb-3 text-sm">
        Ingressi <strong className="text-gold">{n.used}</strong> / {n.total}
        {card.paid && card.amount_cents != null && <span className="text-muted"> · {euro(card.amount_cents)}</span>}
        {card.expires_on && !card.completed && (
          <div className="mt-1 text-xs text-muted">
            Valida dal {fmtDate(card.starts_on)} al {fmtDate(card.expires_on)}: i giorni di chiusura della palestra sono già aggiunti.
          </div>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <tbody>
            {card.cells.map((row, r) => (
              <tr key={r} className={!boxes && r === 0 ? 'bg-white/5 text-xs text-muted' : 'border-t border-line'}>
                {row.map((v, c) => (
                  <td key={c} className={`px-2 py-1.5 ${boxes ? 'text-center' : ''} ${boxes && v.trim() ? 'text-gold' : ''}`} style={boxes ? { width: `${100 / ncols}%` } : undefined}>
                    {v || (boxes ? <span className="text-muted/40">{r * ncols + c + 1}</span> : '')}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
