import { Logo } from './ui'

/** Altezza utile di un A4 stampato (297mm meno i margini di 12mm sopra e sotto), in pixel CSS. */
export const PAGE_PX = (273 * 96) / 25.4

/**
 * Intestazione della scheda stampata, piccola per lasciare spazio alle griglie:
 * solo logo, nome della scheda e atleta. La usano sia la stampa sia l'editor a foglio.
 */
export function PaperHeader({ title, athlete, notes }: { title: string; athlete?: string | null; notes?: string | null }) {
  return (
    <>
      <header className="flex items-center gap-3 border-b-2 border-[#032143] pb-2">
        <Logo size={40} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-display text-xl uppercase leading-tight text-[#032143]">{title || 'Scheda'}</h1>
          {athlete && (
            <div className="text-xs text-[#4a5568]">
              Atleta: <strong className="text-[#0b1730]">{athlete}</strong>
            </div>
          )}
        </div>
      </header>
      {notes && <p className="mt-2 whitespace-pre-line rounded bg-[#FCF8ED] px-2 py-1.5 text-xs">{notes}</p>}
    </>
  )
}
