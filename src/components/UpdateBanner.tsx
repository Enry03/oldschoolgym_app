/// <reference types="vite-plugin-pwa/react" />
import { AnimatePresence, m } from 'motion/react'
import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from './ui'

// Controlla se è uscita una nuova versione ogni 30 minuti e ogni volta che l'app torna in primo piano
// (sul telefono la PWA resta aperta in background per giorni e senza questo non se ne accorgerebbe).
const CHECK_MS = 30 * 60 * 1000

export function UpdateBanner() {
  const { pathname } = useLocation()
  const [busy, setBusy] = useState(false)
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return
      const check = () => {
        if (document.visibilityState === 'visible' && navigator.onLine && !reg.installing) reg.update().catch(() => {})
      }
      setInterval(check, CHECK_MS)
      document.addEventListener('visibilitychange', check)
    },
  })

  // il tablet in kiosk non ha nessuno che tocca "Aggiorna": si aggiorna da solo
  const kiosk = pathname === '/kiosk'
  useEffect(() => {
    if (needRefresh && kiosk) void updateServiceWorker(true)
  }, [needRefresh, kiosk, updateServiceWorker])

  async function update() {
    setBusy(true)
    await updateServiceWorker(true)
    // se il nuovo service worker non prende il controllo (raro), ricarica comunque
    setTimeout(() => window.location.reload(), 3000)
  }

  return (
    <AnimatePresence>
      {needRefresh && !kiosk && (
        <m.div
          role="status"
          initial={{ y: -40, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -40, opacity: 0 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-x-2 top-[max(0.5rem,env(safe-area-inset-top))] z-[60] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-gold/40 bg-night px-4 py-3 shadow-2xl"
        >
          <RefreshCw className="size-5 shrink-0 text-gold" aria-hidden />
          <p className="flex-1 text-sm leading-snug text-cream">
            <b>Nuova versione dell'app</b>
            <br />
            <span className="text-xs text-cream/70">Tocca Aggiorna per avere le ultime novità.</span>
          </p>
          <Button size="sm" loading={busy} onClick={update}>
            Aggiorna
          </Button>
        </m.div>
      )}
    </AnimatePresence>
  )
}
