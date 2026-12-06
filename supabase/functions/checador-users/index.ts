// Creación de cuentas de checadores (solo dueño): crea el usuario en Auth,
// su fila en checador_users con el nivel (dueno/jefe/checador) y sus rutas
// asignadas en checador_route_access.
// Se usa service_role únicamente aquí, en el servidor, después de comprobar
// que quien llama es el dueño (checador_my_level() = 'dueno').
// Despliegue: verify_jwt = false (la función valida el token con auth.getUser
// y exige ser dueño). Origen permitido: https://checador-ruta.pages.dev
// (confirmar el dominio al conectar Cloudflare Pages).
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGINS = new Set([
  'https://checador-ruta.pages.dev',
  'http://localhost:5173',
  'http://localhost:4173',
])
const corsFor = (req: Request) => {
  const origin = req.headers.get('Origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://checador-ruta.pages.dev',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}
const json = (body: unknown, status = 200, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LEVELS = new Set(['dueno', 'jefe', 'checador'])

Deno.serve(async (req) => {
  const cors = corsFor(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, message: 'Método no permitido' }, 405, cors)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ ok: false, message: 'No autorizado' }, 401, cors)
  const url = Deno.env.get('SUPABASE_URL')!
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: auth, error: authError } = await admin.auth.getUser(token)
  const me = auth?.user
  if (authError || !me) return json({ ok: false, message: 'No autorizado' }, 401, cors)

  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: level } = await asUser.rpc('checador_my_level')
  if (level !== 'dueno') return json({ ok: false, message: 'Operación no permitida' }, 403, cors)

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ ok: false, message: 'Solicitud no válida' }, 400, cors)
  }
  if (body.action !== 'create') {
    return json({ ok: false, message: 'Acción no válida' }, 400, cors)
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const levelNew = typeof body.level === 'string' ? body.level : 'checador'
  const routeIds = Array.isArray(body.route_ids)
    ? body.route_ids.filter((r): r is string => typeof r === 'string' && uuidRe.test(r))
    : []
  if (!/^[^@\s]+@[^@\s]+$/.test(email) || email.length > 254) {
    return json({ ok: false, message: 'Correo no válido' }, 400, cors)
  }
  if (password.length < 6 || password.length > 72) {
    return json({ ok: false, message: 'La contraseña debe tener al menos 6 caracteres' }, 400, cors)
  }
  if (name.length < 1 || name.length > 120) {
    return json({ ok: false, message: 'Escribe el nombre del checador' }, 400, cors)
  }
  if (!LEVELS.has(levelNew)) {
    return json({ ok: false, message: 'Nivel no válido' }, 400, cors)
  }
  if (routeIds.length > 50) {
    return json({ ok: false, message: 'Demasiadas rutas' }, 400, cors)
  }

  const { data: created, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
  })
  if (error || !created.user) {
    return json(
      {
        ok: false,
        message: /already|registered|exists/i.test(error?.message ?? '')
          ? 'Ese correo ya está registrado'
          : 'No se pudo crear la cuenta',
      },
      400,
      cors,
    )
  }
  const newId = created.user.id
  const rollback = async (message: string) => {
    await admin.auth.admin.deleteUser(newId)
    return json({ ok: false, message }, 400, cors)
  }

  const { error: uError } = await asUser
    .from('checador_users')
    .insert({ user_id: newId, level: levelNew, name })
  if (uError) return await rollback('No se pudo registrar el nivel de la cuenta')

  if (routeIds.length > 0) {
    const rows = routeIds.map((route_id) => ({ user_id: newId, route_id, granted_by: me.id }))
    const { error: aError } = await asUser.from('checador_route_access').insert(rows)
    if (aError) return await rollback('No se pudieron asignar las rutas')
  }

  return json({ ok: true, user_id: newId }, 200, cors)
})
