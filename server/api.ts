import type { Pool } from 'pg'
import { z } from 'zod'
import { signup, verify, status, team, registration } from './team'
import { upi } from './upi'
import { current, login, logout, requireAdmin, throttle, touchSession } from './auth'
import { records, activity, releaseRequest } from './operations'
import { prepare, admit, settle, availability, lookup, changeBay } from './gate'
import { Problem, transaction, audit } from './db'

export async function handle(req: Request, ip: string, pool: Pool, origin: string) {
  const requestId = crypto.randomUUID()
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Request-Id': requestId,
    'X-Content-Type-Options': 'nosniff',
  })
  const respond = (value: unknown, status = 200) => Response.json(value, { status, headers })
  const { pathname } = new URL(req.url)
  const route = req.method + ' ' + pathname
  const secure = origin.startsWith('https://')
  const name = secure ? '__Host-parkify' : 'parkify-dev'
  const readCookie = (cookieName: string) =>
    req.headers
      .get('cookie')
      ?.split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookieName + '='))
      ?.slice(cookieName.length + 1) ?? ''
  const token = readCookie(name)
  const registrationName = secure ? '__Host-parkify-registration' : 'parkify-registration-dev'
  const registrationCookie = (value: string) =>
    headers.append(
      'Set-Cookie',
      registrationName +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
        (value ? 86400 : 0) +
        (secure ? '; Secure' : ''),
    )

  function cookie(value: string, remember = false) {
    headers.append(
      'Set-Cookie',
      name +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Strict' +
        (!value ? '; Max-Age=0' : remember ? '; Max-Age=604800' : '') +
        (secure ? '; Secure' : ''),
    )
  }
  try {
    let body: unknown
    if (req.method === 'POST') {
      if (req.headers.get('origin') !== origin || req.headers.get('x-parkify') !== '1')
        throw new Problem(403, 'Invalid request origin.')
      if (req.headers.get('content-type')?.split(';')[0] !== 'application/json')
        throw new Problem(415, 'JSON required.')
      if (Number(req.headers.get('content-length')) > 8192)
        throw new Problem(413, 'Request too large.')
      const bytes = await req.arrayBuffer()
      if (bytes.byteLength > 8192) throw new Problem(413, 'Request too large.')
      try {
        body = JSON.parse(new TextDecoder().decode(bytes))
      } catch {
        throw new Problem(400, 'Malformed JSON.')
      }
    } else if (req.method !== 'GET') throw new Problem(405, 'Unsupported method.')
    if (route === 'GET /api/lots') return respond(await availability(pool))
    if (route === 'GET /api/overview')
      return respond(
        await transaction(pool, async (db) => {
          await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
          const lots = await availability(db)
          const bays = (
            await db.query(
              'SELECT code,kind,lot,closed,s.id IS NOT NULL busy FROM parkify.bays b LEFT JOIN parkify.stays s ON s.bay=b.code AND exited IS NULL ORDER BY lot,length(code),code',
            )
          ).rows
          return { lots, bays, updated: new Date().toISOString() }
        }),
      )
    if (route === 'POST /api/prepare') {
      await throttle(pool, 'prepare:' + ip, 12)
      return respond(await prepare(pool, body), 201)
    }
    if (route === 'POST /api/signup') return respond(await signup(pool, body, ip))
    if (route === 'POST /api/verify') {
      const result = await verify(pool, body, ip)
      registrationCookie(result.continuation)
      return respond({ verified: true })
    }
    if (route === 'GET /api/registration' || route === 'POST /api/registration') {
      await throttle(pool, 'registration:' + ip, 30)
      const result = await registration(pool, readCookie(registrationName), token, body)
      if (result && 'token' in result && result.token) {
        cookie(result.token, result.remember)
        registrationCookie('')
        return respond({ state: 'signed-in', user: result.user })
      }
      return respond(result)
    }
    if (route === 'POST /api/status') {
      await throttle(pool, 'status:' + ip, 30)
      return respond(await status(pool, body))
    }
    if (route === 'GET /api/map')
      return respond(
        (
          await pool.query(
            `SELECT code,kind,lot,closed,s.id IS NOT NULL busy FROM parkify.bays b LEFT JOIN parkify.stays s ON s.bay=b.code AND exited IS NULL ORDER BY lot,length(code),code`,
          )
        ).rows,
      )
    if (route === 'POST /api/login') {
      await throttle(pool, 'login:' + ip, 12)
      const data = z
        .strictObject({
          username: z.string().trim().toLowerCase().min(3).max(254),
          remember: z.boolean().default(false),
          password: z.string().min(1).max(128),
        })
        .parse(body)
      const result = await login(pool, data.username, data.password, token, data.remember)
      cookie(result.token, data.remember)
      return respond(result.user)
    }
    if (route === 'POST /api/logout') {
      await logout(pool, token)
      cookie('')
      return respond({ ok: true })
    }
    if (route === 'POST /api/contact') {
      await throttle(pool, 'contact:' + ip, 4)
      const data = z
        .strictObject({ email: z.email().max(254), body: z.string().trim().min(5).max(1000) })
        .parse(body)
      await pool.query('INSERT INTO parkify.messages(email,body) VALUES($1,$2)', [
        data.email,
        data.body,
      ])
      return respond({ ok: true }, 201)
    }
    const user = await current(pool, token)
    if (!user && token) cookie('')
    if (route === 'GET /api/session')
      return respond(user ? { role: user.role, username: user.username } : null)
    if (!user) throw new Problem(401, 'Please sign in to continue.')
    const permissions: Record<string, readonly string[]> = {
      'GET /api/team': ['admin', 'manager'],
      'POST /api/team': ['admin', 'manager'],
      'GET /api/bays': ['admin', 'manager'],
      'POST /api/bays': ['admin'],
      'POST /api/records': ['admin', 'manager', 'records'],
      'POST /api/release': ['admin'],
      'GET /api/activity': ['admin', 'manager'],
      'GET /api/report': ['admin', 'manager'],
      'POST /api/entry': ['admin', 'operator', 'kiosk'],
      'POST /api/lookup': ['admin', 'operator', 'kiosk'],
      'POST /api/exit': ['admin', 'operator', 'kiosk'],
      'POST /api/upi': ['admin', 'operator', 'kiosk'],
      'GET /api/messages': ['admin'],
      'POST /api/resolve': ['admin'],
      'POST /api/assistance': ['admin', 'operator', 'kiosk'],
      'GET /api/assistance': ['admin', 'manager', 'operator'],
      'POST /api/assistance/resolve': ['admin', 'manager', 'operator'],
    }
    const permitted = permissions[route]
    if (!permitted) throw new Problem(404, 'Route not found.')
    if (!permitted.includes(user.role)) throw new Problem(403, 'Access restricted.')
    await throttle(pool, 'staff:' + user.id, 90)
    if (!['GET /api/activity', 'GET /api/bays', 'GET /api/assistance'].includes(route))
      await touchSession(pool, token)
    if (route === 'POST /api/assistance') {
      await throttle(pool, 'help:' + user.id, 3)
      const data = z
        .strictObject({
          gate: z.enum(['entry', 'exit']),
          reason: z.enum([
            'Ticket or scanner problem',
            'Lost ticket',
            'Payment problem',
            'Other gate problem',
          ]),
        })
        .parse(body)
      await pool.query(
        'INSERT INTO parkify.messages(email,body,gate,requested_by) VALUES($1,$2,$3,$4)',
        [user.username + '@parkify.invalid', data.reason, data.gate, user.id],
      )
      return respond({ ok: true }, 201)
    }
    if (route === 'GET /api/assistance')
      return respond(
        (
          await pool.query(
            'SELECT id,gate,body,created_at FROM parkify.messages WHERE gate IS NOT NULL AND NOT resolved ORDER BY created_at LIMIT 50',
          )
        ).rows,
      )
    if (route === 'POST /api/assistance/resolve') {
      const { id } = z.strictObject({ id: z.uuid() }).parse(body)
      await transaction(pool, async (db) => {
        const result = await db.query(
          'UPDATE parkify.messages SET resolved=true WHERE id=$1 AND gate IS NOT NULL AND NOT resolved',
          [id],
        )
        if (!result.rowCount) throw new Problem(409, 'Request already resolved or unavailable.')
        await audit(db, user.id, 'resolve', id)
      })
      return respond({ ok: true })
    }
    if (route === 'GET /api/team') return respond(await team(pool, user))
    if (route === 'POST /api/team') return respond(await team(pool, user, body))
    if (route === 'GET /api/bays')
      return respond(
        (
          await pool.query(
            `SELECT code,kind,lot,closed,s.id IS NOT NULL busy,s.plate,s.entered FROM parkify.bays b LEFT JOIN parkify.stays s ON s.bay=b.code AND exited IS NULL ORDER BY lot,length(code),code`,
          )
        ).rows,
      )
    if (route === 'POST /api/records') return respond(await records(pool, body))
    if (route === 'POST /api/release') return respond(await releaseRequest(pool, user, body))
    if (route === 'GET /api/activity') return respond(await activity(pool))
    if (route === 'POST /api/upi') return respond(await upi(pool, user, body))
    if (user.role === 'kiosk') {
      if (route === 'POST /api/lookup') z.strictObject({ query: z.uuid() }).parse(body)
      if (route === 'POST /api/exit')
        z.object({ amount: z.literal(0), lost: z.literal(false) }).parse(body)
    }
    if (route === 'POST /api/entry') return respond(await admit(pool, user, body), 201)
    if (route === 'POST /api/lookup') return respond(await lookup(pool, body))
    if (route === 'POST /api/exit') return respond(await settle(pool, user, body))
    if (route !== 'GET /api/report' || user.role !== 'manager') requireAdmin(user)

    if (route === 'POST /api/bays') return respond(await changeBay(pool, user, body))
    if (route === 'GET /api/report') {
      const end = z.iso.date().nullable().parse(new URL(req.url).searchParams.get('end'))
      return respond(
        (
          await pool.query(
            `WITH days AS (
 SELECT least($1::date,(now() AT TIME ZONE 'Asia/Kolkata')::date) - n AS d FROM generate_series(0,6) AS n
 ), bounds AS (SELECT d, d::timestamp AT TIME ZONE 'Asia/Kolkata' AS start_at,
 (d+1)::timestamp AT TIME ZONE 'Asia/Kolkata' AS end_at FROM days)
 SELECT to_char(d,'YYYY-MM-DD') AS day,
 (SELECT count(*)::int FROM parkify.stays WHERE entered>=start_at AND entered<end_at) entries,
 (SELECT count(*)::int FROM parkify.stays WHERE exited>=start_at AND exited<end_at) exits,
 (SELECT count(*)::int FROM parkify.stays WHERE entered<least(end_at,now()) AND (exited IS NULL OR exited>=least(end_at,now()))) occupied,
 (SELECT coalesce(sum(received),0)::float8 FROM parkify.stays WHERE exited>=start_at AND exited<end_at) cash
 FROM bounds ORDER BY d DESC`,
            [end],
          )
        ).rows,
      )
    }
    if (route === 'GET /api/messages')
      return respond(
        (
          await pool.query(
            'SELECT id,email,body,resolved FROM parkify.messages WHERE gate IS NULL AND NOT resolved ORDER BY created_at LIMIT 50',
          )
        ).rows,
      )
    if (route === 'POST /api/resolve') {
      const { id } = z.strictObject({ id: z.uuid() }).parse(body)
      await transaction(pool, async (db) => {
        const result = await db.query(
          'UPDATE parkify.messages SET resolved=true WHERE id=$1 AND gate IS NULL AND NOT resolved',
          [id],
        )
        if (!result.rowCount) throw new Problem(404, 'Message not found.')
        await audit(db, user.id, 'resolve', id)
      })
      return respond({ ok: true })
    }
    throw new Problem(404, 'Route not found.')
  } catch (error) {
    if (error instanceof z.ZodError) {
      const input = error.issues[0]?.path[0]
      const invalidPlate = input === 'plate' || route === 'POST /api/lookup'
      return respond(
        {
          error: invalidPlate
            ? 'Enter a registration such as DL01AB1234 or 24BH1234AA. For lookup, you can also use a ticket ID.'
            : 'Check the input format and try again.',
        },
        400,
      )
    }
    if (error instanceof Problem) {
      if (error.status === 429) headers.set('Retry-After', '60')
      return respond({ error: error.message }, error.status)
    }
    const code = (error as { code?: string })?.code
    if (code === '23505')
      return respond({ error: 'Conflicting ticket. Check the existing record.' }, 409)
    console.error(JSON.stringify({ requestId, code: code ?? 'unexpected' }))
    return respond(
      { error: 'Service unavailable. Check the current record before retrying.', requestId },
      503,
    )
  }
}
