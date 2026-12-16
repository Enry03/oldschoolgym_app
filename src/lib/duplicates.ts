// Possibili doppioni tra due schede (es. cliente segnato a mano che poi si iscrive dall'app).
// Serve solo a suggerire: l'unione la conferma sempre il gestore.
interface Person {
  first_name: string | null
  last_name: string | null
  email?: string | null
  phone?: string | null
  birth_date?: string | null
}

const norm = (s?: string | null) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '')

const digits = (s?: string | null) => (s ?? '').replace(/\D/g, '').slice(-9)

// distanza di modifica (lettere da cambiare per passare da a a b)
function edits(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

// "Fra" ~ "Francesco", "Mario" ~ "Maria" (1 lettera), "Giuseppe" ~ "Giusepe"
const similar = (a: string, b: string) =>
  !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a))) || edits(a, b) <= (Math.max(a.length, b.length) >= 6 ? 2 : 1))

/** Motivi per cui due schede sembrano la stessa persona; [] se non si somigliano. */
export function matchReasons(a: Person, b: Person): string[] {
  const out: string[] = []
  if (a.email && b.email && a.email.trim().toLowerCase() === b.email.trim().toLowerCase()) out.push('stessa email')
  const pa = digits(a.phone)
  if (pa.length >= 6 && pa === digits(b.phone)) out.push('stesso telefono')
  const [fa, la, fb, lb] = [norm(a.first_name), norm(a.last_name), norm(b.first_name), norm(b.last_name)]
  const sameName = (fa === fb && la === lb) || (fa === lb && la === fb)
  const nameLike = sameName || (similar(fa, fb) && similar(la, lb)) || (similar(fa, lb) && similar(la, fb))
  if (sameName) out.push('stesso nome e cognome')
  else if (nameLike) out.push('nome simile')
  if (a.birth_date && a.birth_date === b.birth_date && (nameLike || la === lb || fa === fb)) out.push('stessa data di nascita')
  // solo il nome di battesimo uguale non basta: troppi "Marco"
  return out
}

/** Le schede di `list` che somigliano a `p`, la più probabile per prima. */
export function findMatches<T extends Person & { id: string }>(p: Person & { id?: string }, list: T[]) {
  return list
    .filter((x) => x.id !== p.id)
    .map((x) => ({ x, why: matchReasons(p, x) }))
    .filter((r) => r.why.length > 0)
    .sort((r1, r2) => r2.why.length - r1.why.length)
    .slice(0, 3)
}
