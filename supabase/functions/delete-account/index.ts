// Elimina un account.
// * Senza user_id (o con il proprio): l'utente elimina se stesso (GDPR, diritto all'oblio).
// * Con user_id di un altro: solo l'amministratore (gestore), per clienti, staff e clienti senza app.
// I pagamenti saldati restano con il nome del cliente (obbligo contabile, vedi 0014); tutto il resto si cancella.
import { createClient } from 'npm:@supabase/supabase-js@2'

// cors scritto qui (non in _shared) così la funzione si può incollare da sola nell'editor di Supabase
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Metodo non consentito' }, 405)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Non autenticato' }, 401)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: u, error: uErr } = await admin.auth.getUser(token)
  if (uErr || !u.user) return json({ error: 'Sessione non valida' }, 401)
  const me = u.user.id

  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    // corpo vuoto = elimina se stesso
  }
  const target = typeof body.user_id === 'string' && body.user_id ? body.user_id : me
  if (!UUID.test(target)) return json({ error: 'Richiesta non valida' }, 400)

  if (target !== me) {
    const { data: caller } = await admin.from('profiles').select('role, is_active, approval_status').eq('id', me).maybeSingle()
    if (caller?.role !== 'admin' || !caller.is_active || caller.approval_status !== 'approved') return json({ error: 'Solo il gestore può eliminare gli account degli altri' }, 403)
  }

  const { data: victim } = await admin.from('profiles').select('role, offline, is_active').eq('id', target).maybeSingle()
  if (!victim && target !== me) return json({ error: 'Account non trovato' }, 404)
  if (victim?.role === 'admin') {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin').eq('is_active', true).eq('approval_status', 'approved').neq('id', target)
    if ((count ?? 0) < 1) return json({ error: "È l'unico amministratore: nomina prima un altro admin" }, 400)
  }

  // File personali negli storage (cartella con l'id dell'utente)
  for (const bucket of ['avatars', 'certificates', 'progress']) {
    const { data: files } = await admin.storage.from(bucket).list(target, { limit: 1000 })
    if (files?.length) await admin.storage.from(bucket).remove(files.map((f) => `${target}/${f.name}`))
  }

  if (victim?.offline) {
    // cliente senza app: non ha un utente di accesso, si cancella solo il profilo (e a cascata i suoi dati)
    const { error } = await admin.from('profiles').delete().eq('id', target)
    if (error) return json({ error: error.message }, 500)
    return json({ ok: true })
  }
  const { error } = await admin.auth.admin.deleteUser(target)
  if (error) return json({ error: error.message }, 500)
  return json({ ok: true })
})
